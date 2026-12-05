import { Injectable } from '@nestjs/common';
import type { ShiftKind } from '@prisma/client';
import { requireTenantId } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';
import { addDays, eachDay, istMinutes, isoDay, toDate } from './days';

const IST_MS = 5.5 * 3_600_000;
const DAY_MIN = 1440;

export interface ShiftRule {
  id: string;
  name: string;
  kind: ShiftKind;
  /** Minutes past midnight in India. A night shift's end is smaller than its start. */
  start: number;
  end: number;
  grace: number;
  fullDay: number;
  halfDay: number;
  offs: Set<number>;
  /**
   * Where one work day hands over to the next: the middle of the hours nobody on this shift
   * works. Punches before it belong to the previous day, so a night shift that starts at 22:00
   * and ends at 06:00 is one day, not two.
   */
  boundary: number;
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/** True when a shift ends on the next calendar day. */
export const crossesMidnight = (startTime: string, endTime: string) =>
  minutes(endTime) <= minutes(startTime);

export function toRule(s: {
  id: string;
  name: string;
  kind?: ShiftKind;
  startTime: string;
  endTime: string;
  graceMinutes: number;
  fullDayMinutes: number;
  halfDayMinutes: number;
  weeklyOffs: number[];
}): ShiftRule {
  const start = minutes(s.startTime);
  const end = minutes(s.endTime);
  const offLength = (start - end + DAY_MIN) % DAY_MIN || DAY_MIN;
  return {
    id: s.id,
    name: s.name,
    kind: s.kind ?? 'FIXED',
    start,
    end,
    grace: s.graceMinutes,
    fullDay: s.fullDayMinutes,
    halfDay: s.halfDayMinutes,
    offs: new Set(s.weeklyOffs),
    boundary: Math.round(end + offLength / 2) % DAY_MIN,
  };
}

export interface Rotation {
  shiftIds: string[];
  weeksPerShift: number;
  startsOn: string;
}

/** The shift a rotating roster puts someone on for a day. */
export function rotationShiftId(r: Rotation, day: string): string | null {
  if (!r.shiftIds.length) return null;
  const weeks = Math.floor(
    (toDate(day).getTime() - toDate(r.startsOn).getTime()) / (7 * 86_400_000),
  );
  if (weeks < 0) return r.shiftIds[0]!;
  return r.shiftIds[Math.floor(weeks / Math.max(1, r.weeksPerShift)) % r.shiftIds.length]!;
}

interface Person {
  shiftId: string | null;
  rotation: Rotation | null;
  locationId: string | null;
  state: string | null;
}

export const sameState = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());

/**
 * Which days people work, from their shift (or rotating roster), weekly offs and the holiday
 * list, for a set of employees and dates loaded up front so lookups stay synchronous.
 */
export class WorkCalendar {
  constructor(
    private readonly fallback: ShiftRule,
    private readonly shifts: Map<string, ShiftRule>,
    private readonly people: Map<string, Person>,
    private readonly holidays: {
      date: string;
      name: string;
      locationId: string | null;
      state: string | null;
    }[],
  ) {}

  /** The person's shift on a day (a rotation can change it week to week). */
  shiftOf(employeeId: string, day?: string): ShiftRule {
    const p = this.people.get(employeeId);
    if (!p) return this.fallback;
    if (p.rotation && day) {
      const id = rotationShiftId(p.rotation, day);
      const rule = id ? this.shifts.get(id) : undefined;
      if (rule) return rule;
    }
    return (p.shiftId && this.shifts.get(p.shiftId)) || this.fallback;
  }

  /**
   * The holiday a person has off on a day, if any: company-wide, for their location, or for
   * their location's state. Optional holidays are not days off.
   */
  holiday(employeeId: string, day: string) {
    const p = this.people.get(employeeId);
    const loc = p?.locationId ?? null;
    return (
      this.holidays.find(
        (h) =>
          h.date === day &&
          (h.state ? sameState(h.state, p?.state) : !h.locationId || h.locationId === loc),
      ) ?? null
    );
  }

