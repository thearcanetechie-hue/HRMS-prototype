import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Holiday } from '@prisma/client';
import { requestContext } from '../common/request-context';
import { NotificationsService } from '../notifications/notifications.module';
import { PolicyService } from '../policies/policies.module';
import { PrismaService } from '../prisma/prisma.service';
import { sameState } from './calendar';
import { addDays, isoDay, todayIst, toDate } from './days';

const TICK_MS = 15 * 60_000;

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

/**
 * Tells people about a holiday the day before (24 hours ahead), in the app and by email as the
 * attendance policy says. Holidays declared at short notice are announced straight away. Each
 * holiday is announced once.
 */
@Injectable()
export class HolidayRemindersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('HolidayReminders');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly policies: PolicyService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), TICK_MS);
    this.timer.unref();
    setTimeout(() => void this.tick(), 20_000).unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Every holiday today or tomorrow that hasn't been announced, in every workspace. */
  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const today = todayIst();
      const due = await this.prisma.holiday.findMany({
        where: {
          optional: false,
          remindedAt: null,
          date: { gte: toDate(today), lte: toDate(addDays(today, 1)) },
        },
      });
      for (const h of due)
        await requestContext.run({ tenantId: h.tenantId }, () => this.announce(h));
    } catch (err) {
      this.logger.error('Holiday reminders failed', err);
    } finally {
      this.running = false;
    }
  }

  /** People who get a holiday off: everyone, one location, or one state's offices. */
  async recipients(h: Pick<Holiday, 'tenantId' | 'locationId' | 'state'>) {
    const people = await this.prisma.employee.findMany({
      where: {
        tenantId: h.tenantId,
        status: { not: 'EXITED' },
        userId: { not: null },
        ...(h.locationId && !h.state ? { locationId: h.locationId } : {}),
      },
      select: { userId: true, location: { select: { state: true } } },
    });
    return people
      .filter((p) => !h.state || sameState(h.state, p.location?.state))
      .map((p) => p.userId!);
  }

  /** Sends the notice for one holiday now (must run inside its workspace). */
  async announce(h: Holiday) {
    const day = isoDay(h.date);
    const today = todayIst();
    const when = day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : longDate(day);
    const policy = (await this.policies.get('attendance')).holidayReminders;
    const userIds = await this.recipients(h);
    const emergency = h.kind === 'EMERGENCY';
    const sent = await this.notifications.notify(
      h.tenantId,
      userIds,
      {
        kind: emergency ? 'holiday.emergency' : 'holiday.reminder',
        title: emergency
          ? `Office closed ${when.toLowerCase() === 'today' ? 'today' : `on ${longDate(day)}`}: ${h.name}`
          : `${when}, ${longDate(day)}, is a holiday: ${h.name}`,
        body: [
          emergency
            ? `The office is closed on ${longDate(day)} (${h.name}).`
            : `Reminder: ${longDate(day)} is a holiday for ${h.name}. Enjoy the day off.`,
          h.state ? `This holiday is for offices in ${h.state}.` : '',
          h.note ?? '',
        ]
          .filter(Boolean)
          .join(' '),
        link: '/attendance?tab=holidays',
      },
      { inApp: policy.inApp || emergency, email: policy.email },
    );
    await this.prisma.holiday.update({ where: { id: h.id }, data: { remindedAt: new Date() } });
    this.logger.log(`Announced ${h.name} on ${day} to ${sent} people`);
    return sent;
  }
}
