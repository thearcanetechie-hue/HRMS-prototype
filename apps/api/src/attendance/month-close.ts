import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Post,
  Query,
} from '@nestjs/common';
import {
  leaveAdjustmentSchema,
  LeaveAdjustmentInput,
  leaveYearEndSchema,
  LeaveYearEndInput,
  monthCloseSchema,
  MonthCloseInput,
} from '@hrms/shared';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { RequirePermissions } from '../auth/decorators';
import { currentContext, requireTenantId } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { PolicyService } from '../policies/policies.module';
import { PrismaService } from '../prisma/prisma.service';
import { AttendanceService } from './attendance.service';
import { NotificationsService } from '../notifications/notifications.module';
import { isoDay, monthRange, toDate, todayIst } from './days';
import { LeaveService } from './leave.service';

const IST_MS = 5.5 * 3_600_000;
const monthName = (m: string) =>
  new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

const monthQuery = z.object({ month: z.string().regex(/^\d{4}-\d{2}$/) });
const ledgerQuery = z.object({
  employeeId: z.string().uuid(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
});

/**
 * Closing a month's attendance before payroll: HR sees every working day nobody marked,
 * decides what they become (absent by default, per policy), and closes the month. A closed
 * month can't change until it is reopened, and it can't be reopened once its payroll is locked.
 */
@Injectable()
export class MonthCloseService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attendance: AttendanceService,
    private readonly policies: PolicyService,
    private readonly audit: AuditService,
    private readonly leave: LeaveService,
    private readonly notifications: NotificationsService,
  ) {}

  async status(month: string) {
    const { start, end } = monthRange(month);
    const [row, register, policy, types, pendingLeave, pendingFixes, openPunches, unmatched, run] =
      await Promise.all([
        this.prisma.db.attendanceMonth.findUnique({
          where: { tenantId_month: { tenantId: requireTenantId(), month } },
        }),
        this.attendance.register({ month }),
        this.policies.get('attendance'),
        this.leave.types(),
        this.prisma.db.leaveRequest.findMany({
          where: {
            status: 'PENDING',
            startDate: { lte: toDate(end) },
            endDate: { gte: toDate(start) },
          },
          select: {
            id: true,
            startDate: true,
            endDate: true,
            employee: { select: { id: true, firstName: true, lastName: true } },
            leaveType: { select: { name: true } },
          },
          orderBy: { startDate: 'asc' },
        }),
        this.prisma.db.attendanceRegularisation.findMany({
          where: { status: 'PENDING', date: { gte: toDate(start), lte: toDate(end) } },
          select: {
            id: true,
            date: true,
            employee: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { date: 'asc' },
        }),
        this.prisma.db.attendanceRecord.findMany({
          where: {
            date: { gte: toDate(start), lte: toDate(end), lt: toDate(todayIst()) },
            checkIn: { not: null },
            checkOut: null,
            source: { not: 'HR' },
          },
          select: {
            date: true,
            employee: { select: { id: true, firstName: true, lastName: true } },
          },
          orderBy: { date: 'asc' },
        }),
        this.prisma.db.punch.groupBy({
          by: ['deviceUserId'],
          where: {
            employeeId: null,
            punchedAt: {
              gte: new Date(toDate(start).getTime() - IST_MS),
              lt: new Date(toDate(end).getTime() - IST_MS + 86_400_000),
            },
          },
          _count: true,
        }),
        this.prisma.db.payrollRun.findFirst({
          where: { month },
          select: { id: true, status: true },
        }),
      ]);
    const today = todayIst();
    // Days before someone joined or after they left are blank on the register but not unmarked.
    const people = await this.prisma.db.employee.findMany({
      where: { id: { in: register.rows.map((r) => r.employee.id) } },
      select: { id: true, dateOfJoining: true, dateOfExit: true },
    });
    const employed = (id: string, d: string) => {
      const p = people.find((x) => x.id === id);
      return Boolean(
        p && d >= isoDay(p.dateOfJoining) && (!p.dateOfExit || d <= isoDay(p.dateOfExit)),
      );
    };
    const unmarked = register.rows
      .map((r) => ({
        employee: r.employee,
        days: register.days.filter(
          (d, i) => d <= today && r.cells[i]?.code === '' && employed(r.employee.id, d),
        ),
        lates: r.lates,
        latePenaltyDays: r.latePenaltyDays,
      }))
      .filter((r) => r.days.length || r.latePenaltyDays);

    // What each person's month comes to, for HR to review before confirming.
    const unpaid = new Set(types.filter((t) => !t.paid).map((t) => t.code));
    const paidLeave = new Set(types.filter((t) => t.paid && !t.countsAsPresent).map((t) => t.code));
    const review = register.rows.map((r) => {
      let absent = 0,
        halfDays = 0,
        leave = 0,
        unpaidLeave = 0;
      r.cells.forEach((c, i) => {
        const d = register.days[i]!;
        if (d > today) return;
        const weight = c.halfDay ? 0.5 : 1;
        if (c.code === 'A') absent += 1;
        else if (c.code === 'HD') halfDays += 1;
        else if (unpaid.has(c.code)) unpaidLeave += weight;
        else if (paidLeave.has(c.code)) leave += weight;
      });
      const pending = unmarked.find((u) => u.employee.id === r.employee.id)?.days.length ?? 0;
      return {
        employee: r.employee,
        workingDays: r.workingDays,
        present: r.present,
        absent,
        halfDays,
        leave,
        unpaidLeave,
        unmarked: pending,
        lates: r.lates,
        latePenaltyDays: r.latePenaltyDays,
        /** Loss of pay if the month were closed now, with unmarked days as the policy says. */
        lopDays:
          absent +
          halfDays * 0.5 +
          unpaidLeave +
          r.latePenaltyDays +
          (policy.unmarkedDays === 'A' ? pending : 0),
      };
    });

    const person = (e: { firstName: string; lastName: string }) =>
      `${e.firstName} ${e.lastName}`.trim();
    const issues = [
      ...pendingLeave.map((l) => ({
        kind: 'PENDING_LEAVE' as const,
        severity: 'error' as const,
        employeeId: l.employee.id,
        text: `${person(l.employee)}: ${l.leaveType.name} ${isoDay(l.startDate)} to ${isoDay(l.endDate)} is waiting for approval`,
      })),
      ...pendingFixes.map((f) => ({
        kind: 'PENDING_FIX' as const,
        severity: 'error' as const,
        employeeId: f.employee.id,
        text: `${person(f.employee)}: an attendance fix for ${isoDay(f.date)} is waiting for approval`,
      })),
      ...openPunches.map((p) => ({
        kind: 'NO_CHECKOUT' as const,
        severity: 'warning' as const,
        employeeId: p.employee.id,
        text: `${person(p.employee)}: checked in on ${isoDay(p.date)} but never checked out (counted as present)`,
      })),
      ...unmatched.map((u) => ({
        kind: 'UNMATCHED_PUNCHES' as const,
        severity: 'warning' as const,
        employeeId: null,
        text: `Device user #${u.deviceUserId} punched ${u._count} times this month but isn’t linked to anyone`,
      })),
      ...unmarked
        .filter((u) => u.days.length)
        .map((u) => ({
          kind: 'UNMARKED' as const,
          severity: 'warning' as const,
          employeeId: u.employee.id,
          text: `${person(u.employee)}: ${u.days.length} working ${u.days.length === 1 ? 'day has' : 'days have'} no mark (${u.days.slice(0, 4).join(', ')}${u.days.length > 4 ? '…' : ''})`,
        })),
    ];

    return {
      issues,
      review,
      errors: issues.filter((i) => i.severity === 'error').length,
      payroll: run ? { id: run.id, status: run.status } : null,
      month,
      status: row?.status ?? 'OPEN',
      closedAt: row?.closedAt?.toISOString() ?? null,
      canClose: month < today.slice(0, 7),
      unmarkedAs: policy.unmarkedDays,
      unmarked,
      unmarkedDays: unmarked.reduce((n, r) => n + r.days.length, 0),
    };
  }

  async close(input: MonthCloseInput) {
    const tenantId = requireTenantId();
    if (input.month >= todayIst().slice(0, 7))
      throw new BadRequestException('A month can be closed once it has ended');
    const current = await this.status(input.month);
    if (current.status === 'CLOSED') throw new ConflictException('This month is already closed');
    if (current.errors)
      throw new BadRequestException(
        `Clear the ${current.errors} ${current.errors === 1 ? 'item' : 'items'} waiting for approval first`,
      );
    const userId = currentContext().userId ?? null;
    const rows = current.unmarked.flatMap((r) =>
      r.days.map((d) => ({
        tenantId,
        employeeId: r.employee.id,
        date: toDate(d),
        status: input.unmarkedAs,
        source: 'HR' as const,
        note: 'Unmarked when the month was closed',
        markedById: userId,
      })),
    );
    await this.prisma.db.$transaction([
      this.prisma.db.attendanceRecord.createMany({ data: rows, skipDuplicates: true }),
      this.prisma.db.attendanceMonth.upsert({
        where: { tenantId_month: { tenantId, month: input.month } },
        create: {
          tenantId,
          month: input.month,
          status: 'CLOSED',
          closedAt: new Date(),
          closedById: userId,
        },
        update: { status: 'CLOSED', closedAt: new Date(), closedById: userId },
      }),
    ]);
    await this.audit.record('attendance.month_closed', 'AttendanceMonth', input.month, {
      month: input.month,
      unmarked: rows.length,
      as: input.unmarkedAs,
    });
    // Hand the month to payroll: everyone who runs payroll hears it's ready.
    const payrollUsers = await this.notifications.usersWith(tenantId, 'payroll.manage');
    await this.notifications.notify(tenantId, payrollUsers, {
      kind: 'attendance.month_closed',
      title: `${monthName(input.month)} attendance is closed and ready for payroll`,
      body: `HR confirmed the attendance and leave report. Loss of pay totals ${current.review
        .reduce(
          (n, r) =>
            n +
            r.absent +
            r.halfDays * 0.5 +
            r.unpaidLeave +
            r.latePenaltyDays +
            (input.unmarkedAs === 'A' ? r.unmarked : 0),
          0,
        )
        .toFixed(1)} days across ${current.review.length} people.`,
      link: '/payroll',
    });
    return {
      month: input.month,
      status: 'CLOSED',
      marked: rows.length,
      sentTo: payrollUsers.length,
    };
  }

  async reopen(month: string) {
    const run = await this.prisma.db.payrollRun.findFirst({
      where: { month, status: { in: ['LOCKED', 'PAID'] } },
    });
    if (run)
      throw new BadRequestException('Payroll for this month is locked. Unlock payroll first.');
    const res = await this.prisma.db.attendanceMonth.updateMany({
      where: { month, status: 'CLOSED' },
      data: { status: 'OPEN', closedAt: null, closedById: null },
    });
    if (!res.count) throw new BadRequestException('This month isn’t closed');
    await this.audit.record('attendance.month_reopened', 'AttendanceMonth', month, { month });
    return { month, status: 'OPEN' };
  }
}

