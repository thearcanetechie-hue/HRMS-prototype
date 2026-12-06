'use client';

import {
  CircleAlert,
  CircleCheck,
  Loader2,
  Lock,
  LockOpen,
  Send,
  TriangleAlert,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Field, Select } from '../ui/input';
import { Banner, Empty, IconTile } from '../ui/page';
import { Skeleton } from '../ui/progress';
import { Table, TBody, TD, TH, THead, TR } from '../ui/table';
import { api, type CloseStatus } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { errorText, fullName, monthLabel, MonthPicker, shiftMonth, thisMonth } from './shared';

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Month closure: what still needs fixing, each person's month to review, then confirm. A
 * confirmed month is locked and handed to payroll.
 */
export function ClosureTab({ onToast }: { onToast: (m: string) => void }) {
  const [month, setMonth] = useState(shiftMonth(thisMonth(), -1));
  const [s, setS] = useState<CloseStatus | null>(null);
  const [as, setAs] = useState<'A' | 'P'>('A');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setS(null);
    api<CloseStatus>(`/attendance/close?month=${month}`)
      .then((r) => {
        setS(r);
        setAs(r.unmarkedAs);
        setError('');
      })
      .catch((err) => setError(errorText(err, 'Could not load the month')));
  }, [month]);
  useEffect(load, [load]);

  async function act(path: string, message: string) {
    setBusy(true);
    try {
      await api(path, { method: 'POST', body: JSON.stringify({ month, unmarkedAs: as }) });
      onToast(message);
      load();
    } catch (err) {
      onToast(errorText(err, 'Could not do that'));
    } finally {
      setBusy(false);
    }
  }

  const errors = s?.issues.filter((i) => i.severity === 'error') ?? [];
  const warnings = s?.issues.filter((i) => i.severity === 'warning') ?? [];
  const lop = s?.review.reduce(
    (n, r) =>
      n +
      r.absent +
      r.halfDays * 0.5 +
      r.unpaidLeave +
      r.latePenaltyDays +
      (as === 'A' ? r.unmarked : 0),
    0,
  );
  const step = !s ? 0 : s.status === 'CLOSED' ? 3 : errors.length ? 1 : 2;

  return (
    <div className="grid gap-5">
      {error && <Banner>{error}</Banner>}
      <div className="flex flex-wrap items-center gap-3">
        <MonthPicker month={month} onChange={setMonth} />
        {s &&
          (s.status === 'CLOSED' ? (
            <Badge tone="success">Closed {s.closedAt ? formatDate(s.closedAt) : ''}</Badge>
          ) : (
            <Badge tone="warning">Open</Badge>
          ))}
        {s?.payroll && (
          <Link href="/payroll" className="text-[13px] font-semibold">
            Payroll for {monthLabel(month)}: {s.payroll.status.toLowerCase()}
          </Link>
        )}
      </div>

      <ol className="grid gap-3 sm:grid-cols-3">
        {[
          ['Fix errors', 'Approve or reject what’s waiting'],
          ['Review', 'Check each person’s days and loss of pay'],
          ['Confirm and send', 'Lock the month and hand it to payroll'],
        ].map(([title, caption], i) => (
          <li
            key={title}
            className={cn(
              'flex items-center gap-3 rounded-[20px] p-4 shadow-raised-sm',
              step > i + 1
                ? 'bg-success/8'
                : step === i + 1
                  ? 'bg-surface'
                  : 'bg-surface opacity-60',
            )}
          >
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full text-sm font-extrabold',
                step > i + 1
                  ? 'bg-success text-background'
                  : step === i + 1
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-2',
              )}
            >
              {step > i + 1 ? '✓' : i + 1}
            </span>
            <span>
              <span className="block font-bold">{title}</span>
              <span className="block text-[12.5px] text-muted-foreground">{caption}</span>
            </span>
          </li>
        ))}
      </ol>

      {!s ? (
        <Skeleton className="h-72" />
      ) : (
        <>
          <div className="grid gap-5 xl:grid-cols-[1fr_400px]">
            <Card className="content-start">
              <CardHeader>
                <div>
                  <CardTitle>Errors and warnings</CardTitle>
                  <CardDescription>
                    {errors.length
                      ? `${errors.length} must be cleared before the month can be confirmed`
                      : warnings.length
                        ? 'Nothing blocks closing. Check the warnings below.'
                        : 'Nothing to fix.'}
                  </CardDescription>
                </div>
              </CardHeader>
              {s.issues.length ? (
                <ul className="grid max-h-[360px] gap-2 overflow-y-auto">
                  {[...errors, ...warnings].map((i, n) => (
                    <li
                      key={n}
                      className="flex items-start gap-3 rounded-[14px] bg-surface-2/50 p-3 text-[13.5px]"
                    >
                      {i.severity === 'error' ? (
                        <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" />
                      ) : (
                        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                      )}
                      <span className="grow">{i.text}</span>
                      {(i.kind === 'PENDING_LEAVE' || i.kind === 'PENDING_FIX') && (
                        <Link
                          href={
                            i.kind === 'PENDING_LEAVE'
                              ? '/attendance?tab=leave'
                              : '/attendance?tab=register'
                          }
                          className="shrink-0 text-[13px] font-semibold"
                        >
                          Open
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="flex items-center gap-3 text-[13.5px] text-success">
                  <CircleCheck className="size-5" /> Every working day is accounted for.
                </div>
              )}
            </Card>

            <Card className="content-start">
              <CardHeader>
                <div>
                  <CardTitle>
                    {s.status === 'CLOSED' ? 'Sent to payroll' : 'Confirm the month'}
                  </CardTitle>
                  <CardDescription>
                    {s.status === 'CLOSED'
                      ? 'Locked: days in this month can’t change until it’s reopened.'
                      : 'Payroll uses these days for loss of pay'}
                  </CardDescription>
                </div>
                <IconTile tone={s.status === 'CLOSED' ? 'success' : 'primary'}>
                  {s.status === 'CLOSED' ? <Lock /> : <Send />}
                </IconTile>
              </CardHeader>
              <dl className="mb-4 grid grid-cols-2 gap-3 text-[13px]">
                {[
                  ['People', s.review.length],
                  ['Unmarked days', s.unmarkedDays],
                  ['Loss of pay (days)', num(lop ?? 0)],
                  ['Late penalties', num(s.review.reduce((n, r) => n + r.latePenaltyDays, 0))],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-surface-2/60 p-3">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-lg font-extrabold tabular">{v}</dd>
                  </div>
                ))}
              </dl>
              {s.status === 'CLOSED' ? (
                <div className="grid gap-3">
                  <p className="text-[13px] text-muted-foreground">
                    Payroll was told when it closed.{' '}
                    {s.payroll?.status === 'LOCKED' || s.payroll?.status === 'PAID'
                      ? 'Payroll for this month is locked, so it can’t be reopened.'
                      : 'Reopen it if something needs changing before payroll is locked.'}
                  </p>
                  <Button
                    size="sm"
                    className="justify-self-start"
                    disabled={
                      busy || s.payroll?.status === 'LOCKED' || s.payroll?.status === 'PAID'
                    }
                    onClick={() => {
                      if (
                        window.confirm(
                          `Reopen ${monthLabel(month)}? Changes will be allowed again.`,
                        )
                      )
                        void act('/attendance/close/reopen', `${monthLabel(month)} reopened`);
                    }}
                  >
                    <LockOpen /> Reopen month
                  </Button>
                </div>
              ) : (
                <div className="grid gap-3">
                  {s.unmarkedDays > 0 && (
                    <Field id="cl-as" label={`The ${s.unmarkedDays} unmarked working days become`}>
                      <Select
                        id="cl-as"
                        value={as}
                        onChange={(e) => setAs(e.target.value as 'A' | 'P')}
                      >
                        <option value="A">Absent (loss of pay)</option>
                        <option value="P">Present</option>
                      </Select>
                    </Field>
                  )}
                  <Button
                    variant="primary"
                    className="justify-self-start"
                    disabled={busy || !s.canClose || errors.length > 0}
                    onClick={() => {
                      if (
                        window.confirm(
                          `Confirm ${monthLabel(month)} and send it to payroll? The month locks until someone reopens it.`,
                        )
                      )
                        void act(
                          '/attendance/close',
                          `${monthLabel(month)} confirmed and sent to payroll`,
                        );
                    }}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <Send />} Confirm and send to
                    payroll
                  </Button>
                  {!s.canClose && (
                    <p className="text-xs text-muted-foreground">
                      A month can be confirmed once it has ended.
                    </p>
                  )}
                  {errors.length > 0 && (
                    <p className="text-xs text-danger">Clear the errors first.</p>
                  )}
                </div>
              )}
            </Card>
          </div>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>Attendance and leave report</CardTitle>
                <CardDescription>
                  Each person’s {monthLabel(month)}, as payroll will see it
                </CardDescription>
              </div>
            </CardHeader>
            {s.review.length ? (
              <div className="max-h-[560px] overflow-y-auto">
                <Table bare>
                  <THead>
                    <tr>
                      <TH>Person</TH>
                      <TH className="text-right">Working</TH>
                      <TH className="text-right">Present</TH>
                      <TH className="text-right">Absent</TH>
                      <TH className="text-right">Half days</TH>
                      <TH className="text-right">Paid leave</TH>
                      <TH className="text-right">Unpaid leave</TH>
                      <TH className="text-right">Unmarked</TH>
                      <TH className="text-right">Lates</TH>
                      <TH className="text-right">Loss of pay</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {s.review.map((r) => {
                      const rowLop =
                        r.absent +
                        r.halfDays * 0.5 +
                        r.unpaidLeave +
                        r.latePenaltyDays +
                        (as === 'A' ? r.unmarked : 0);
                      return (
                        <TR key={r.employee.id}>
                          <TD>
                            <div className="font-semibold">{fullName(r.employee)}</div>
                            <div className="text-xs text-muted-foreground">
                              {r.employee.department?.name ?? r.employee.employeeCode}
                            </div>
                          </TD>
                          <TD className="text-right tabular">{r.workingDays}</TD>
                          <TD className="text-right tabular">{num(r.present)}</TD>
                          <TD className="text-right tabular">{r.absent || '–'}</TD>
                          <TD className="text-right tabular">{r.halfDays || '–'}</TD>
                          <TD className="text-right tabular">{r.leave ? num(r.leave) : '–'}</TD>
                          <TD className="text-right tabular">
                            {r.unpaidLeave ? num(r.unpaidLeave) : '–'}
                          </TD>
                          <TD
                            className={cn(
                              'text-right tabular',
                              r.unmarked && 'font-bold text-warning',
                            )}
                          >
                            {r.unmarked || '–'}
                          </TD>
                          <TD className="text-right tabular">
                            {r.lates
                              ? `${r.lates}${r.latePenaltyDays ? ` (${num(r.latePenaltyDays)})` : ''}`
                              : '–'}
                          </TD>
                          <TD
                            className={cn(
                              'text-right font-bold tabular',
                              rowLop > 0 && 'text-danger',
                            )}
                          >
                            {rowLop ? num(rowLop) : '0'}
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </div>
            ) : (
              <Empty className="py-8">No one on the register for this month.</Empty>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
