'use client';

import {
  CalendarDays,
  CalendarRange,
  ClipboardList,
  Clock3,
  Fingerprint,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { ClosureTab } from '@/components/attendance/closure-tab';
import { DevicesTab } from '@/components/attendance/devices-tab';
import { EmployeeAttendance } from '@/components/attendance/employee-view';
import { HolidaysTab } from '@/components/attendance/holidays-tab';
import { LeaveTab } from '@/components/attendance/leave-tab';
import { RegisterTab } from '@/components/attendance/register-tab';
import { thisMonth } from '@/components/attendance/shared';
import { ShiftsTab } from '@/components/attendance/shifts-tab';
import { Toast, useToast } from '@/components/ui/bits';
import { PageHeader } from '@/components/ui/page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useSession } from '@/lib/session';

const TABS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'register', label: 'Register log', icon: ClipboardList },
  { id: 'leave', label: 'Leave', icon: CalendarRange },
  { id: 'shifts', label: 'Shifts', icon: Clock3 },
  { id: 'holidays', label: 'Holidays', icon: CalendarDays },
  { id: 'devices', label: 'Devices', icon: Fingerprint },
  { id: 'closure', label: 'Month closure', icon: Lock },
];
// Older links (from the inbox) used these names.
const ALIASES: Record<string, string> = {
  fixes: 'register',
  requests: 'leave',
  types: 'leave',
  close: 'closure',
};

export default function AttendancePage() {
  const { can } = useSession();
  // The HR dashboard. Employees and managers keep their own view until theirs is built.
  if (!can('attendance.manage')) return <EmployeeAttendance />;
  return <AttendanceDashboard />;
}

function AttendanceDashboard() {
  const [tab, setTab] = useState('register');
  const [month, setMonth] = useState(thisMonth);
  const [toast, showToast] = useToast();

  // The tab lives in the address (?tab=holidays) so links and the back button work.
  useEffect(() => {
    const read = () => {
      const t = new URLSearchParams(window.location.search).get('tab') ?? 'register';
      const id = ALIASES[t] ?? t;
      setTab(TABS.some((x) => x.id === id) ? id : 'register');
    };
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const go = (id: string) => {
    setTab(id);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', id);
    window.history.pushState(null, '', url);
  };

  return (
    <>
      <PageHeader
        eyebrow="Time"
        title="Attendance & leave"
        description="The register, leave, shifts, holidays, devices and the monthly close for payroll."
      />
      <Tabs value={tab} onValueChange={go}>
        <TabsList className="mb-5 flex w-full justify-between sm:w-auto sm:justify-start">
          {TABS.map((t) => (
            <TabsTrigger
              key={t.id}
              value={t.id}
              className="inline-flex h-9 items-center gap-2 px-4"
            >
              <t.icon className="size-4" />
              {t.label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="register">
          <RegisterTab month={month} onMonth={setMonth} onToast={showToast} />
        </TabsContent>
        <TabsContent value="leave">
          <LeaveTab onToast={showToast} />
        </TabsContent>
        <TabsContent value="shifts">
          <ShiftsTab onToast={showToast} />
        </TabsContent>
        <TabsContent value="holidays">
          <HolidaysTab manage onToast={showToast} />
        </TabsContent>
        <TabsContent value="devices">
          <DevicesTab onToast={showToast} />
        </TabsContent>
        <TabsContent value="closure">
          <ClosureTab onToast={showToast} />
        </TabsContent>
      </Tabs>
      <Toast message={toast} />
    </>
  );
}
