'use client';

import { BellRing, CalendarPlus, Download, Pencil, Siren, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, type BadgeTone } from '../ui/badge';
import { ToggleRow } from '../ui/bits';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Chip } from '../ui/chip';
import { Dialog, DialogClose, DialogContent } from '../ui/dialog';
import { Field, FormError, Input, Select } from '../ui/input';
import { Empty } from '../ui/page';
import { Skeleton } from '../ui/progress';
import { api, type HolidayItem, type HolidayKind, type Named } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { errorText } from './shared';

const KIND: Record<HolidayKind, { label: string; tone: BadgeTone }> = {
  NATIONAL: { label: 'National', tone: 'accent' },
  STATE: { label: 'State', tone: 'info' },
  COMPANY: { label: 'Company', tone: 'neutral' },
  EMERGENCY: { label: 'Emergency', tone: 'warning' },
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const today = () => new Date().toISOString().slice(0, 10);
const dayBefore = (iso: string) =>
  new Date(new Date(`${iso}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10);

interface StatesInfo {
  used: string[];
  available: string[];
  years: number[];
}

/** Holidays: a year calendar of national, state and company holidays, with reminders. */
export function HolidaysTab({
  manage,
  onToast,
}: {
  manage: boolean;
  onToast: (m: string) => void;
}) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [rows, setRows] = useState<HolidayItem[] | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [states, setStates] = useState<StatesInfo>({ used: [], available: [], years: [] });
  const [dialog, setDialog] = useState<
    'preload' | { edit: HolidayItem | null; kind?: HolidayKind } | null
  >(null);

  const load = useCallback(() => {
    api<HolidayItem[]>(`/attendance/holidays?year=${year}`)
      .then(setRows)
      .catch(() => setRows([]));
  }, [year]);
  useEffect(load, [load]);
  useEffect(() => {
    api<StatesInfo>('/attendance/holidays/states')
      .then(setStates)
      .catch(() => undefined);
  }, []);
  const done = (m: string) => {
    setDialog(null);
    onToast(m);
    load();
  };

  const shown = useMemo(
    () => (rows ?? []).filter((h) => month === null || Number(h.date.slice(5, 7)) - 1 === month),
    [rows, month],
  );
  const upcoming = (rows ?? []).find((h) => h.date >= today() && !h.optional);

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        {[year - 1, year, year + 1].map((y) => (
          <Chip key={y} active={y === year} onClick={() => setYear(y)}>
            {y}
          </Chip>
        ))}
        {upcoming && (
          <span className="text-[13px] text-muted-foreground sm:ml-3">
            Next: <b className="text-foreground">{upcoming.name}</b> on {formatDate(upcoming.date)}
          </span>
        )}
        {manage && (
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <Button size="sm" variant="ghost" onClick={() => setDialog('preload')}>
              <Download /> Load Indian holidays
            </Button>
            <Button size="sm" onClick={() => setDialog({ edit: null, kind: 'EMERGENCY' })}>
              <Siren /> Emergency holiday
            </Button>
            <Button size="sm" variant="primary" onClick={() => setDialog({ edit: null })}>
              <CalendarPlus /> Add holiday
            </Button>
          </div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{year} calendar</CardTitle>
              <CardDescription>Pick a month to list just its holidays</CardDescription>
            </div>
            {month !== null && (
              <Button size="sm" variant="ghost" onClick={() => setMonth(null)}>
                Show all months
              </Button>
            )}
          </CardHeader>
          {!rows ? (
            <Skeleton className="h-72" />
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {MONTHS.map((m, i) => (
                <MiniMonth
                  key={m}
                  year={year}
                  month={i}
                  holidays={rows}
                  active={month === i}
                  onPick={() => setMonth(month === i ? null : i)}
                />
              ))}
            </div>
          )}
        </Card>

        <div className="grid content-start gap-5">
          <Card className="content-start">
            <CardHeader>
              <div>
                <CardTitle>
                  {month === null ? `All holidays in ${year}` : `${MONTHS[month]} ${year}`}
                </CardTitle>
                <CardDescription>
                  {rows
                    ? `${shown.filter((h) => !h.optional).length} days off, ${shown.filter((h) => h.optional).length} optional`
                    : 'Loading…'}
                </CardDescription>
              </div>
            </CardHeader>
            {!rows ? (
              <Skeleton className="h-40" />
            ) : shown.length ? (
              <ul className="grid max-h-[560px] gap-2 overflow-y-auto">
                {shown.map((h) => (
                  <li
                    key={h.id}
                    className={cn(
                      'flex items-start gap-3 rounded-[14px] bg-surface-2/50 p-3',
                      h.date < today() && 'opacity-60',
                    )}
                  >
                    <div className="w-12 shrink-0 text-center">
                      <div className="text-lg leading-none font-extrabold">
                        {Number(h.date.slice(8))}
                      </div>
                      <div className="text-[11px] font-bold text-muted-foreground uppercase">
                        {MONTHS[Number(h.date.slice(5, 7)) - 1]}
                      </div>
                    </div>
                    <div className="min-w-0 grow">
                      <div className="font-semibold">{h.name}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <Badge tone={KIND[h.kind].tone}>{KIND[h.kind].label}</Badge>
                        {h.optional && <Badge tone="info">Optional</Badge>}
                        {new Date(`${h.date}T00:00:00`).toLocaleDateString('en-IN', {
                          weekday: 'long',
                        })}
                        {h.state ? ` · ${h.state}` : h.location ? ` · ${h.location.name} only` : ''}
                      </div>
                      {!h.optional && h.date >= today() && (
                        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <BellRing className="size-3" />
                          {h.remindedAt
                            ? 'Reminder sent'
                            : `Reminder goes out ${formatDate(dayBefore(h.date))}`}
                        </div>
                      )}
                    </div>
                    {manage && (
                      <div className="flex shrink-0">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Edit ${h.name}`}
                          onClick={() => setDialog({ edit: h })}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Remove ${h.name}`}
                          onClick={async () => {
                            if (!window.confirm(`Remove ${h.name} on ${formatDate(h.date)}?`))
                              return;
                            try {
                              await api(`/attendance/holidays/${h.id}`, { method: 'DELETE' });
                              done(`Removed ${h.name}`);
                            } catch (err) {
                              onToast(errorText(err, 'Could not remove'));
                            }
                          }}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <Empty className="py-8">
                No holidays {month === null ? `for ${year}` : `in ${MONTHS[month]}`} yet.
                {manage && month === null && ' Load the Indian list to start.'}
              </Empty>
            )}
          </Card>
          {manage && <RemindersCard />}
        </div>
      </div>

      <Dialog open={dialog !== null} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === 'preload' && <PreloadDialog year={year} states={states} onDone={done} />}
        {dialog && dialog !== 'preload' && (
          <HolidayDialog
            year={year}
            holiday={dialog.edit}
            kind={dialog.kind}
            states={states}
            onDone={done}
          />
        )}
      </Dialog>
    </div>
  );
}

function MiniMonth({
  year,
  month,
  holidays,
  active,
  onPick,
}: {
  year: number;
  month: number;
  holidays: HolidayItem[];
  active: boolean;
  onPick: () => void;
}) {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7; // weeks start on Monday
  const t = today();
  return (
    <button
      type="button"
      onClick={onPick}
      className={cn(
        'cursor-pointer rounded-2xl p-3 text-left transition-all',
        active ? 'bg-primary/8 shadow-raised-sm' : 'bg-surface-2/40 hover:bg-surface-2/70',
      )}
    >
      <div className="mb-2 text-[13px] font-bold">{MONTHS[month]}</div>
      <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <span key={i} className="font-bold text-muted-foreground">
            {d}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`l${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
          const hs = holidays.filter((h) => h.date === iso);
          const off = hs.some((h) => !h.optional);
          const emergency = hs.some((h) => h.kind === 'EMERGENCY');
          const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
          return (
            <span
              key={iso}
              title={
                hs.map((h) => `${h.name}${h.state ? ` (${h.state})` : ''}`).join(', ') || undefined
              }
              className={cn(
                'grid h-6 place-items-center rounded-md tabular',
                emergency
                  ? 'bg-warning/20 font-bold text-warning'
                  : off
                    ? 'bg-primary font-bold text-primary-foreground'
                    : hs.length
                      ? 'bg-info/15 font-bold text-info'
                      : dow === 0 || dow === 6
                        ? 'text-muted-foreground/70'
                        : '',
                iso === t && 'outline-2 outline-primary',
              )}
            >
              {i + 1}
            </span>
          );
        })}
      </div>
    </button>
  );
}

