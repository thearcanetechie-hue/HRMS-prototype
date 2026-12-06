import {
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { teamSchema, TeamInput, updateTeamSchema, UpdateTeamInput } from '@hrms/shared';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { currentContext, requireTenantId } from '../common/request-context';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { LeaveService, Viewer } from './leave.service';

/**
 * Teams: groups that HR or managers set up to follow attendance together, across departments
 * if they like (a project squad, a night crew). HR sees and edits every team; a manager sees
 * the teams they made or lead, and can only put their own reporting line on them.
 */
@Injectable()
export class TeamsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leave: LeaveService,
    private readonly audit: AuditService,
  ) {}

  private canSeeAll(v: Viewer) {
    return v.manage || v.readAll;
  }

  private mine(v: Viewer): Prisma.TeamWhereInput {
    const userId = currentContext().userId;
    return {
      OR: [...(userId ? [{ createdById: userId }] : []), ...(v.self ? [{ leadId: v.self }] : [])],
    };
  }

  async list() {
    const v = await this.leave.viewer();
    const rows = await this.prisma.db.team.findMany({
      where: this.canSeeAll(v) ? {} : this.mine(v),
      include: {
        lead: { select: { id: true, firstName: true, lastName: true } },
        members: { select: { employeeId: true } },
      },
      orderBy: { name: 'asc' },
    });
    return rows.map(({ members, ...t }) => ({
      ...t,
      memberIds: members.map((m) => m.employeeId),
      canEdit: v.manage || t.createdById === currentContext().userId || t.leadId === v.self,
    }));
  }

  private async assertCanAdd(v: Viewer, ids: string[]) {
    if (v.manage) return;
    const outside = ids.filter((id) => !v.team.has(id) && id !== v.self);
    if (outside.length)
      throw new ForbiddenException('You can add people in your own reporting line');
  }

  private async editable(id: string) {
    const v = await this.leave.viewer();
    const team = await this.prisma.db.team.findUnique({ where: { id } });
    if (!team) throw new NotFoundException('Team not found');
    if (!v.manage && team.createdById !== currentContext().userId && team.leadId !== v.self)
      throw new ForbiddenException('Only HR and the team’s lead can change it');
    return { v, team };
  }

  async create(input: TeamInput) {
    const v = await this.leave.viewer();
    if (!v.manage && !v.team.size) throw new ForbiddenException('HR and managers set up teams');
    await this.assertCanAdd(v, input.memberIds);
    const tenantId = requireTenantId();
    try {
      const team = await this.prisma.db.team.create({
        data: {
          tenantId,
          name: input.name,
          leadId: input.leadId ?? (v.manage ? null : v.self),
          lowAttendancePercent: input.lowAttendancePercent ?? null,
          createdById: currentContext().userId ?? null,
          members: {
            create: [...new Set(input.memberIds)].map((employeeId) => ({ tenantId, employeeId })),
          },
        },
      });
      await this.audit.record('attendance.team_created', 'Team', team.id, { name: team.name });
      return team;
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new ConflictException(`A team called ${input.name} already exists`);
      throw err;
    }
  }

  async update(id: string, input: UpdateTeamInput) {
    const { v } = await this.editable(id);
    const tenantId = requireTenantId();
    if (input.memberIds) await this.assertCanAdd(v, input.memberIds);
    try {
      await this.prisma.db.$transaction(async (tx) => {
        await tx.team.update({
          where: { id },
          data: {
            ...(input.name ? { name: input.name } : {}),
            ...(input.leadId !== undefined ? { leadId: input.leadId ?? null } : {}),
            ...(input.lowAttendancePercent !== undefined
              ? { lowAttendancePercent: input.lowAttendancePercent ?? null }
              : {}),
          },
        });
        if (input.memberIds) {
          await tx.teamMember.deleteMany({ where: { teamId: id } });
          await tx.teamMember.createMany({
            data: [...new Set(input.memberIds)].map((employeeId) => ({
              tenantId,
              teamId: id,
              employeeId,
            })),
          });
        }
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new ConflictException(`A team called ${input.name} already exists`);
      throw err;
    }
    await this.audit.record('attendance.team_updated', 'Team', id, {});
    return (await this.list()).find((t) => t.id === id);
  }

  async remove(id: string) {
    const { team } = await this.editable(id);
    await this.prisma.db.team.delete({ where: { id } });
    await this.audit.record('attendance.team_deleted', 'Team', id, { name: team.name });
  }
}

@Controller('teams')
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Get()
  list() {
    return this.teams.list();
  }

  @Post()
  create(@Body(new ZodPipe(teamSchema)) body: TeamInput) {
    return this.teams.create(body);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateTeamSchema)) body: UpdateTeamInput,
  ) {
    return this.teams.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.teams.remove(id);
  }
}
