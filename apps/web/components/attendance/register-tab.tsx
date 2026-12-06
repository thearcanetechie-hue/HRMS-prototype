'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { Gauge, Pencil, Plus, Trash2, TriangleAlert, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FixesCard } from '../attendance-setup';
import { MarkForm } from '../leave';
import { Avatar } from '../ui/avatar';
import { SearchField } from '../ui/bits';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Chip } from '../ui/chip';
import { Dialog, DialogClose, DialogContent } from '../ui/dialog';
import { Field, FormError, Input, Select } from '../ui/input';
import { Banner, Empty } from '../ui/page';
import { Skeleton } from '../ui/progress';
import { TONE_FILL, TONE_TINT, type Tone } from '../ui/tone';
import {
  api,
  type AttendanceRegister,
  type AttendanceToday,
  type Named,
  type TeamItem,
} from '@/lib/api';
import { initials } from '@/lib/format';
import { useSession } from '@/lib/session';
import { cn } from '@/lib/utils';
import { errorText, fullName, monthLabel, MonthPicker, PeoplePicker, usePeople } from './shared';

const WEEKDAY = ['Su', 'M', 'T', 'W', 'T', 'F', 'Sa'];
const MARKS: Record<string, { label: string; tone: Tone }> = {
  P: { label: 'Present', tone: 'success' },
  A: { label: 'Absent', tone: 'danger' },
  HD: { label: 'Half day', tone: 'warning' },
};

type Scope = { kind: 'all' } | { kind: 'team'; id: string } | { kind: 'dept'; id: string };

