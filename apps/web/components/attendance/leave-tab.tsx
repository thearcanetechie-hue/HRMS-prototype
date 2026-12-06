'use client';

import { CalendarPlus, Pencil, Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApplyLeaveDialog, LeaveRequestItem, LeaveTypeDialog } from '../leave';
import { LeaveAdminCard } from '../month-close';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Chip } from '../ui/chip';
import { Dialog } from '../ui/dialog';
import { Select } from '../ui/input';
import { Empty } from '../ui/page';
import { ProgressBar, Skeleton } from '../ui/progress';
import { Switch } from '../ui/switch';
import { TONE_FILL } from '../ui/tone';
import { api, type LeaveBalance, type LeaveRequest, type LeaveType } from '@/lib/api';
import { cn } from '@/lib/utils';
import { errorText, usePeople } from './shared';

type Status = 'PENDING' | 'APPROVED' | 'REJECTED';

/** Leave: applications to decide, the leave types on offer, and everyone's balances. */
export function LeaveTab({ onToast }: { onToast: (m: string) => void }) {
  const people = usePeople();
  const [status, setStatus] = useState<Status>('PENDING');
  const [requests, setRequests] = useState<LeaveRequest[] | null>(null);
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [dialog, setDialog] = useState<'apply' | { type: LeaveType | null } | null>(null);

  const loadRequests = useCallback(() => {
    setRequests(null);
    api<LeaveRequest[]>(
      `/leave/requests?status=${status}${status === 'PENDING' ? '&toDecide=true' : ''}`,
    )
      .then((r) => setRequests(r.slice(0, 50)))
      .catch(() => setRequests([]));
  }, [status]);
  const loadTypes = useCallback(() => {
    api<LeaveType[]>('/leave/types')
      .then(setTypes)
      .catch(() => undefined);
  }, []);
  useEffect(loadRequests, [loadRequests]);
  useEffect(loadTypes, [loadTypes]);

  async function toggleType(t: LeaveType, active: boolean) {
    try {
      const updated = await api<LeaveType>(`/leave/types/${t.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      });
      setTypes((ts) => ts.map((x) => (x.id === t.id ? updated : x)));
    } catch (err) {
      onToast(errorText(err, 'Could not update'));
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_440px]">
      <div className="grid content-start gap-5">
        <Card className="content-start">
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>Leave applications</CardTitle>
              <CardDescription>
                {requests
                  ? status === 'PENDING'
                    ? `${requests.length} waiting for a decision`
                    : `Latest ${requests.length} ${status.toLowerCase()}`
                  : 'Loading…'}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {(['PENDING', 'APPROVED', 'REJECTED'] as const).map((s) => (
                <Chip key={s} active={status === s} onClick={() => setStatus(s)} className="h-8">
                  {s === 'PENDING' ? 'Waiting' : s[0] + s.slice(1).toLowerCase()}
                </Chip>
              ))}
              <Button
                size="sm"
                variant="primary"
                onClick={() => setDialog('apply')}
                disabled={!types.length}
              >
                <CalendarPlus /> Add leave
              </Button>
            </div>
          </CardHeader>
          {!requests ? (
            <Skeleton className="h-32" />
          ) : requests.length ? (
            <ul className="grid gap-3">
              {requests.map((r) => (
                <LeaveRequestItem
                  key={r.id}
                  request={r}
                  showPerson
                  onToast={onToast}
                  onChanged={loadRequests}
                />
              ))}
            </ul>
          ) : (
            <Empty className="py-10">
              {status === 'PENDING' ? 'No leave applications waiting' : 'Nothing here yet'}
            </Empty>
          )}
        </Card>
        <BalancesCard people={people} />
      </div>

      <div className="grid content-start gap-5">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Leave types</CardTitle>
              <CardDescription>Add, rename, change rules or switch off</CardDescription>
            </div>
            <Button size="sm" onClick={() => setDialog({ type: null })}>
              <Plus /> Add type
            </Button>
          </CardHeader>
          <ul className="grid gap-3">
            {types.map((t) => (
              <li key={t.id} className="flex items-center gap-3">
                <span className={cn('size-2.5 shrink-0 rounded-full', TONE_FILL[t.tone])} />
                <div className="min-w-0 grow">
                  <div className="font-semibold">
                    {t.name}{' '}
                    <span className="font-mono text-xs text-muted-foreground">{t.code}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">{rule(t)}</div>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${t.name}`}
                  onClick={() => setDialog({ type: t })}
                >
                  <Pencil />
                </Button>
                <Switch
                  aria-label={`${t.name} active`}
                  checked={t.active}
                  onCheckedChange={(v) => toggleType(t, v)}
                />
              </li>
            ))}
          </ul>
        </Card>
        <LeaveAdminCard types={types} onToast={onToast} onChanged={loadRequests} />
      </div>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'apply' && (
          <ApplyLeaveDialog
            types={types}
            people={people}
            selfId={null}
            canApplyForOthers
            balances={[]}
            onDone={() => {
              setDialog(null);
              onToast('Leave added');
              loadRequests();
            }}
          />
        )}
        {typeof dialog === 'object' && dialog !== null && (
          <LeaveTypeDialog
            type={dialog.type}
            onSaved={(t) => {
              setDialog(null);
              onToast(`Saved ${t.name}`);
              loadTypes();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function BalancesCard({ people }: { people: ReturnType<typeof usePeople> }) {
  const [employeeId, setEmployeeId] = useState('');
  const [balances, setBalances] = useState<LeaveBalance[] | null>(null);
  const who = employeeId || people[0]?.id || '';
  useEffect(() => {
    if (!who) return;
    setBalances(null);
    api<LeaveBalance[]>(`/leave/balances?employeeId=${who}`)
      .then(setBalances)
      .catch(() => setBalances([]));
  }, [who]);
  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div>
          <CardTitle>Leave balances</CardTitle>
          <CardDescription>
            What each person has left for {new Date().getFullYear()}
          </CardDescription>
        </div>
        <Select
          aria-label="Person"
          className="h-9 w-auto min-w-48"
          value={who}
          onChange={(e) => setEmployeeId(e.target.value)}
        >
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
      </CardHeader>
      {!balances ? (
        <Skeleton className="h-24" />
      ) : (
        <ul className="grid gap-3.5 sm:grid-cols-2">
          {balances
            .filter((b) => b.entitled !== null)
            .map((b) => (
              <li key={b.leaveType.id} className="grid gap-1.5">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">{b.leaveType.name}</span>
                  <span className="text-[13px] text-muted-foreground">
                    {b.left} of {b.entitled} left
                  </span>
                </div>
                <ProgressBar
                  value={b.entitled ? ((b.left ?? 0) / b.entitled) * 100 : 0}
                  tone={b.leaveType.tone}
                  label={b.leaveType.name}
                />
              </li>
            ))}
        </ul>
      )}
    </Card>
  );
}

function rule(t: LeaveType) {
  return [
    t.daysPerYear === null
      ? 'No limit'
      : `${t.daysPerYear} days a year${t.accrual === 'MONTHLY' ? ', built up monthly' : ''}`,
    t.carryForward ? `carry forward ${t.carryForward}` : '',
    t.documentAfterDays ? `note after ${t.documentAfterDays} days` : '',
    t.approver === 'HR' ? 'HR approves' : '',
    t.countsAsPresent ? 'counts as present' : '',
    t.paid ? '' : 'unpaid',
  ]
    .filter(Boolean)
    .join(' · ');
}
