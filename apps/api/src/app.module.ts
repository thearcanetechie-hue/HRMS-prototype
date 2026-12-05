import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { NextFunction, Request, Response } from 'express';
import { AssetsModule } from './assets/assets.module';
import { ClaimsModule } from './claims/claims.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { PayrollModule } from './payroll/payroll.module';
import { PerformanceModule } from './performance/performance.module';
import { LearningModule } from './learning/learning.module';
import { EngagementModule } from './engagement/engagement.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { IntegrationsModule } from './integrations/integrations.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { InboxModule } from './inbox/inbox.module';
import { PoliciesModule } from './policies/policies.module';
import { AttendanceModule } from './attendance/attendance.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AuditModule } from './audit/audit.module';
import { AuthGuard } from './auth/auth.guard';
import { AuthModule } from './auth/auth.module';
import { PrismaExceptionFilter } from './common/prisma-exception.filter';
import { requestContext } from './common/request-context';
import { validateEnv } from './config';
import { CryptoModule } from './crypto/crypto.module';
import { DocumentsModule } from './documents/documents.module';
import { EmployeesModule } from './employees/employees.module';
import { HealthController } from './health/health.controller';
import { OrgModule } from './org/org.module';
import { PrismaModule } from './prisma/prisma.module';
import { RolesModule } from './roles/roles.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    PrismaModule,
    CryptoModule,
    AuthModule,
    AuditModule,
    OrgModule,
    EmployeesModule,
    RolesModule,
    DocumentsModule,
    AttendanceModule,
    NotificationsModule,
    AssetsModule,
    DashboardModule,
    ClaimsModule,
    PayrollModule,
    PerformanceModule,
    LearningModule,
    EngagementModule,
    AnalyticsModule,
    IntegrationsModule,
    AssessmentsModule,
    InboxModule,
    PoliciesModule,
  ],
  controllers: [HealthController],
  providers: [
    // Order matters: throttle before auth so brute-force attempts are cut off early.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply((req: Request, _res: Response, next: NextFunction) =>
        requestContext.run({ ip: req.ip }, next),
      )
      .forRoutes('*');
  }
}
