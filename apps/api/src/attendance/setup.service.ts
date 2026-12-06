import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  HolidayInput,
  RotationInput,
  ShiftInput,
  UpdateHolidayInput,
  UpdateRotationInput,
  UpdateShiftInput,
} from '@hrms/shared';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { requireTenantId } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { crossesMidnight, rotationShiftId, WorkCalendarService } from './calendar';
import { addDays, isoDay, todayIst, toDate } from './days';
import { HolidayRemindersService } from './holiday-reminders';
import { GAZETTED, nationalFor, STATES, stateFor } from './holiday-data';
import { AttendancePeriods } from './periods';

const conflict = (err: unknown, message: string) => {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
    throw new ConflictException(message);
  throw err;
};

/** Shifts (working hours and weekly offs) and the holiday calendar. HR edits both. */
@Injectable()
export class AttendanceSetupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendar: WorkCalendarService,
    private readonly audit: AuditService,
    private readonly periods: AttendancePeriods,
    private readonly reminders: HolidayRemindersService,
  ) {}

  // ---------- shifts ----------

  async shifts() {
    await this.calendar.defaultShift();
    const rows = await this.prisma.db.shift.findMany({
      include: { _count: { select: { employees: { where: { status: { not: 'EXITED' } } } } } },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
    const unassigned = await this.prisma.db.employee.count({
      where: { shiftId: null, status: { not: 'EXITED' } },
    });
    return rows.map(({ _count, ...s }) => ({
      ...s,
      // Everyone without a shift follows the default one.
      people: _count.employees + (s.isDefault ? unassigned : 0),
    }));
  }

  private check(s: {
    kind?: string;
    startTime?: string;
    endTime?: string;
    halfDayMinutes?: number;
    fullDayMinutes?: number;
    weeklyOffs?: number[];
  }) {
    if (
      s.halfDayMinutes !== undefined &&
      s.fullDayMinutes !== undefined &&
      s.halfDayMinutes > s.fullDayMinutes
    )
      throw new BadRequestException('A half day can’t be longer than a full day');
    if (s.weeklyOffs && new Set(s.weeklyOffs).size === 7)
      throw new BadRequestException('A shift needs at least one working day');
    if (s.startTime && s.endTime && s.kind) {
      const overnight = crossesMidnight(s.startTime, s.endTime);
      if (s.kind === 'NIGHT' && !overnight)
        throw new BadRequestException(
          'A night shift ends the next morning: make the end earlier than the start',
        );
      if (s.kind === 'FIXED' && overnight)
        throw new BadRequestException('This shift ends the next day. Choose Night shift for it');
    }
  }

  async createShift(input: ShiftInput) {
    this.check(input);
    const tenantId = requireTenantId();
    try {
      const shift = await this.prisma.db.$transaction(async (tx) => {
        if (input.isDefault)
          await tx.shift.updateMany({
            where: { tenantId, isDefault: true },
            data: { isDefault: false },
          });
        return tx.shift.create({
          data: { ...input, weeklyOffs: [...new Set(input.weeklyOffs)].sort(), tenantId },
        });
      });
      await this.audit.record('attendance.shift_created', 'Shift', shift.id, { name: shift.name });
      return shift;
    } catch (err) {
      return conflict(err, `A shift called ${input.name} already exists`);
    }
  }

  async updateShift(id: string, input: UpdateShiftInput) {
    const shift = await this.prisma.db.shift.findUnique({ where: { id } });
    if (!shift) throw new NotFoundException('Shift not found');
    this.check({ ...shift, ...input });
    if (input.isDefault === false && shift.isDefault)
      throw new BadRequestException('Make another shift the default instead');
    const tenantId = requireTenantId();
    try {
      const updated = await this.prisma.db.$transaction(async (tx) => {
        if (input.isDefault)
          await tx.shift.updateMany({
            where: { tenantId, isDefault: true, id: { not: id } },
            data: { isDefault: false },
          });
        return tx.shift.update({
          where: { id },
          data: {
            ...input,
            ...(input.weeklyOffs ? { weeklyOffs: [...new Set(input.weeklyOffs)].sort() } : {}),
          },
        });
      });
      await this.audit.record('attendance.shift_updated', 'Shift', id, { name: updated.name });
      return updated;
    } catch (err) {
      return conflict(err, `A shift called ${input.name} already exists`);
    }
  }

  async deleteShift(id: string) {
    const shift = await this.prisma.db.shift.findUnique({ where: { id } });
    if (!shift) throw new NotFoundException('Shift not found');
    if (shift.isDefault) throw new BadRequestException('The default shift can’t be removed');
    // People on it fall back to the default shift.
    await this.prisma.db.shift.delete({ where: { id } });
    await this.audit.record('attendance.shift_deleted', 'Shift', id, { name: shift.name });
  }

  async assignShift(id: string, employeeIds: string[]) {
    const shift = await this.prisma.db.shift.findUnique({ where: { id } });
    if (!shift) throw new NotFoundException('Shift not found');
    const res = await this.prisma.db.employee.updateMany({
      where: { id: { in: employeeIds } },
      data: { shiftId: shift.isDefault ? null : id },
    });
    if (res.count !== new Set(employeeIds).size) throw new NotFoundException('Employee not found');
    await this.audit.record('attendance.shift_assigned', 'Shift', id, {
      name: shift.name,
      people: res.count,
    });
    return { assigned: res.count };
  }

  // ---------- rotating rosters ----------

  async rotations() {
    const rows = await this.prisma.db.shiftRotation.findMany({
      include: { _count: { select: { employees: { where: { status: { not: 'EXITED' } } } } } },
      orderBy: { name: 'asc' },
    });
    const today = todayIst();
    return rows.map(({ _count, startsOn, ...r }) => {
      const rotation = { ...r, startsOn: isoDay(startsOn) };
      return {
        ...rotation,
        people: _count.employees,
        currentShiftId: rotationShiftId(rotation, today),
      };
    });
  }

  private async checkRotation(shiftIds: string[] | undefined) {
    if (!shiftIds) return;
    const found = await this.prisma.db.shift.count({ where: { id: { in: shiftIds } } });
    if (found !== new Set(shiftIds).size) throw new BadRequestException('Pick shifts that exist');
  }

  async createRotation(input: RotationInput) {
    await this.checkRotation(input.shiftIds);
    try {
      const r = await this.prisma.db.shiftRotation.create({
        data: { ...input, startsOn: toDate(input.startsOn), tenantId: requireTenantId() },
      });
      await this.audit.record('attendance.rotation_created', 'ShiftRotation', r.id, {
        name: r.name,
      });
      return r;
    } catch (err) {
      return conflict(err, `A roster called ${input.name} already exists`);
    }
  }

  async updateRotation(id: string, input: UpdateRotationInput) {
    const r = await this.prisma.db.shiftRotation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Roster not found');
    await this.checkRotation(input.shiftIds);
    try {
      return await this.prisma.db.shiftRotation.update({
        where: { id },
        data: { ...input, ...(input.startsOn ? { startsOn: toDate(input.startsOn) } : {}) },
      });
    } catch (err) {
      return conflict(err, `A roster called ${input.name} already exists`);
    }
  }

  async deleteRotation(id: string) {
    const r = await this.prisma.db.shiftRotation.findUnique({ where: { id } });
    if (!r) throw new NotFoundException('Roster not found');
    // People on it go back to their own shift.
    await this.prisma.db.shiftRotation.delete({ where: { id } });
    await this.audit.record('attendance.rotation_deleted', 'ShiftRotation', id, { name: r.name });
  }

  /** Puts people on a roster (or takes them off one, with null). */
  async assignRotation(id: string | null, employeeIds: string[]) {
    if (id && !(await this.prisma.db.shiftRotation.findUnique({ where: { id } })))
      throw new NotFoundException('Roster not found');
    const res = await this.prisma.db.employee.updateMany({
      where: { id: { in: employeeIds } },
      data: { rotationId: id },
    });
    await this.audit.record('attendance.rotation_assigned', 'ShiftRotation', id ?? 'none', {
      people: res.count,
    });
    return { assigned: res.count };
  }

  /** Who works which shift: everyone's fixed shift or roster, for the allocation screen. */
  async allocation() {
    const people = await this.prisma.db.employee.findMany({
      where: { status: { not: 'EXITED' } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        employeeCode: true,
        shiftId: true,
        rotationId: true,
        department: { select: { id: true, name: true } },
      },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 1000,
    });
    return people;
  }

  // ---------- holidays ----------

  async holidays(year: number) {
    const rows = await this.prisma.db.holiday.findMany({
      where: { date: { gte: toDate(`${year}-01-01`), lte: toDate(`${year}-12-31`) } },
      include: { location: { select: { id: true, name: true } } },
      orderBy: { date: 'asc' },
    });
    return rows.map(({ date, ...h }) => ({ ...h, date: isoDay(date) }));
  }

  /** States the workspace's locations are in, and the states we have a list for. */
  async holidayStates() {
    const locations = await this.prisma.db.location.findMany({ select: { state: true } });
    const used = [...new Set(locations.map((l) => l.state?.trim()).filter(Boolean))] as string[];
    return { used, available: STATES, years: Object.keys(GAZETTED).map(Number) };
  }

  private async checkLocation(locationId: string | null | undefined) {
    if (!locationId) return;
    const loc = await this.prisma.db.location.findUnique({ where: { id: locationId } });
    if (!loc) throw new NotFoundException('Location not found');
  }

  async createHoliday(input: HolidayInput) {
    await this.checkLocation(input.locationId);
    if (input.kind === 'STATE' && !input.state)
      throw new BadRequestException('Pick the state this holiday is for');
    if (input.kind === 'EMERGENCY' && input.date < todayIst())
      throw new BadRequestException('An emergency holiday has to be today or later');
    if (input.date < todayIst()) await this.periods.assertOpen(input.date);
    try {
      const h = await this.prisma.db.holiday.create({
        data: {
          tenantId: requireTenantId(),
          date: toDate(input.date),
          name: input.name,
          optional: input.optional,
          kind: input.kind,
          state: input.kind === 'STATE' ? (input.state ?? null) : null,
          note: input.note ?? null,
          locationId: input.kind === 'STATE' ? null : (input.locationId ?? null),
        },
      });
      await this.audit.record('attendance.holiday_added', 'Holiday', h.id, {
        name: h.name,
        date: input.date,
        kind: h.kind,
      });
      // Short-notice holidays go out now; others the day before.
      let announced = 0;
      if (!h.optional && (input.kind === 'EMERGENCY' || input.date <= addDays(todayIst(), 1)))
        announced = await this.reminders.announce(h);
      return { ...h, date: input.date, announced };
    } catch (err) {
      return conflict(err, `${input.name} is already on ${input.date}`);
    }
  }

  async updateHoliday(id: string, input: UpdateHolidayInput) {
    const h = await this.prisma.db.holiday.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Holiday not found');
    await this.checkLocation(input.locationId);
    const date = input.date ?? isoDay(h.date);
    if (isoDay(h.date) < todayIst() || date < todayIst())
      await this.periods.assertOpen(isoDay(h.date) < date ? isoDay(h.date) : date, date);
    try {
      const updated = await this.prisma.db.holiday.update({
        where: { id },
        data: {
          ...(input.date ? { date: toDate(input.date) } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.optional !== undefined ? { optional: input.optional } : {}),
          ...(input.kind ? { kind: input.kind } : {}),
          ...(input.state !== undefined ? { state: input.state ?? null } : {}),
          ...(input.note !== undefined ? { note: input.note ?? null } : {}),
          ...(input.locationId !== undefined ? { locationId: input.locationId ?? null } : {}),
          // A moved holiday is announced again for its new date.
          ...(input.date && input.date !== isoDay(h.date) ? { remindedAt: null } : {}),
        },
      });
      await this.audit.record('attendance.holiday_updated', 'Holiday', id, { name: updated.name });
      return { ...updated, date: isoDay(updated.date) };
    } catch (err) {
      return conflict(err, `${input.name ?? h.name} is already on ${date}`);
    }
  }

  async deleteHoliday(id: string) {
    const h = await this.prisma.db.holiday.findUnique({ where: { id } });
    if (!h) throw new NotFoundException('Holiday not found');
    if (isoDay(h.date) < todayIst()) await this.periods.assertOpen(isoDay(h.date));
    await this.prisma.db.holiday.delete({ where: { id } });
    await this.audit.record('attendance.holiday_removed', 'Holiday', id, { name: h.name });
  }

  /** Adds the national list for a year, and state lists for the states picked. */
  async preload(year: number, states: string[] = []) {
    const tenantId = requireTenantId();
    const national = nationalFor(year).map((h) => ({
      tenantId,
      date: toDate(h.date),
      name: h.name,
      kind: 'NATIONAL' as const,
    }));
    const state = states.flatMap((s) =>
      stateFor(year, s).map((h) => ({
        tenantId,
        date: toDate(h.date),
        name: h.name,
        kind: 'STATE' as const,
        state: h.state,
      })),
    );
    const res = await this.prisma.db.holiday.createMany({
      data: [...national, ...state],
      skipDuplicates: true,
    });
    await this.audit.record('attendance.holidays_preloaded', 'Holiday', String(year), {
      year,
      states,
      added: res.count,
    });
    return { added: res.count, festivalsKnown: Boolean(GAZETTED[year]) };
  }

  /** Kept for the old button: national holidays only. */
  addNational(year: number) {
    return this.preload(year);
  }
}