@Controller()
export class LeaveRulesController {
  constructor(
    private readonly close: MonthCloseService,
    private readonly leave: LeaveService,
  ) {}

  @Get('attendance/close')
  @RequirePermissions('attendance.manage')
  status(@Query(new ZodPipe(monthQuery)) q: z.infer<typeof monthQuery>) {
    return this.close.status(q.month);
  }

  @Post('attendance/close')
  @RequirePermissions('attendance.manage')
  @HttpCode(200)
  closeMonth(@Body(new ZodPipe(monthCloseSchema)) body: MonthCloseInput) {
    return this.close.close(body);
  }

  @Post('attendance/close/reopen')
  @RequirePermissions('attendance.manage')
  @HttpCode(200)
  reopen(@Body(new ZodPipe(monthQuery)) body: z.infer<typeof monthQuery>) {
    return this.close.reopen(body.month);
  }

  @Get('leave/ledger')
  ledger(@Query(new ZodPipe(ledgerQuery)) q: z.infer<typeof ledgerQuery>) {
    return this.leave.ledger(q.employeeId, q.year ?? Number(todayIst().slice(0, 4)));
  }

  @Post('leave/adjustments')
  @RequirePermissions('attendance.manage')
  adjust(@Body(new ZodPipe(leaveAdjustmentSchema)) body: LeaveAdjustmentInput) {
    return this.leave.adjust(body);
  }

  @Post('leave/year-end')
  @RequirePermissions('attendance.manage')
  @HttpCode(200)
  yearEnd(@Body(new ZodPipe(leaveYearEndSchema)) body: LeaveYearEndInput) {
    return this.leave.yearEnd(body);
  }
}
