'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiError, type Employee, type Paged } from '@/lib/api';
import { Button } from '../ui/button';

export const thisMonth = () => new Date().toISOString().slice(0, 7);

export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

export const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

export const errorText = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

export const fullName = (e: { firstName: string; lastName: string }) =>
  `${e.firstName} ${e.lastName}`.trim();

export interface Person {
  id: string;
  name: string;
  code: string;
  dept: string | null;
}

/** Everyone currently employed, for pickers. */
export function usePeople() {
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    api<Paged<Employee>>('/employees?pageSize=100')
      .then((r) =>
        setPeople(
          r.items
            .filter((e) => e.status !== 'EXITED')
            .map((e) => ({
              id: e.id,
              name: fullName(e),
              code: e.employeeCode,
              dept: e.department?.name ?? null,
            })),
        ),
      )
      .catch(() => undefined);
  }, []);
  return people;
}

/** ‹ November 2026 › with the next month disabled once it's in the future. */
export function MonthPicker({
  month,
  onChange,
  max = thisMonth(),
}: {
  month: string;
  onChange: (m: string) => void;
  max?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1 rounded-xl bg-surface-2 p-1 shadow-inset-sm">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeft />
      </Button>
      <span className="min-w-32 text-center text-[13px] font-bold">{monthLabel(month)}</span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Next month"
        disabled={month >= max}
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRight />
      </Button>
    </div>
  );
}

/** A checklist of people with a filter box, for teams, shifts and rosters. */
export function PeoplePicker({
  people,
  picked,
  onChange,
}: {
  people: Person[];
  picked: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) =>
    `${p.name} ${p.code} ${p.dept ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter people"
          aria-label="Filter people"
          className="h-9 min-w-0 grow rounded-xl bg-surface-2 px-3 text-[13px] shadow-inset-sm outline-none"
        />
        <span className="text-xs whitespace-nowrap text-muted-foreground">
          {picked.size} picked
        </span>
      </div>
      <ul className="grid max-h-[40vh] gap-0.5 overflow-y-auto">
        {shown.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-2/60">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-primary)]"
                checked={picked.has(p.id)}
                onChange={(e) => {
                  const n = new Set(picked);
                  if (e.target.checked) n.add(p.id);
                  else n.delete(p.id);
                  onChange(n);
                }}
              />
              <span className="grow text-[13.5px] font-semibold">{p.name}</span>
              <span className="text-xs text-muted-foreground">{p.dept ?? p.code}</span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
