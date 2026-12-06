'use client';

import { Moon, Pencil, Plus, Repeat, Sun, Timer, Trash2, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { SHIFT_KINDS, ShiftsCard } from '../attendance-setup';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Dialog, DialogClose, DialogContent } from '../ui/dialog';
import { Field, FormError, Input, Select } from '../ui/input';
import { SearchField } from '../ui/bits';
import { Empty, IconTile } from '../ui/page';
import { Skeleton } from '../ui/progress';
import { Table, TBody, TD, TH, THead, TR } from '../ui/table';
import { api, type AllocationRow, type RotationItem, type ShiftItem } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { errorText, fullName } from './shared';

const nextMonday = () => {
  const d = new Date();
  d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
};

/** Shifts: pick a shift type, define or change shifts and rosters, and allocate people. */
export function ShiftsTab({ onToast }: { onToast: (m: string) => void }) {
  const [shifts, setShifts] = useState<ShiftItem[]>([]);
  const [rotations, setRotations] = useState<RotationItem[] | null>(null);
  const [rows, setRows] = useState<AllocationRow[] | null>(null);
  const [addKind, setAddKind] = useState<ShiftItem['kind'] | null>(null);
  const [rosterDialog, setRosterDialog] = useState<RotationItem | 'new' | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(() => {
    api<ShiftItem[]>('/attendance/shifts')
      .then(setShifts)
      .catch(() => undefined);
    api<RotationItem[]>('/attendance/rotations')
      .then(setRotations)
      .catch(() => setRotations([]));
    api<AllocationRow[]>('/attendance/shifts/allocation')
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  useEffect(load, [load]);
  const changed = () => {
    load();
    setVersion((v) => v + 1);
  };
  const clearAdd = useCallback(() => setAddKind(null), []);

  const options: {
    kind: ShiftItem['kind'] | 'ROTATING';
    icon: React.ReactNode;
    title: string;
    caption: string;
    count: number;
  }[] = [
    {
      kind: 'FIXED',
      icon: <Sun />,
      title: 'Fixed shift',
      caption: SHIFT_KINDS.FIXED.caption,
      count: shifts.filter((s) => s.kind === 'FIXED').length,
    },
    {
      kind: 'NIGHT',
      icon: <Moon />,
      title: 'Night shift',
      caption: 'Crosses midnight; counted as one day',
      count: shifts.filter((s) => s.kind === 'NIGHT').length,
    },
    {
      kind: 'FLEXIBLE',
      icon: <Timer />,
      title: 'Flexible hours',
      caption: SHIFT_KINDS.FLEXIBLE.caption,
      count: shifts.filter((s) => s.kind === 'FLEXIBLE').length,
    },
    {
      kind: 'ROTATING',
      icon: <Repeat />,
      title: 'Rotating roster',
      caption: 'People move between shifts week by week',
      count: rotations?.length ?? 0,
    },
  ];

  return (
    <div className="grid gap-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {options.map((o) => (
          <Card key={o.kind} className="flex items-start gap-3 p-4 sm:p-4">
            <IconTile>{o.icon}</IconTile>
            <div className="min-w-0 grow">
              <div className="font-bold">{o.title}</div>
              <div className="text-[13px] text-muted-foreground">{o.caption}</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  {o.count} set up
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    o.kind === 'ROTATING' ? setRosterDialog('new') : setAddKind(o.kind)
                  }
                >
                  <Plus /> Add
                </Button>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <ShiftsCard
          key={version}
          manage
          onToast={onToast}
          onChanged={changed}
          addKind={addKind}
          onAddHandled={clearAdd}
        />
        <Card className="content-start">
          <CardHeader>
            <div>
              <CardTitle>Rotating rosters</CardTitle>
              <CardDescription>
                Shifts people take in turn, changing every few weeks
              </CardDescription>
            </div>
            <Button size="sm" onClick={() => setRosterDialog('new')} disabled={shifts.length < 2}>
              <Plus /> Add roster
            </Button>
          </CardHeader>
          {!rotations ? (
            <Skeleton className="h-24" />
          ) : rotations.length ? (
            <ul className="grid gap-3">
              {rotations.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 rounded-[14px] bg-surface-2/50 p-3.5"
                >
                  <div className="min-w-0 grow basis-56">
                    <div className="font-bold">{r.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[12px]">
                      {r.shiftIds.map((id, i) => {
                        const s = shifts.find((x) => x.id === id);
                        return (
                          <span key={`${id}-${i}`} className="flex items-center gap-1">
                            {i > 0 && <span className="text-muted-foreground">→</span>}
                            <span
                              className={
                                id === r.currentShiftId
                                  ? 'rounded-md bg-primary/10 px-1.5 py-0.5 font-bold text-primary'
                                  : 'rounded-md bg-surface px-1.5 py-0.5 font-semibold text-muted-foreground'
                              }
                            >
                              {s?.name ?? 'Removed shift'}
                            </span>
                          </span>
                        );
                      })}
                    </div>
                    <div className="mt-1 text-[12.5px] text-muted-foreground">
                      Changes every {r.weeksPerShift === 1 ? 'week' : `${r.weeksPerShift} weeks`}{' '}
                      from {formatDate(r.startsOn)}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
                    <Users className="size-3.5" /> {r.people}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${r.name}`}
                    onClick={() => setRosterDialog(r)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${r.name}`}
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Remove ${r.name}? People on it go back to their own shift.`,
                        )
                      )
                        return;
                      await api(`/attendance/rotations/${r.id}`, { method: 'DELETE' });
                      onToast(`Removed ${r.name}`);
                      changed();
                    }}
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty className="py-6">
              {shifts.length < 2
                ? 'Add at least two shifts, then make a roster that rotates between them.'
                : 'No rosters yet.'}
            </Empty>
          )}
        </Card>
      </div>

      <Allocation
        rows={rows}
        shifts={shifts}
        rotations={rotations ?? []}
        onToast={onToast}
        onChanged={changed}
      />

      <Dialog open={rosterDialog !== null} onOpenChange={(o) => !o && setRosterDialog(null)}>
        {rosterDialog && (
          <RosterDialog
            roster={rosterDialog === 'new' ? null : rosterDialog}
            shifts={shifts}
            onDone={(m) => {
              setRosterDialog(null);
              onToast(m);
              changed();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

function RosterDialog({
  roster,
  shifts,
  onDone,
}: {
  roster: RotationItem | null;
  shifts: ShiftItem[];
  onDone: (m: string) => void;
}) {
  const [name, setName] = useState(roster?.name ?? '');
  const [sequence, setSequence] = useState<string[]>(
    roster?.shiftIds ?? shifts.slice(0, 2).map((s) => s.id),
  );
  const [weeks, setWeeks] = useState(String(roster?.weeksPerShift ?? 1));
  const [startsOn, setStartsOn] = useState(roster?.startsOn ?? nextMonday());
  const [error, setError] = useState('');
  return (
    <DialogContent
      title={roster ? `Edit ${roster.name}` : 'New rotating roster'}
      side="right"
      aria-describedby={undefined}
    >
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const body = JSON.stringify({
            name,
            shiftIds: sequence,
            weeksPerShift: Number(weeks),
            startsOn,
          });
          try {
            if (roster) await api(`/attendance/rotations/${roster.id}`, { method: 'PATCH', body });
            else await api('/attendance/rotations', { method: 'POST', body });
            onDone(`Saved ${name}`);
          } catch (err) {
            setError(errorText(err, 'Could not save the roster'));
          }
        }}
      >
        <Field id="ro-name" label="Name">
          <Input
            id="ro-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Day / night rotation"
            required
          />
        </Field>
        <div className="grid gap-2">
          <span className="text-[13px] font-semibold text-muted-foreground">Shifts in order</span>
          {sequence.map((id, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="w-6 text-center font-mono text-xs text-muted-foreground">
                {i + 1}
              </span>
              <Select
                aria-label={`Shift ${i + 1}`}
                value={id}
                onChange={(e) =>
                  setSequence(sequence.map((x, j) => (j === i ? e.target.value : x)))
                }
              >
                {shifts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.startTime}–{s.endTime})
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove step ${i + 1}`}
                disabled={sequence.length <= 2}
                onClick={() => setSequence(sequence.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="justify-self-start"
            disabled={sequence.length >= 8}
            onClick={() => setSequence([...sequence, shifts[0]!.id])}
          >
            <Plus /> Add a step
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="ro-weeks" label="Weeks on each shift">
            <Input
              id="ro-weeks"
              type="number"
              min={1}
              max={8}
              value={weeks}
              onChange={(e) => setWeeks(e.target.value)}
            />
          </Field>
          <Field id="ro-start" label="First shift starts (a Monday)">
            <Input
              id="ro-start"
              type="date"
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
              required
            />
          </Field>
        </div>
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <Button variant="primary" type="submit">
            Save roster
          </Button>
          <DialogClose asChild>
            <Button type="button">Cancel</Button>
          </DialogClose>
        </div>
      </form>
    </DialogContent>
  );
}

/** Who works which shift or roster, changed one person at a time or many at once. */
function Allocation({
  rows,
  shifts,
  rotations,
  onToast,
  onChanged,
}: {
  rows: AllocationRow[] | null;
  shifts: ShiftItem[];
  rotations: RotationItem[];
  onToast: (m: string) => void;
  onChanged: () => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState('');
  const defaultShift = shifts.find((s) => s.isDefault);
  const shown = useMemo(
    () =>
      (rows ?? []).filter((r) =>
        `${fullName(r)} ${r.employeeCode} ${r.department?.name ?? ''}`
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
      ),
    [rows, q],
  );

  async function apply(value: string, ids: string[]) {
    if (!value || !ids.length) return;
    try {
      const [kind, id] = value.split(':') as ['shift' | 'roster' | 'none', string];
      if (kind === 'shift') {
        // A fixed shift takes people off any roster first.
        await api('/attendance/rotations/assign', {
          method: 'POST',
          body: JSON.stringify({ rotationId: null, employeeIds: ids }),
        });
        await api(`/attendance/shifts/${id}/assign`, {
          method: 'POST',
          body: JSON.stringify({ employeeIds: ids }),
        });
      } else {
        await api('/attendance/rotations/assign', {
          method: 'POST',
          body: JSON.stringify({ rotationId: kind === 'roster' ? id : null, employeeIds: ids }),
        });
      }
      onToast(`Updated ${ids.length} ${ids.length === 1 ? 'person' : 'people'}`);
      setPicked(new Set());
      setBulk('');
      onChanged();
    } catch (err) {
      onToast(errorText(err, 'Could not allocate'));
    }
  }

  const valueOf = (r: AllocationRow) =>
    r.rotationId ? `roster:${r.rotationId}` : `shift:${r.shiftId ?? defaultShift?.id ?? ''}`;
  const choices = (
    <>
      <optgroup label="Shifts">
        {shifts.map((s) => (
          <option key={s.id} value={`shift:${s.id}`}>
            {s.name} ({s.startTime}–{s.endTime})
          </option>
        ))}
      </optgroup>
      {rotations.length > 0 && (
        <optgroup label="Rotating rosters">
          {rotations.map((r) => (
            <option key={r.id} value={`roster:${r.id}`}>
              {r.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );

  return (
    <Card>
      <CardHeader className="flex-wrap">
        <div>
          <CardTitle>Allocate shifts</CardTitle>
          <CardDescription>
            Everyone without a shift of their own follows the default shift
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {picked.size > 0 && (
            <>
              <Select
                aria-label="Shift for the people picked"
                className="h-9 w-auto min-w-52"
                value={bulk}
                onChange={(e) => setBulk(e.target.value)}
              >
                <option value="">Move {picked.size} to…</option>
                {choices}
              </Select>
              <Button
                size="sm"
                variant="primary"
                disabled={!bulk}
                onClick={() => apply(bulk, [...picked])}
              >
                Apply
              </Button>
            </>
          )}
          <SearchField
            className="h-9 w-56"
            placeholder="Find a person"
            aria-label="Find a person"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </CardHeader>
      {!rows ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="max-h-[520px] overflow-y-auto">
          <Table bare>
            <THead>
              <tr>
                <TH className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Pick everyone shown"
                    className="size-4 accent-[var(--color-primary)]"
                    checked={shown.length > 0 && shown.every((r) => picked.has(r.id))}
                    onChange={(e) =>
                      setPicked(e.target.checked ? new Set(shown.map((r) => r.id)) : new Set())
                    }
                  />
                </TH>
                <TH>Person</TH>
                <TH>Department</TH>
                <TH>Shift or roster</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <input
                      type="checkbox"
                      aria-label={`Pick ${fullName(r)}`}
                      className="size-4 accent-[var(--color-primary)]"
                      checked={picked.has(r.id)}
                      onChange={(e) => {
                        const n = new Set(picked);
                        if (e.target.checked) n.add(r.id);
                        else n.delete(r.id);
                        setPicked(n);
                      }}
                    />
                  </TD>
                  <TD>
                    <div className="font-semibold">{fullName(r)}</div>
                    <div className="text-xs text-muted-foreground">{r.employeeCode}</div>
                  </TD>
                  <TD className="text-muted-foreground">{r.department?.name ?? '–'}</TD>
                  <TD>
                    <div className="flex items-center gap-2">
                      <Select
                        aria-label={`Shift for ${fullName(r)}`}
                        className="h-9 w-auto min-w-56"
                        value={valueOf(r)}
                        onChange={(e) => apply(e.target.value, [r.id])}
                      >
                        {choices}
                      </Select>
                      {!r.shiftId && !r.rotationId && <Badge tone="neutral">Default</Badge>}
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Card>
  );
}
