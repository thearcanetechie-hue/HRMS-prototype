'use client';

import { FileUp, Loader2, RefreshCw, Upload } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DevicesCard } from '../attendance-setup';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { FormError, Select } from '../ui/input';
import { Empty } from '../ui/page';
import { Skeleton } from '../ui/progress';
import { Table, TBody, TD, TH, THead, TR } from '../ui/table';
import { api, type DeviceItem, type RecentPunch } from '@/lib/api';
import { errorText, fullName } from './shared';

const SAMPLE = `Employee,Date,Time,Direction
EMP-0001,2026-12-01,09:12,IN
EMP-0001,2026-12-01,18:40,OUT
1007,01/12/2026,22:05,IN`;

interface ImportResult {
  received: number;
  stored: number;
  unmatched: number;
  skipped: number;
  errors: { line: number; message: string }[];
}

/** Devices: biometric devices of any brand, CSV uploads, and the punches coming in. */
export function DevicesTab({ onToast }: { onToast: (m: string) => void }) {
  const [version, setVersion] = useState(0);
  const [recent, setRecent] = useState<RecentPunch[] | null>(null);
  const loadRecent = useCallback(() => {
    api<RecentPunch[]>('/attendance/punches/recent')
      .then(setRecent)
      .catch(() => setRecent([]));
  }, []);
  useEffect(loadRecent, [loadRecent]);
  const changed = () => {
    setVersion((v) => v + 1);
    loadRecent();
  };

  return (
    <div className="grid gap-5">
      <div className="grid gap-5 xl:grid-cols-2">
        <DevicesCard key={version} onToast={onToast} onChanged={changed} />
        <CsvCard onToast={onToast} onChanged={changed} />
      </div>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Punches coming in</CardTitle>
            <CardDescription>The latest punches from every device and upload</CardDescription>
          </div>
          <Button size="sm" variant="ghost" onClick={loadRecent}>
            <RefreshCw /> Refresh
          </Button>
        </CardHeader>
        {!recent ? (
          <Skeleton className="h-40" />
        ) : recent.length ? (
          <div className="max-h-[420px] overflow-y-auto">
            <Table bare>
              <THead>
                <tr>
                  <TH>Time</TH>
                  <TH>Person</TH>
                  <TH>Direction</TH>
                  <TH>Source</TH>
                  <TH>Received</TH>
                </tr>
              </THead>
              <TBody>
                {recent.map((p) => (
                  <TR key={p.id}>
                    <TD className="font-mono text-[13px] whitespace-nowrap">
                      {new Date(p.at).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}
                    </TD>
                    <TD>
                      {p.employee ? (
                        <span className="font-semibold">{fullName(p.employee)}</span>
                      ) : (
                        <Badge tone="warning">Unknown #{p.deviceUserId}</Badge>
                      )}
                    </TD>
                    <TD className="text-muted-foreground">
                      {p.direction === 'UNKNOWN' ? '–' : p.direction === 'IN' ? 'In' : 'Out'}
                    </TD>
                    <TD className="text-muted-foreground">{p.device}</TD>
                    <TD className="text-[13px] text-muted-foreground">
                      {new Date(p.receivedAt).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        ) : (
          <Empty className="py-8">No punches yet. Connect a device or upload a CSV.</Empty>
        )}
      </Card>
    </div>
  );
}

function CsvCard({ onToast, onChanged }: { onToast: (m: string) => void; onChanged: () => void }) {
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [csv, setCsv] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    api<DeviceItem[]>('/attendance/devices')
      .then((d) => setDevices(d.filter((x) => !x.serialNumber.startsWith('CSV-'))))
      .catch(() => undefined);
  }, []);

  async function upload() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const r = await api<ImportResult>('/attendance/punches/import', {
        method: 'POST',
        body: JSON.stringify({ csv, deviceId: deviceId || null }),
      });
      setResult(r);
      onToast(`Read ${r.received} punches, ${r.stored} new`);
      onChanged();
    } catch (err) {
      setError(errorText(err, 'Could not read the file'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="content-start">
      <CardHeader>
        <div>
          <CardTitle>Upload punches (CSV)</CardTitle>
          <CardDescription>
            For devices that export a file, or attendance from another system
          </CardDescription>
        </div>
      </CardHeader>
      <div className="grid gap-3">
        <input
          ref={input}
          type="file"
          accept=".csv,.txt,text/csv"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setFileName(f.name);
            setCsv(await f.text());
            setResult(null);
            e.target.value = '';
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl bg-surface-2/60 px-4 py-6 text-center shadow-inset-sm hover:bg-surface-2"
        >
          <FileUp className="size-6 text-primary" />
          <span className="font-semibold">{fileName || 'Choose a CSV file'}</span>
          <span className="text-xs text-muted-foreground">
            {csv
              ? `${csv.split(/\r?\n/).filter((l) => l.trim()).length} lines ready`
              : 'or paste the rows below'}
          </span>
        </button>
        <textarea
          aria-label="CSV rows"
          value={csv}
          onChange={(e) => {
            setCsv(e.target.value);
            setResult(null);
          }}
          placeholder={SAMPLE}
          rows={5}
          className="w-full rounded-xl bg-surface-2 p-3 font-mono text-xs shadow-inset-sm outline-none"
        />
        <p className="text-xs text-muted-foreground">
          Columns: the person (device user number or employee code), the date and time (2026-12-01
          09:12 or 01/12/2026 09:12, India time), and in or out if you have it. Night-shift punches
          after midnight count towards the night they started.
        </p>
        {devices.length > 0 && (
          <Select
            aria-label="Device"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
          >
            <option value="">File under “CSV upload”</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>
                From {d.name}
              </option>
            ))}
          </Select>
        )}
        <FormError>{error}</FormError>
        {result && (
          <div className="rounded-2xl bg-surface-2/60 p-3.5 text-[13px]">
            <div className="font-semibold">
              {result.stored} new punches saved
              {result.received > result.stored
                ? `, ${result.received - result.stored} were already there`
                : ''}
              .
            </div>
            {result.unmatched > 0 && (
              <div className="text-warning">
                {result.unmatched} from people we couldn’t match. Link them under “Who is this?”.
              </div>
            )}
            {result.errors.length > 0 && (
              <ul className="mt-1 text-danger">
                {result.errors.map((e) => (
                  <li key={e.line}>
                    Line {e.line}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <Button
          variant="primary"
          className="justify-self-start"
          disabled={!csv.trim() || busy}
          onClick={upload}
        >
          {busy ? <Loader2 className="animate-spin" /> : <Upload />} Upload punches
        </Button>
      </div>
    </Card>
  );
}
