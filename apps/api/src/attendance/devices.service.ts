import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { DeviceInput, PunchBatchInput, PunchImportInput, UpdateDeviceInput } from '@hrms/shared';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { requestContext, requireTenantId } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import { WorkCalendar, WorkCalendarService } from './calendar';
import { addDays, todayIst, toDate } from './days';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const IST_MS = 5.5 * 3_600_000;
/** The calendar day in India a punch falls on. */
const istDay = (t: Date) => new Date(t.getTime() + IST_MS).toISOString().slice(0, 10);

/** A punch time from a CSV cell: ISO, "2026-12-01 09:05" or "01/12/2026 09:05", India time. */
export function parseStamp(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) && /\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m =
    /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s) ?? null;
  const dm = m
    ? null
    : /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}) (\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(s);
  const parts = m
    ? { y: m[1], mo: m[2], d: m[3], h: m[4], mi: m[5], se: m[6], ap: m[7] }
    : dm
      ? { y: dm[3], mo: dm[2], d: dm[1], h: dm[4], mi: dm[5], se: dm[6], ap: dm[7] }
      : null;
  if (!parts) return null;
  let h = Number(parts.h);
  if (parts.ap) h = (h % 12) + (parts.ap.toLowerCase() === 'pm' ? 12 : 0);
  const pad = (v: string | number | undefined) => String(v ?? 0).padStart(2, '0');
  const d = new Date(
    `${parts.y}-${pad(parts.mo)}-${pad(parts.d)}T${pad(h)}:${pad(parts.mi)}:${pad(parts.se)}+05:30`,
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface IncomingPunch {
  userId: string;
  /** Already known (a CSV row named by employee code); otherwise matched by userId. */
  employeeId?: string;
  time: Date;
  direction: 'IN' | 'OUT' | 'UNKNOWN';
}

/**
 * Biometric devices and the punches they send.
 *
 * Devices reach us two ways: the punch API with a per-device key (for bridges and newer
 * devices), or the ZKTeco/eSSL "ADMS" push protocol, where the device is known by its serial
 * number. Punches are stored as received, matched to employees by their biometric user number,
 * and each affected day's check-in and check-out become the first and last punch.
 */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly audit: AuditService,
    private readonly calendar: WorkCalendarService,
  ) {}

  /** A calendar covering the work days these punches can belong to. */
  private async calendarFor(employeeIds: string[], times: Date[]) {
    const days = times.map(istDay).sort();
    return this.calendar.load(
      [...new Set(employeeIds)],
      addDays(days[0] ?? todayIst(), -1),
      addDays(days[days.length - 1] ?? todayIst(), 1),
    );
  }

  // ---------- managing devices (HR) ----------

  async list() {
    const today = toDate(todayIst());
    const devices = await this.prisma.db.biometricDevice.findMany({
      include: { location: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const [todayCounts, unmatched] = await Promise.all([
      this.prisma.db.punch.groupBy({
        by: ['deviceId'],
        where: { punchedAt: { gte: new Date(today.getTime() - IST_MS) } },
        _count: true,
      }),
      this.prisma.db.punch.groupBy({ by: ['deviceId'], where: { employeeId: null }, _count: true }),
    ]);
    return devices.map(({ keyHash, ...d }) => ({
      ...d,
      hasKey: Boolean(keyHash),
      punchesToday: todayCounts.find((c) => c.deviceId === d.id)?._count ?? 0,
      unmatched: unmatched.find((c) => c.deviceId === d.id)?._count ?? 0,
    }));
  }

  private newKey() {
    const key = `hrd_${randomBytes(24).toString('base64url')}`;
    return { key, keyHash: sha256(key), keyPrefix: key.slice(0, 8) };
  }

  /** Registers a device. The API key is returned once and only its hash is kept. */
  async create(input: DeviceInput) {
    const { key, ...hashed } = this.newKey();
    try {
      const device = await this.prisma.db.biometricDevice.create({
        data: {
          tenantId: requireTenantId(),
          name: input.name,
          serialNumber: input.serialNumber.toUpperCase(),
          locationId: input.locationId ?? null,
          ...hashed,
        },
      });
      await this.audit.record('attendance.device_added', 'BiometricDevice', device.id, {
        name: device.name,
      });
      const { keyHash: _h, ...safe } = device;
      return { device: safe, key };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new ConflictException('A device with that serial number is already registered');
      throw err;
    }
  }

  async rotateKey(id: string) {
    const d = await this.prisma.db.biometricDevice.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Device not found');
    const { key, ...hashed } = this.newKey();
    await this.prisma.db.biometricDevice.update({ where: { id }, data: hashed });
    await this.audit.record('attendance.device_key_rotated', 'BiometricDevice', id, {
      name: d.name,
    });
    return { key };
  }

  async update(id: string, input: UpdateDeviceInput) {
    const d = await this.prisma.db.biometricDevice.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Device not found');
    const { keyHash: _h, ...safe } = await this.prisma.db.biometricDevice.update({
      where: { id },
      data: input,
    });
    return safe;
  }

  async remove(id: string) {
    const d = await this.prisma.db.biometricDevice.findUnique({ where: { id } });
    if (!d) throw new NotFoundException('Device not found');
    await this.prisma.db.biometricDevice.delete({ where: { id } });
    await this.audit.record('attendance.device_removed', 'BiometricDevice', id, { name: d.name });
  }

  /** Device user numbers that have punched but aren't linked to anyone yet. */
  async unmatched() {
    const rows = await this.prisma.db.punch.groupBy({
      by: ['deviceUserId'],
      where: { employeeId: null },
      _count: true,
      _max: { punchedAt: true },
      orderBy: { _max: { punchedAt: 'desc' } },
      take: 100,
    });
    return rows.map((r) => ({
      deviceUserId: r.deviceUserId,
      punches: r._count,
      lastPunchAt: r._max.punchedAt?.toISOString() ?? null,
    }));
  }

  /** Links a device user number to an employee and fills in their days from waiting punches. */
  async mapUser(deviceUserId: string, employeeId: string) {
    const e = await this.prisma.db.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, biometricId: true },
    });
    if (!e) throw new NotFoundException('Employee not found');
    const taken = await this.prisma.db.employee.findFirst({
      where: { biometricId: deviceUserId, id: { not: employeeId } },
    });
    if (taken)
      throw new ConflictException(`Device user ${deviceUserId} is already linked to someone else`);
    await this.prisma.db.employee.update({
      where: { id: employeeId },
      data: { biometricId: deviceUserId },
    });
    const waiting = await this.prisma.db.punch.findMany({
      where: { deviceUserId, employeeId: null },
      select: { punchedAt: true },
    });
    await this.prisma.db.punch.updateMany({
      where: { deviceUserId, employeeId: null },
      data: { employeeId },
    });
    const cal = await this.calendarFor(
      [employeeId],
      waiting.map((p) => p.punchedAt),
    );
    const days = new Set(waiting.map((p) => cal.workDay(employeeId, p.punchedAt)));
    for (const day of days) await this.rebuildDay(employeeId, day, cal);
    await this.audit.record('attendance.device_user_linked', 'Employee', employeeId, {
      deviceUserId,
    });
    return { linked: waiting.length, days: days.size };
  }

  /** A day's raw punches for one person, for HR, their managers and themselves. */
  async punches(employeeId: string, day: string) {
    const from = new Date(toDate(day).getTime() - IST_MS);
    const rows = await this.prisma.db.punch.findMany({
      where: { employeeId, punchedAt: { gte: from, lt: new Date(from.getTime() + 86_400_000) } },
      include: { device: { select: { name: true } } },
      orderBy: { punchedAt: 'asc' },
    });
    return rows.map((p) => ({
      id: p.id,
      at: p.punchedAt.toISOString(),
      direction: p.direction,
      device: p.device.name,
    }));
  }

  // ---------- CSV upload ----------

  /** A per-workspace stand-in device that punches uploaded from a file are filed under. */
  private async csvDevice() {
    const tenantId = requireTenantId();
    const serialNumber = `CSV-${tenantId}`.toUpperCase();
    const found = await this.prisma.db.biometricDevice.findFirst({ where: { serialNumber } });
    if (found) return found;
    return this.prisma.db.biometricDevice.create({
      data: { tenantId, name: 'CSV upload', serialNumber },
    });
  }

  /**
   * Reads punches from a CSV export (any device brand, or another system). Columns are found
   * by their headings: the person (device user number or employee code), the time (or a date
   * and a time column), and optionally the direction. Without headings the columns are taken
   * as person, time, direction. Dates may be 2026-12-01 or 01/12/2026 (day first).
   */
  async importCsv(input: PunchImportInput) {
    const device = input.deviceId
      ? await this.prisma.db.biometricDevice.findUnique({ where: { id: input.deviceId } })
      : await this.csvDevice();
    if (!device) throw new NotFoundException('Device not found');
    const lines = input.csv.split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) throw new BadRequestException('The file is empty');
    const sep = [',', '\t', ';'].sort(
      (a, b) => lines[0]!.split(b).length - lines[0]!.split(a).length,
    )[0]!;
    const cellsOf = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const head = cellsOf(lines[0]!).map((h) => h.toLowerCase());
    const hasHeader = !head.some((h) => /\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(h));
    const col = (re: RegExp) => (hasHeader ? head.findIndex((h) => re.test(h)) : -1);
    let idCol = col(/^(pin|user|userid|user id|employee|emp|code|employee code|id|badge)/);
    let timeCol = col(/(date ?time|timestamp|punch|^time$|check)/);
    const dateCol = col(/^date$/);
    let dirCol = col(/(direction|in ?\/ ?out|type|status|state)/);
    if (!hasHeader || idCol < 0) idCol = 0;
    if (timeCol < 0 && dateCol < 0) timeCol = 1;
    if (!hasHeader && dirCol < 0) dirCol = 2;

    const errors: { line: number; message: string }[] = [];
    const parsed: { ref: string; time: Date; direction: 'IN' | 'OUT' | 'UNKNOWN' }[] = [];
    lines.slice(hasHeader ? 1 : 0).forEach((line, i) => {
      const n = i + (hasHeader ? 2 : 1);
      const c = cellsOf(line);
      const ref = c[idCol] ?? '';
      const stamp =
        dateCol >= 0 && timeCol >= 0 && timeCol !== dateCol
          ? `${c[dateCol] ?? ''} ${c[timeCol] ?? ''}`
          : (c[timeCol >= 0 ? timeCol : dateCol] ?? '');
      const time = parseStamp(stamp);
      if (!ref) return errors.push({ line: n, message: 'No person' });
      if (!time) return errors.push({ line: n, message: `Can’t read the time “${stamp}”` });
      const d = (c[dirCol] ?? '').toLowerCase();
      parsed.push({
        ref,
        time,
        direction: /^(in|0|check ?in|c\/in)$/.test(d)
          ? 'IN'
          : /^(out|1|check ?out|c\/out)$/.test(d)
            ? 'OUT'
            : 'UNKNOWN',
      });
    });
    if (!parsed.length)
      throw new BadRequestException(errors[0]?.message ?? 'No punches found in the file');

    // People can be named by their device user number or their employee code.
    const refs = [...new Set(parsed.map((p) => p.ref))];
    const people = await this.prisma.db.employee.findMany({
      where: { OR: [{ biometricId: { in: refs } }, { employeeCode: { in: refs } }] },
      select: { id: true, biometricId: true, employeeCode: true },
    });
    const resolve = (ref: string) =>
      people.find((p) => p.biometricId === ref) ?? people.find((p) => p.employeeCode === ref);
    const result = await this.receive(
      device.id,
      parsed.map((p) => {
        const e = resolve(p.ref);
        return {
          userId: e ? (e.biometricId ?? e.employeeCode) : p.ref,
          employeeId: e?.id,
          time: p.time,
          direction: p.direction,
        };
      }),
    );
    await this.audit.record('attendance.punches_imported', 'BiometricDevice', device.id, {
      rows: parsed.length,
      stored: result.stored,
    });
    return { ...result, skipped: errors.length, errors: errors.slice(0, 20) };
  }

  /** The latest punches from every device, for HR to see data arriving. */
  async recent() {
    const rows = await this.prisma.db.punch.findMany({
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: {
        device: { select: { name: true } },
        employee: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return rows.map((p) => ({
      id: p.id,
      at: p.punchedAt.toISOString(),
      receivedAt: p.createdAt.toISOString(),
      direction: p.direction,
      deviceUserId: p.deviceUserId,
      device: p.device.name,
      employee: p.employee,
    }));
  }

  // ---------- receiving punches (devices, no login) ----------

  /** Finds the device by API key and opens its workspace for the rest of the request. */
  async deviceByKey(key: string | undefined) {
    if (!key) throw new UnauthorizedException('Send the device key in the X-Device-Key header');
    const device = await this.prisma.biometricDevice.findUnique({
      where: { keyHash: sha256(key) },
    });
    if (!device || !device.active) throw new UnauthorizedException('Unknown or disabled device');
    this.enter(device.tenantId);
    return device;
  }

  /** Finds a device by serial number (ADMS protocol) and opens its workspace. */
  async deviceBySerial(serial: string | undefined) {
    if (!serial) return null;
    const device = await this.prisma.biometricDevice.findUnique({
      where: { serialNumber: serial.toUpperCase() },
    });
    if (!device || !device.active) return null;
    this.enter(device.tenantId);
    return device;
  }

  private enter(tenantId: string) {
    const store = requestContext.getStore();
    if (store) store.tenantId = tenantId;
  }

  async receive(deviceId: string, punches: IncomingPunch[]) {
    const tenantId = requireTenantId();
    const userIds = [...new Set(punches.map((p) => p.userId))];
    const employees = await this.prisma.db.employee.findMany({
      where: { biometricId: { in: userIds } },
      select: { id: true, biometricId: true },
    });
    const byUser = new Map(employees.map((e) => [e.biometricId!, e.id]));
    for (const p of punches) if (p.employeeId) byUser.set(p.userId, p.employeeId);
    const res = await this.prisma.db.punch.createMany({
      data: punches.map((p) => ({
        tenantId,
        deviceId,
        deviceUserId: p.userId,
        employeeId: byUser.get(p.userId) ?? null,
        punchedAt: p.time,
        direction: p.direction,
      })),
      skipDuplicates: true,
    });
    await this.prisma.db.biometricDevice.update({
      where: { id: deviceId },
      data: { lastSeenAt: new Date() },
    });
    const matched = punches.filter((p) => byUser.has(p.userId));
    const cal = await this.calendarFor(
      matched.map((p) => byUser.get(p.userId)!),
      matched.map((p) => p.time),
    );
    const days = new Set<string>();
    for (const p of matched) {
      const emp = byUser.get(p.userId)!;
      days.add(`${emp}|${cal.workDay(emp, p.time)}`);
    }
    for (const key of days) {
      const [emp, day] = key.split('|') as [string, string];
      await this.rebuildDay(emp, day, cal);
    }
    return {
      received: punches.length,
      stored: res.count,
      unmatched: punches.filter((p) => !byUser.has(p.userId)).length,
    };
  }

  receiveBatch(deviceId: string, input: PunchBatchInput) {
    return this.receive(
      deviceId,
      input.punches.map((p) => ({
        userId: p.userId,
        time: new Date(p.time),
        direction: p.direction,
      })),
    );
  }

  /**
   * Parses an ADMS ATTLOG upload: one punch per line, tab separated, with the device's local
   * time (India): `PIN  2026-10-23 09:12:44  status  verify ...`. Status 0 is in, 1 is out.
   */
  static parseAttlog(body: string): IncomingPunch[] {
    const out: IncomingPunch[] = [];
    for (const line of body.split(/\r?\n/)) {
      const [pin, stamp, status] = line.split('\t');
      if (!pin?.trim() || !stamp || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(stamp.trim()))
        continue;
      const time = new Date(`${stamp.trim().replace(' ', 'T')}+05:30`);
      if (Number.isNaN(time.getTime())) continue;
      out.push({
        userId: pin.trim(),
        time,
        direction: status?.trim() === '0' ? 'IN' : status?.trim() === '1' ? 'OUT' : 'UNKNOWN',
      });
    }
    return out;
  }

  /**
   * Sets a work day's check-in and check-out from the person's first and last punch in it. A
   * work day runs from one shift hand-over to the next, so night shifts stay in one day.
   */
  private async rebuildDay(employeeId: string, day: string, cal: WorkCalendar) {
    const { from, to } = cal.window(employeeId, day);
    const punches = await this.prisma.db.punch.findMany({
      where: { employeeId, punchedAt: { gte: from, lt: to } },
      orderBy: { punchedAt: 'asc' },
      select: { punchedAt: true, direction: true },
    });
    if (!punches.length) return;
    const first = punches[0]!;
    const last = punches[punches.length - 1]!;
    // A single punch is a check-in unless the device said it was an exit.
    const checkIn = punches.length === 1 && first.direction === 'OUT' ? null : first.punchedAt;
    const checkOut = punches.length > 1 || first.direction === 'OUT' ? last.punchedAt : null;
    await this.attendance.applyTimes(employeeId, day, { checkIn, checkOut }, 'BIOMETRIC');
  }
}
