import {
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MailService } from '../auth/mail.service';
import { currentContext, requireTenantId } from '../common/request-context';
import { PrismaService } from '../prisma/prisma.service';

export interface NoticeInput {
  kind: string;
  title: string;
  body?: string;
  link?: string;
}

/**
 * In-app notifications under the bell in the top bar, with an optional email copy. Works inside
 * a request or from a background job (pass the workspace explicitly), so it uses the unscoped
 * client and always filters by workspace itself.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
  ) {}

  async notify(
    tenantId: string,
    userIds: string[],
    notice: NoticeInput,
    opts: { inApp?: boolean; email?: boolean } = { inApp: true },
  ) {
    const ids = [...new Set(userIds)];
    if (!ids.length) return 0;
    if (opts.inApp !== false)
      await this.prisma.notification.createMany({
        data: ids.map((userId) => ({ tenantId, userId, ...notice })),
      });
    if (opts.email) {
      const users = await this.prisma.user.findMany({
        where: { tenantId, id: { in: ids }, status: 'ACTIVE' },
        select: { email: true },
      });
      for (const u of users)
        await this.mail.send({
          tenantId,
          to: u.email,
          subject: notice.title,
          text: [notice.body ?? '', '', 'Sent by your HRMS workspace.'].join('\n'),
        });
    }
    return ids.length;
  }

  /** Users in a workspace whose roles include a permission. */
  async usersWith(tenantId: string, permission: string) {
    const rows = await this.prisma.user.findMany({
      where: {
        tenantId,
        status: 'ACTIVE',
        roles: { some: { role: { permissions: { has: permission } } } },
      },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async list() {
    const userId = currentContext().userId;
    if (!userId) return { unread: 0, items: [] };
    const tenantId = requireTenantId();
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({
        where: { tenantId, userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.notification.count({ where: { tenantId, userId, readAt: null } }),
    ]);
    return { unread, items };
  }

  async markRead(id?: string) {
    const userId = currentContext().userId;
    if (!userId) return { ok: true };
    await this.prisma.notification.updateMany({
      where: { tenantId: requireTenantId(), userId, readAt: null, ...(id ? { id } : {}) },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }
}

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list() {
    return this.notifications.list();
  }

  @Post('read')
  @HttpCode(200)
  readAll() {
    return this.notifications.markRead();
  }

  @Post(':id/read')
  @HttpCode(200)
  readOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(id);
  }
}

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [NotificationsService],
  exports: [NotificationsService],
})
export class NotificationsModule {}