function PreloadDialog({
  year,
  states,
  onDone,
}: {
  year: number;
  states: StatesInfo;
  onDone: (m: string) => void;
}) {
  const [picked, setPicked] = useState(
    new Set(
      states.available.filter((s) => states.used.some((u) => u.toLowerCase() === s.toLowerCase())),
    ),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const known = states.years.includes(year);
  return (
    <DialogContent
      title={`Load Indian holidays for ${year}`}
      side="right"
      aria-describedby={undefined}
    >
      <div className="grid gap-4 text-[13.5px]">
        <p className="text-muted-foreground">
          {known
            ? `Adds the national list: Republic Day, Independence Day, Gandhi Jayanti and the festival holidays from the central government’s ${year} list. `
            : `Adds Republic Day, Independence Day and Gandhi Jayanti. Festival dates for ${year} aren’t published yet, so add them when they are. `}
          Anything already on the calendar is skipped, and you can edit or remove any day
          afterwards.
        </p>
        <div className="grid gap-2">
          <span className="font-semibold">State holidays</span>
          <span className="text-[13px] text-muted-foreground">
            For people whose work location is in that state. Your locations are in{' '}
            {states.used.length ? states.used.join(', ') : 'no state yet (set it on each location)'}
            .
          </span>
          <div className="flex flex-wrap gap-2">
            {states.available.map((s) => (
              <Chip
                key={s}
                active={picked.has(s)}
                className="h-8"
                onClick={() => {
                  const n = new Set(picked);
                  if (n.has(s)) n.delete(s);
                  else n.add(s);
                  setPicked(n);
                }}
              >
                {s}
              </Chip>
            ))}
          </div>
        </div>
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <Button
            variant="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api<{ added: number }>('/attendance/holidays/preload', {
                  method: 'POST',
                  body: JSON.stringify({ year, states: [...picked] }),
                });
                onDone(
                  r.added
                    ? `Added ${r.added} holidays for ${year}`
                    : 'Those holidays are already there',
                );
              } catch (err) {
                setError(errorText(err, 'Could not load the holidays'));
                setBusy(false);
              }
            }}
          >
            <Download /> Load holidays
          </Button>
          <DialogClose asChild>
            <Button type="button">Cancel</Button>
          </DialogClose>
        </div>
      </div>
    </DialogContent>
  );
}