/** Register log: the month's grid, filtered by all, a team or a department, or low attendance. */
export function RegisterTab({
  month,
  onMonth,
  onToast,
}: {
  month: string;
  onMonth: (m: string) => void;
  onToast: (m: string) => void;
}) {
  const { can } = useSession();
  const manage = can('attendance.manage');
  const [scope, setScope] = useState<Scope>({ kind: 'all' });
  const [lowOnly, setLowOnly] = useState(false);
  const [q, setQ] = useState('');
  const [register, setRegister] = useState<AttendanceRegister | null>(null);
  const [today, setToday] = useState<AttendanceToday | null>(null);
  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [departments, setDepartments] = useState<Named[]>([]);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<'mark' | 'teams' | 'cutoff' | null>(null);

  const loadRegister = useCallback(async () => {
    try {
      const p = new URLSearchParams({ month });
      if (scope.kind === 'team') p.set('teamId', scope.id);
      if (scope.kind === 'dept') p.set('departmentId', scope.id);
      setRegister(await api<AttendanceRegister>(`/attendance/register?${p}`));
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load the register.'));
    }
  }, [month, scope]);
  const loadTeams = useCallback(() => {
    api<TeamItem[]>('/teams')
      .then(setTeams)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void loadRegister();
  }, [loadRegister]);
  useEffect(() => {
    loadTeams();
    api<Named[]>('/org/departments')
      .then(setDepartments)
      .catch(() => undefined);
    api<AttendanceToday>('/attendance/today')
      .then(setToday)
      .catch(() => undefined);
  }, [loadTeams]);

  async function mark(employeeId: string, date: string, code: string) {
    try {
      await api('/attendance/marks', {
        method: 'PUT',
        body: JSON.stringify({ employeeId, date, code }),
      });
      void loadRegister();
    } catch (err) {
      onToast(errorText(err, 'Could not change that day'));
    }
  }

  const team = scope.kind === 'team' ? teams.find((t) => t.id === scope.id) : undefined;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (register?.rows ?? []).filter(
      (r) =>
        (!lowOnly || r.low) &&
        (!needle ||
          `${fullName(r.employee)} ${r.employee.employeeCode}`.toLowerCase().includes(needle)),
    );
  }, [register, lowOnly, q]);
  const lowCount = register?.rows.filter((r) => r.low).length ?? 0;
  const cutoff = register?.lowAttendancePercent ?? 75;

  const kpis: [string, number | undefined, Tone][] = [
    ['Present today', today?.present, 'success'],
    ['Late', today?.late, 'warning'],
    ['Absent', today?.absent, 'danger'],
    ['On leave', today?.onLeave, 'info'],
    ['Not checked in', today?.notMarked, 'detail'],
  ];

  return (
    <div className="grid gap-5">
      {error && <Banner>{error}</Banner>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {kpis.map(([label, value, tone]) => (
          <Card key={label} className="flex items-center gap-3 p-4 sm:p-4">
            <span className={cn('size-2.5 shrink-0 rounded-full', TONE_FILL[tone])} />
            <span className="grow text-[13px] font-semibold text-muted-foreground">{label}</span>
            <span className="text-xl font-extrabold tabular">{value ?? '–'}</span>
          </Card>
        ))}
        <button
          type="button"
          onClick={() => setLowOnly((v) => !v)}
          className={cn(
            'flex cursor-pointer items-center gap-3 rounded-[20px] p-4 text-left shadow-raised transition-all',
            lowOnly ? 'bg-danger/10' : 'bg-surface',
          )}
        >
          <TriangleAlert className="size-4 shrink-0 text-danger" />
          <span className="grow text-[13px] font-semibold text-muted-foreground">
            Below {cutoff}%
          </span>
          <span className="text-xl font-extrabold text-danger tabular">{lowCount}</span>
        </button>
      </div>

      <Card>
        <CardHeader className="flex-wrap">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2">
              Register log
              {register?.closed && (
                <span className="rounded-full bg-success/12 px-2 py-0.5 text-xs font-bold text-success">
                  Closed
                </span>
              )}
            </CardTitle>
            <CardDescription>
              {register?.canMark
                ? 'Click any day to change it. Weekly offs and holidays are shaded.'
                : `${monthLabel(month)}. Weekly offs and holidays are shaded.`}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <MonthPicker month={month} onChange={onMonth} />
            {manage && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setDialog('mark')}
                disabled={!register?.rows.length}
              >
                <Pencil /> Mark attendance
              </Button>
            )}
          </div>
        </CardHeader>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Chip active={scope.kind === 'all'} onClick={() => setScope({ kind: 'all' })}>
            All teams
          </Chip>
          <Select
            aria-label="Team"
            className={cn(
              'h-9 w-auto min-w-36 rounded-full',
              scope.kind === 'team' && 'text-primary',
            )}
            value={scope.kind === 'team' ? scope.id : ''}
            onChange={(e) =>
              setScope(e.target.value ? { kind: 'team', id: e.target.value } : { kind: 'all' })
            }
          >
            <option value="">{teams.length ? 'Team…' : 'No teams yet'}</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.memberIds.length})
              </option>
            ))}
          </Select>
          <Select
            aria-label="Department"
            className={cn(
              'h-9 w-auto min-w-36 rounded-full',
              scope.kind === 'dept' && 'text-primary',
            )}
            value={scope.kind === 'dept' ? scope.id : ''}
            onChange={(e) =>
              setScope(e.target.value ? { kind: 'dept', id: e.target.value } : { kind: 'all' })
            }
          >
            <option value="">Department…</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </Select>
          <Chip active={lowOnly} onClick={() => setLowOnly((v) => !v)}>
            <TriangleAlert /> Low attendance
          </Chip>
          <Button size="sm" variant="ghost" onClick={() => setDialog('cutoff')}>
            <Gauge /> Cutoff {cutoff}%{team?.lowAttendancePercent != null && ' (team)'}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDialog('teams')}>
            <Users /> Teams
          </Button>
          <SearchField
            className="h-9 sm:ml-auto sm:max-w-60"
            placeholder="Find a person"
            aria-label="Find a person in the register"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>

        <Legend register={register} />
        {!register ? (
          <Skeleton className="h-64" />
        ) : rows.length === 0 ? (
          <Empty>
            {lowOnly
              ? `No one is below ${cutoff}% in ${monthLabel(month)}.`
              : scope.kind === 'team' && !team?.memberIds.length
                ? 'This team has no one in it yet. Add people from Teams.'
                : 'No one to show for this month.'}
          </Empty>
        ) : (
          <Grid register={register} rows={rows} onMark={mark} />
        )}
      </Card>

      <FixesCard hasEmployee={false} onToast={onToast} onChanged={() => void loadRegister()} />

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'mark' && register && (
          <DialogContent title="Mark attendance" aria-describedby={undefined}>
            <MarkForm
              register={register}
              idPrefix="dlg"
              onSaved={(m) => {
                setDialog(null);
                onToast(m);
                void loadRegister();
              }}
            />
          </DialogContent>
        )}
        {dialog === 'teams' && (
          <TeamsDialog
            teams={teams}
            onChanged={() => {
              loadTeams();
              void loadRegister();
            }}
            onToast={onToast}
          />
        )}
        {dialog === 'cutoff' && (
          <CutoffDialog
            team={team ?? null}
            current={cutoff}
            canCompany={manage}
            onDone={(m) => {
              setDialog(null);
              onToast(m);
              loadTeams();
              void loadRegister();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function Legend({ register }: { register: AttendanceRegister | null }) {
  return (
    <div className="mb-3 flex flex-wrap gap-1.5">
      {[
        ...Object.entries(MARKS).map(([code, m]) => [code, m.label, m.tone] as const),
        ['H', 'Holiday', 'primary'] as const,
        ...(register?.leaveTypes ?? [])
          .filter((t) => t.active)
          .map((t) => [t.code, t.name, t.tone] as const),
      ].map(([code, label, tone]) => (
        <span
          key={code}
          className={cn('rounded-full px-2.5 py-1 text-xs font-bold', TONE_TINT[tone])}
        >
          {code} {label}
        </span>
      ))}
    </div>
  );
}

function Grid({
  register,
  rows,
  onMark,
}: {
  register: AttendanceRegister;
  rows: AttendanceRegister['rows'];
  onMark: (employeeId: string, date: string, code: string) => void;
}) {
  const toneOf = (code: string): Tone | null =>
    MARKS[code]?.tone ?? register.leaveTypes.find((t) => t.code === code)?.tone ?? null;
  const options = [
    ...Object.entries(MARKS).map(([code, m]) => ({ code, label: m.label, tone: m.tone })),
    ...register.leaveTypes
      .filter((t) => t.active)
      .map((t) => ({ code: t.code, label: t.name, tone: t.tone })),
  ];

  return (
    <div className="-mx-2 overflow-x-auto px-2 pb-2">
      <table className="border-separate border-spacing-1 text-[13px]">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 w-[210px] min-w-[170px] bg-surface text-left text-xs font-bold text-muted-foreground uppercase">
              Employee
            </th>
            {register.days.map((d) => {
              const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
              const holiday = register.holidays.find(
                (h) => h.date === d && !h.optional && !h.state,
              );
              const off = dow === 0 || dow === 6 || Boolean(holiday);
              return (
                <th
                  key={d}
                  title={holiday?.name}
                  className={cn(
                    'w-[36px] rounded-md text-center text-[11px] leading-tight font-bold',
                    off ? 'text-primary' : 'text-muted-foreground',
                    d === register.today && 'bg-primary/10',
                  )}
                >
                  {WEEKDAY[dow]}
                  <br />
                  <span className="text-foreground">{Number(d.slice(8))}</span>
                </th>
              );
            })}
            <th className="pl-2 text-right text-xs font-bold text-muted-foreground uppercase">
              Days
            </th>
            <th className="pl-2 text-right text-xs font-bold text-muted-foreground uppercase">%</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.employee.id}>
              <td className="sticky left-0 z-10 bg-surface pr-2">
                <div className="flex items-center gap-2.5">
                  <Avatar
                    initials={initials(r.employee.firstName, r.employee.lastName)}
                    className="size-[30px] text-[11px]"
                  />
                  <span className="min-w-0">
                    <span className="block font-semibold whitespace-nowrap">
                      {fullName(r.employee)}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {r.employee.department?.name ?? r.employee.employeeCode}
                    </span>
                  </span>
                </div>
              </td>
              {r.cells.map((c, i) => {
                const day = register.days[i]!;
                if (c.code === 'W' || c.code === 'H')
                  return (
                    <td
                      key={day}
                      aria-label={c.code === 'H' ? `Holiday: ${c.title ?? ''}` : 'Weekly off'}
                      title={c.code === 'H' ? c.title : 'Weekly off'}
                      className={cn(
                        'h-[30px] w-[36px] rounded-lg text-center text-[11px] font-bold',
                        c.code === 'H'
                          ? 'bg-primary/10 text-primary'
                          : 'bg-surface-2 text-muted-foreground',
                      )}
                    >
                      {c.code === 'H' ? 'H' : '·'}
                    </td>
                  );
                const tone = toneOf(c.code);
                const future = day > register.today;
                const label = c.code
                  ? `${options.find((o) => o.code === c.code)?.label ?? c.code}${c.late ? ', late' : ''}${c.halfDay ? ', half day' : ''}`
                  : future
                    ? 'Upcoming'
                    : 'Not recorded';
                const content = (
                  <span
                    className={cn(
                      'relative grid h-[30px] w-[36px] place-items-center rounded-lg text-[11px] font-bold',
                      tone
                        ? TONE_TINT[tone]
                        : future
                          ? ''
                          : 'bg-surface-2/50 text-muted-foreground',
                    )}
                  >
                    {c.code || (future ? '' : '–')}
                    {c.late && (
                      <span
                        aria-hidden="true"
                        className="absolute top-1 right-1 size-1.5 rounded-full bg-warning"
                      />
                    )}
                  </span>
                );
                if (!register.canMark || future)
                  return (
                    <td key={day} className="p-0" title={label} aria-label={`${day}: ${label}`}>
                      {content}
                    </td>
                  );
                return (
                  <td key={day} className="p-0">
                    <Menu.Root>
                      <Menu.Trigger
                        aria-label={`${r.employee.firstName}, ${day}: ${label}. Change`}
                        className="cursor-pointer rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {content}
                      </Menu.Trigger>
                      <Menu.Portal>
                        <Menu.Content
                          sideOffset={6}
                          className="z-50 grid w-48 gap-0.5 rounded-xl bg-surface p-1.5 shadow-raised"
                        >
                          {options.map((o) => (
                            <Menu.Item
                              key={o.code}
                              onSelect={() => onMark(r.employee.id, day, o.code)}
                              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-semibold outline-none data-[highlighted]:bg-surface-2"
                            >
                              <span
                                className={cn(
                                  'w-10 rounded-md py-0.5 text-center text-[11px]',
                                  TONE_TINT[o.tone],
                                )}
                              >
                                {o.code}
                              </span>
                              {o.label}
                            </Menu.Item>
                          ))}
                        </Menu.Content>
                      </Menu.Portal>
                    </Menu.Root>
                  </td>
                );
              })}
              <td className="pl-2 text-right font-mono whitespace-nowrap">
                {r.present} / {r.workingDays}
                {r.lates > 0 && (
                  <span
                    className="ml-1.5 text-[11px] text-warning"
                    title={
                      r.latePenaltyDays
                        ? `${r.latePenaltyDays} unpaid for late marks`
                        : 'Late check-ins'
                    }
                  >
                    {r.lates}L
                  </span>
                )}
              </td>
              <td className="pl-2 text-right">
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 font-mono text-xs font-bold',
                    r.percent === null
                      ? 'text-muted-foreground'
                      : r.low
                        ? TONE_TINT.danger
                        : TONE_TINT.success,
                  )}
                >
                  {r.percent === null ? '–' : `${Math.round(r.percent)}%`}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Teams that HR and managers set up: name, lead, people and an optional cutoff of their own. */
function TeamsDialog({
  teams,
  onChanged,
  onToast,
}: {
  teams: TeamItem[];
  onChanged: () => void;
  onToast: (m: string) => void;
}) {
  const people = usePeople();
  const [editing, setEditing] = useState<TeamItem | 'new' | null>(null);
  if (editing)
    return (
      <TeamForm
        team={editing === 'new' ? null : editing}
        people={people}
        onDone={(m) => {
          setEditing(null);
          onToast(m);
          onChanged();
        }}
        onCancel={() => setEditing(null)}
      />
    );
  return (
    <DialogContent title="Teams" side="right" aria-describedby={undefined}>
      <div className="grid gap-4">
        <p className="text-[13px] text-muted-foreground">
          Group people to follow their attendance together, across departments if you like. HR and
          managers can make teams; managers add people from their own reporting line.
        </p>
        <Button className="justify-self-start" size="sm" onClick={() => setEditing('new')}>
          <Plus /> New team
        </Button>
        {teams.length ? (
          <ul className="grid gap-2">
            {teams.map((t) => (
              <li key={t.id} className="flex items-center gap-3 rounded-[14px] bg-surface-2/50 p-3">
                <div className="min-w-0 grow">
                  <div className="font-bold">{t.name}</div>
                  <div className="text-[13px] text-muted-foreground">
                    {t.memberIds.length} {t.memberIds.length === 1 ? 'person' : 'people'}
                    {t.lead ? ` · led by ${fullName(t.lead)}` : ''}
                    {t.lowAttendancePercent != null
                      ? ` · low below ${t.lowAttendancePercent}%`
                      : ''}
                  </div>
                </div>
                {t.canEdit && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${t.name}`}
                      onClick={() => setEditing(t)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${t.name}`}
                      onClick={async () => {
                        if (
                          !window.confirm(`Remove the team ${t.name}? The people stay as they are.`)
                        )
                          return;
                        try {
                          await api(`/teams/${t.id}`, { method: 'DELETE' });
                          onToast(`Removed ${t.name}`);
                          onChanged();
                        } catch (err) {
                          onToast(errorText(err, 'Could not remove the team'));
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty className="py-6">No teams yet.</Empty>
        )}
      </div>
    </DialogContent>
  );
}

function TeamForm({
  team,
  people,
  onDone,
  onCancel,
}: {
  team: TeamItem | null;
  people: ReturnType<typeof usePeople>;
  onDone: (m: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(team?.name ?? '');
  const [leadId, setLeadId] = useState(team?.leadId ?? '');
  const [cutoff, setCutoff] = useState(team?.lowAttendancePercent?.toString() ?? '');
  const [picked, setPicked] = useState(new Set(team?.memberIds ?? []));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent
      title={team ? `Edit ${team.name}` : 'New team'}
      side="right"
      aria-describedby={undefined}
    >
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          const body = JSON.stringify({
            name,
            leadId: leadId || null,
            memberIds: [...picked],
            lowAttendancePercent: cutoff ? Number(cutoff) : null,
          });
          try {
            if (team) await api(`/teams/${team.id}`, { method: 'PATCH', body });
            else await api('/teams', { method: 'POST', body });
            onDone(`Saved ${name}`);
          } catch (err) {
            setError(errorText(err, 'Could not save the team'));
            setBusy(false);
          }
        }}
      >
        <Field id="tm-name" label="Name">
          <Input
            id="tm-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Night crew"
            required
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="tm-lead" label="Lead">
            <Select id="tm-lead" value={leadId} onChange={(e) => setLeadId(e.target.value)}>
              <option value="">No lead</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field id="tm-cut" label="Low attendance below (%)">
            <Input
              id="tm-cut"
              type="number"
              min={1}
              max={100}
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
              placeholder="Company setting"
            />
          </Field>
        </div>
        <PeoplePicker people={people} picked={picked} onChange={setPicked} />
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <Button variant="primary" type="submit" disabled={busy}>
            Save team
          </Button>
          <Button type="button" onClick={onCancel}>
            Back
          </Button>
        </div>
      </form>
    </DialogContent>
  );
}

/** Where "low attendance" starts: for the company (HR) or for the team on screen. */
function CutoffDialog({
  team,
  current,
  canCompany,
  onDone,
}: {
  team: TeamItem | null;
  current: number;
  canCompany: boolean;
  onDone: (m: string) => void;
}) {
  const forTeam = Boolean(team?.canEdit);
  const [value, setValue] = useState(String(current));
  const [error, setError] = useState('');
  return (
    <DialogContent title="Low attendance cutoff" aria-describedby={undefined}>
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const n = Number(value);
          try {
            if (forTeam && team)
              await api(`/teams/${team.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ lowAttendancePercent: n }),
              });
            else
              await api('/policies/attendance', {
                method: 'PUT',
                body: JSON.stringify({ lowAttendancePercent: n }),
              });
            onDone(`Low attendance now starts below ${n}%`);
          } catch (err) {
            setError(errorText(err, 'Could not save'));
          }
        }}
      >
        <p className="text-[13px] text-muted-foreground">
          {forTeam
            ? `For ${team!.name} only. Other teams keep the company setting.`
            : canCompany
              ? 'For the whole company. A team can set its own from Teams.'
              : 'Pick a team you lead to set its own cutoff. The company setting is HR’s.'}
        </p>
        <Field id="co-val" label="Flag people below (%)">
          <Input
            id="co-val"
            type="number"
            min={1}
            max={100}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            disabled={!forTeam && !canCompany}
          />
        </Field>
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <Button variant="primary" type="submit" disabled={!forTeam && !canCompany}>
            Save
          </Button>
          <DialogClose asChild>
            <Button type="button">Cancel</Button>
          </DialogClose>
        </div>
      </form>
    </DialogContent>
  );
}