  /** 'W' for a weekly off, 'H' for a holiday, or null on a working day. */
  dayOff(employeeId: string, day: string): 'W' | 'H' | null {
    if (this.shiftOf(employeeId, day).offs.has(toDate(day).getUTCDay())) return 'W';
    return this.holiday(employeeId, day) ? 'H' : null;
  }

  isWorking(employeeId: string, day: string) {
    return this.dayOff(employeeId, day) === null;
  }

  workingDays(employeeId: string, start: string, end: string) {
    return eachDay(start, end).filter((d) => this.isWorking(employeeId, d)).length;
  }

  /** The work day a punch or check-in belongs to, allowing for shifts that cross midnight. */
  workDay(employeeId: string, t: Date) {
    const calendarDay = new Date(t.getTime() + IST_MS).toISOString().slice(0, 10);
    const rule = this.shiftOf(employeeId, calendarDay);
    return istMinutes(t) < rule.boundary ? addDays(calendarDay, -1) : calendarDay;
  }

  /** The stretch of time whose punches make up a person's work day. */
  window(employeeId: string, day: string) {
    const rule = this.shiftOf(employeeId, day);
    const from = new Date(toDate(day).getTime() - IST_MS + rule.boundary * 60_000);
    return { from, to: new Date(from.getTime() + 86_400_000) };
  }

  isLate(employeeId: string, checkIn: Date) {
    const s = this.shiftOf(employeeId, this.workDay(employeeId, checkIn));
    if (s.kind === 'FLEXIBLE') return false;
    const sinceBoundary = (istMinutes(checkIn) - s.boundary + DAY_MIN) % DAY_MIN;
    const startSinceBoundary = (s.start - s.boundary + DAY_MIN) % DAY_MIN;
    return sinceBoundary > startSinceBoundary + s.grace;
  }

  /** P for a full day's work, HD for less. */
  statusFor(employeeId: string, checkIn: Date, checkOut: Date) {
    const worked = (checkOut.getTime() - checkIn.getTime()) / 60_000;
    return worked >= this.shiftOf(employeeId, this.workDay(employeeId, checkIn)).fullDay
      ? 'P'
      : 'HD';
  }
}

@Injectable()
export class WorkCalendarService {
  constructor(private readonly prisma: PrismaService) {}

  /** The workspace's default shift, created on first use for workspaces made after it existed. */
  async defaultShift() {
    const found = await this.prisma.db.shift.findFirst({ where: { isDefault: true } });
    if (found) return found;
    return this.prisma.db.shift.upsert({
      where: { tenantId_name: { tenantId: requireTenantId(), name: 'General' } },
      create: {
        tenantId: requireTenantId(),
        name: 'General',
        startTime: '09:30',
        endTime: '18:30',
        graceMinutes: 30,
        isDefault: true,
      },
      update: { isDefault: true },
    });
  }

  async load(employeeIds: string[], from: string, to: string) {
    const [fallback, shifts, employees, holidays] = await Promise.all([
      this.defaultShift(),
      this.prisma.db.shift.findMany(),
      this.prisma.db.employee.findMany({
        where: { id: { in: employeeIds } },
        select: {
          id: true,
          locationId: true,
          shiftId: true,
          location: { select: { state: true } },
          rotation: { select: { shiftIds: true, weeksPerShift: true, startsOn: true } },
        },
      }),
      this.prisma.db.holiday.findMany({
        where: { optional: false, date: { gte: toDate(from), lte: toDate(to) } },
        select: { date: true, name: true, locationId: true, state: true },
      }),
    ]);
    return new WorkCalendar(
      toRule(fallback),
      new Map(shifts.map((s) => [s.id, toRule(s)])),
      new Map(
        employees.map((e) => [
          e.id,
          {
            shiftId: e.shiftId,
            locationId: e.locationId,
            state: e.location?.state ?? null,
            rotation: e.rotation
              ? {
                  shiftIds: e.rotation.shiftIds,
                  weeksPerShift: e.rotation.weeksPerShift,
                  startsOn: isoDay(e.rotation.startsOn),
                }
              : null,
          },
        ]),
      ),
      holidays.map((h) => ({ ...h, date: isoDay(h.date) })),
    );
  }
}