function HolidayDialog({
  year,
  holiday,
  kind,
  states,
  onDone,
}: {
  year: number;
  holiday: HolidayItem | null;
  kind?: HolidayKind;
  states: StatesInfo;
  onDone: (m: string) => void;
}) {
  const emergencyNew = !holiday && kind === 'EMERGENCY';
  const [f, setF] = useState({
    date: holiday?.date ?? (emergencyNew ? today() : `${year}-01-01`),
    name: holiday?.name ?? (emergencyNew ? 'Office closed' : ''),
    kind: holiday?.kind ?? kind ?? 'COMPANY',
    state: holiday?.state ?? '',
    locationId: holiday?.locationId ?? '',
    optional: holiday?.optional ?? false,
    note: holiday?.note ?? '',
  });
  const [locations, setLocations] = useState<Named[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api<Named[]>('/org/locations')
      .then(setLocations)
      .catch(() => undefined);
  }, []);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const allStates = [...new Set([...states.used, ...states.available])].sort();

  return (
    <DialogContent
      title={
        holiday
          ? `Edit ${holiday.name}`
          : emergencyNew
            ? 'Declare an emergency holiday'
            : 'Add holiday'
      }
      aria-describedby={undefined}
    >
      <form
        className="grid gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          const body = JSON.stringify({
            date: f.date,
            name: f.name,
            kind: f.kind,
            state: f.kind === 'STATE' ? f.state || null : null,
            locationId: f.kind === 'STATE' ? null : f.locationId || null,
            optional: f.kind === 'EMERGENCY' ? false : f.optional,
            note: f.note || null,
          });
          try {
            if (holiday) {
              await api(`/attendance/holidays/${holiday.id}`, { method: 'PATCH', body });
              onDone(`Saved ${f.name}`);
            } else {
              const r = await api<{ announced: number }>('/attendance/holidays', {
                method: 'POST',
                body,
              });
              onDone(
                r.announced
                  ? `Added ${f.name}. ${r.announced} people were told.`
                  : `Added ${f.name}`,
              );
            }
          } catch (err) {
            setError(errorText(err, 'Could not save the holiday'));
            setBusy(false);
          }
        }}
      >
        {emergencyNew && (
          <p className="rounded-2xl bg-warning/10 p-3.5 text-[13.5px] text-warning">
            Everyone it applies to is told straight away, in the app and by email.
          </p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="hd-date" label="Date">
            <Input
              id="hd-date"
              type="date"
              value={f.date}
              onChange={(e) => set('date', e.target.value)}
              required
            />
          </Field>
          <Field id="hd-name" label="Name">
            <Input
              id="hd-name"
              value={f.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="Diwali"
              required
            />
          </Field>
          <Field id="hd-kind" label="Type">
            <Select
              id="hd-kind"
              value={f.kind}
              onChange={(e) => set('kind', e.target.value as HolidayKind)}
            >
              {(Object.keys(KIND) as HolidayKind[]).map((k) => (
                <option key={k} value={k}>
                  {KIND[k].label}
                </option>
              ))}
            </Select>
          </Field>
          {f.kind === 'STATE' ? (
            <Field id="hd-state" label="State">
              <Select
                id="hd-state"
                value={f.state}
                onChange={(e) => set('state', e.target.value)}
                required
              >
                <option value="">Pick a state</option>
                {allStates.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field id="hd-loc" label="Where">
              <Select
                id="hd-loc"
                value={f.locationId}
                onChange={(e) => set('locationId', e.target.value)}
              >
                <option value="">Every location</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} only
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <Field id="hd-note" label="Note for people (optional)">
          <Input
            id="hd-note"
            value={f.note}
            onChange={(e) => set('note', e.target.value)}
            placeholder={
              emergencyNew ? 'Heavy rain warning: please stay home' : 'Shown in the reminder'
            }
          />
        </Field>
        {f.kind !== 'EMERGENCY' && (
          <ToggleRow
            title="Optional holiday"
            caption="Listed for people to take as leave, not a day off for everyone"
            checked={f.optional}
            onCheckedChange={(v) => set('optional', v)}
          />
        )}
        <FormError>{error}</FormError>
        <div className="flex gap-3">
          <Button variant="primary" type="submit" disabled={busy}>
            {holiday ? 'Save' : emergencyNew ? 'Declare and notify' : 'Add holiday'}
          </Button>
          <DialogClose asChild>
            <Button type="button">Cancel</Button>
          </DialogClose>
        </div>
      </form>
    </DialogContent>
  );
}

/** How people hear about holidays: a day ahead, in the app and by email. */
function RemindersCard() {
  const [p, setP] = useState<{ inApp: boolean; email: boolean } | null>(null);
  useEffect(() => {
    api<{ holidayReminders?: { inApp: boolean; email: boolean } }>('/policies/attendance')
      .then((r) => setP(r.holidayReminders ?? { inApp: true, email: true }))
      .catch(() => setP({ inApp: true, email: true }));
  }, []);
  async function save(next: { inApp: boolean; email: boolean }) {
    setP(next);
    await api('/policies/attendance', {
      method: 'PUT',
      body: JSON.stringify({ holidayReminders: next }),
    }).catch(() => undefined);
  }
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Holiday reminders</CardTitle>
          <CardDescription>
            Sent 24 hours before each holiday to the people who get it off
          </CardDescription>
        </div>
      </CardHeader>
      {!p ? (
        <Skeleton className="h-16" />
      ) : (
        <div className="grid gap-3">
          <ToggleRow
            title="In the app"
            caption="Under the bell in the top bar"
            checked={p.inApp}
            onCheckedChange={(v) => save({ ...p, inApp: v })}
          />
          <ToggleRow
            title="By email"
            caption="To each person’s login email"
            checked={p.email}
            onCheckedChange={(v) => save({ ...p, email: v })}
          />
        </div>
      )}
    </Card>
  );
}
