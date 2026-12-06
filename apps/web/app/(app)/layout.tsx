'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import {
  BarChart3,
  BookUser,
  ClipboardCheck,
  Clock,
  FileText,
  Folder,
  GraduationCap,
  Heart,
  Inbox,
  Laptop,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu as MenuIcon,
  Network,
  Pin,
  PinOff,
  Plug,
  MailWarning,
  ShieldCheck,
  SlidersHorizontal,
  Receipt,
  UserRound,
  Target,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Logo } from '@/components/logo';
import { NotificationsMenu } from '@/components/notifications';
import { ThemeToggle } from '@/components/theme';
import { Avatar } from '@/components/ui/avatar';
import { SearchField } from '@/components/ui/bits';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { RequireSession, useSession } from '@/lib/session';
import { cn } from '@/lib/utils';

type Can = (p: string) => boolean;
type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: 'inbox';
  show: (can: Can, hasEmployee: boolean) => boolean;
};

const always = () => true;
const isHr: NavItem['show'] = (can) => can('employee.read');

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Workspace',
    items: [
      { href: '/dashboard', label: 'Home', icon: LayoutDashboard, show: always },
      { href: '/attendance', label: 'Attendance & leave', icon: Clock, show: always },
      { href: '/employees', label: 'Employees', icon: Users, show: isHr },
      { href: '/lifecycle', label: 'On/offboarding', icon: ListChecks, show: always },
      { href: '/assets', label: 'Assets', icon: Laptop, show: isHr },
      {
        href: '/employees',
        label: 'Directory',
        icon: BookUser,
        show: (can) => !can('employee.read') && can('directory.read'),
      },
      {
        href: '/team',
        label: 'My team',
        icon: Network,
        show: (can) => can('team.read') && !can('employee.read'),
      },
      { href: '/profile', label: 'My profile', icon: FileText, show: (_, e) => e },
    ],
  },
  {
    group: 'Money',
    items: [
      {
        href: '/payroll',
        label: 'Payroll & compliance',
        icon: Wallet,
        show: (can) => can('payroll.manage'),
      },
      {
        href: '/payroll',
        label: 'My payslips',
        icon: Wallet,
        show: (can, e) => !can('payroll.manage') && e,
      },
      { href: '/claims', label: 'Overtime & claims', icon: Receipt, show: always },
    ],
  },
  {
    group: 'Growth',
    items: [
      { href: '/performance', label: 'Performance', icon: Target, show: always },
      { href: '/learning', label: 'Learning', icon: GraduationCap, show: always },
      { href: '/assessments', label: 'Assessments', icon: ClipboardCheck, show: always },
      { href: '/documents', label: 'Documents', icon: Folder, show: always },
    ],
  },
  {
    group: 'People & comms',
    items: [
      { href: '/engagement', label: 'Engagement', icon: Heart, show: always },
      { href: '/inbox', label: 'Inbox', icon: Inbox, badge: 'inbox', show: always },
    ],
  },
  {
    group: 'Insights',
    items: [
      {
        href: '/analytics',
        label: 'Analytics',
        icon: BarChart3,
        show: (can) => can('analytics.read'),
      },
      {
        href: '/integrations',
        label: 'Integrations',
        icon: Plug,
        show: (can) => can('integrations.manage'),
      },
      {
        href: '/policies',
        label: 'Policies',
        icon: SlidersHorizontal,
        show: (can) => can('attendance.manage') || can('payroll.manage') || can('tenant.manage'),
      },
    ],
  },
];

const toInitials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/** The avatar at the end of the top bar: who you are, light/dark, security and sign out. */
function AccountMenu() {
  const { me, can, signOut } = useSession();
  const role = can('employee.read') ? 'HR · Admin' : can('team.read') ? 'Manager' : 'Employee';
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Account and settings"
        className="flex shrink-0 cursor-pointer items-center gap-2.5 rounded-xl p-1 outline-none focus-visible:outline-2 focus-visible:outline-ring sm:pr-3"
      >
        <Avatar initials={toInitials(me.user.fullName)} size="sm" />
        <span className="hidden min-w-0 text-left md:block">
          <span className="block max-w-40 truncate text-[13px] leading-tight font-bold">
            {me.user.fullName}
          </span>
          <span className="block text-xs leading-tight text-muted-foreground">{role}</span>
        </span>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={10}
          className="z-50 grid w-64 gap-1 rounded-2xl bg-surface p-2 shadow-raised"
        >
          <div className="px-2 py-1.5">
            <div className="truncate font-bold">{me.user.fullName}</div>
            <div className="truncate text-xs text-muted-foreground">
              {me.user.email} · {role}
            </div>
          </div>
          {me.employee && (
            <Menu.Item
              asChild
              className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-2 font-semibold outline-none data-[highlighted]:bg-surface-2 [&_svg]:size-4"
            >
              <Link href="/profile" className="text-foreground no-underline">
                <UserRound /> My profile
              </Link>
            </Menu.Item>
          )}
          <Menu.Item
            asChild
            className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-2 font-semibold outline-none data-[highlighted]:bg-surface-2 [&_svg]:size-4"
          >
            <Link href="/account/security" className="text-foreground no-underline">
              <ShieldCheck /> Sign-in and security
            </Link>
          </Menu.Item>
          <Menu.Item
            onSelect={signOut}
            className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-2 font-semibold text-danger outline-none data-[highlighted]:bg-surface-2 [&_svg]:size-4"
          >
            <LogOut /> Sign out
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** Search from the top bar: people for HR and managers. */
function TopSearch() {
  const { can } = useSession();
  const router = useRouter();
  const [q, setQ] = useState('');
  const people = can('employee.read') || can('directory.read');
  return (
    <form
      role="search"
      className="min-w-0 grow sm:max-w-[460px]"
      onSubmit={(e) => {
        e.preventDefault();
        if (!q.trim()) return;
        router.push(people ? `/employees?q=${encodeURIComponent(q.trim())}` : '/documents');
      }}
    >
      <SearchField
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={people ? 'Search people by name, code or email' : 'Search'}
        aria-label="Search"
        hint="Enter"
      />
    </form>
  );
}

const PIN_KEY = 'hrms.menu-pinned';

/** Whether the menu is pinned beside the page, remembered on this browser. */
function usePinned() {
  const [value, setValue] = useState(false);
  useEffect(() => setValue(localStorage.getItem(PIN_KEY) === '1'), []);
  const set = useRef((v: boolean) => {
    setValue(v);
    localStorage.setItem(PIN_KEY, v ? '1' : '0');
  }).current;
  return { value, set };
}

/** Wide enough to keep the menu beside the page. */
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return wide;
}

function Shell({ children }: { children: ReactNode }) {
  const { me, can } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const pinned = usePinned();
  const wide = useWide();
  // A pinned menu sits beside the page on wide screens; on phones it stays a drawer.
  const docked = pinned.value && wide;
  const shown = open || docked;
  const asideRef = useRef<HTMLElement>(null);
  const [counts, setCounts] = useState({ unread: 0, approvals: 0 });

  // Unread messages and approvals waiting on the caller, refreshed on each page change.
  useEffect(() => {
    api<{ unread: number; approvals: number }>('/inbox/counts')
      .then(setCounts)
      .catch(() => undefined);
  }, [pathname]);
  const inboxCount = counts.unread + counts.approvals;
  const router = useRouter();
  // The menu drawer closes when you move to another page or press Escape.
  // The short wait lets a double-click on a menu link still pin the menu.
  useEffect(() => {
    const t = setTimeout(() => setOpen(false), 350);
    return () => clearTimeout(t);
  }, [pathname]);
  // Double-click the menu to pin it beside the page; double-click anywhere else to fold it away.
  const setPinned = pinned.set;
  useEffect(() => {
    const onDouble = (e: MouseEvent) => {
      const inside = asideRef.current?.contains(e.target as Node);
      if (inside || pinned.value) window.getSelection()?.removeAllRanges();
      if (inside) {
        setPinned(true);
        setOpen(false);
      } else if (pinned.value) {
        setPinned(false);
        setOpen(false);
      }
    };
    document.addEventListener('dblclick', onDouble);
    return () => document.removeEventListener('dblclick', onDouble);
  }, [pinned.value, setPinned]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const security = me.security;
  // A company that requires two-step sign-in sends people to turn it on before anything else.
  const mustSetUpMfa = Boolean(security?.mfaRequired && !security.mfaEnabled);
  useEffect(() => {
    if (mustSetUpMfa && pathname !== '/account/security') router.replace('/account/security');
  }, [mustSetUpMfa, pathname, router]);

  return (
    <div className="min-h-screen">
      {/* Top bar: logo, search, then notifications, light/dark and the account menu. */}
      <header className="sticky top-0 z-20 bg-background/85 px-3 py-3 backdrop-blur-md sm:px-6">
        <div className="flex items-center gap-2.5 rounded-2xl bg-surface px-2.5 py-2 shadow-raised-sm sm:gap-3 sm:px-3">
          <Button
            variant="ghost"
            size="icon"
            aria-label={shown ? 'Close menu' : 'Open menu'}
            aria-expanded={shown}
            aria-controls="main-menu"
            onClick={() => {
              if (docked) pinned.set(false);
              else setOpen((o) => !o);
            }}
          >
            <MenuIcon />
          </Button>
          <Link
            href="/dashboard"
            className="flex shrink-0 items-center gap-2.5 text-foreground no-underline"
          >
            <Logo />
            <span className="hidden min-w-0 sm:block">
              <span className="block leading-tight font-extrabold">HRMS</span>
              <span className="block max-w-36 truncate text-xs font-semibold text-muted-foreground">
                {me.tenant.name}
              </span>
            </span>
          </Link>
          <TopSearch />
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <NotificationsMenu inboxCount={inboxCount} />
            <ThemeToggle className="hidden sm:flex" />
            <AccountMenu />
          </div>
        </div>
      </header>
      <div className={cn(docked && 'grid grid-cols-[264px_minmax(0,1fr)]')}>
        {/* The menu opens from the button at the top left, as a drawer or pinned beside the page. */}
        <div
          aria-hidden
          className={cn(
            'fixed inset-0 z-30 bg-black/25 transition-opacity',
            open && !docked ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          onClick={() => setOpen(false)}
        />
        <aside
          id="main-menu"
          ref={asideRef}
          aria-label="Menu"
          inert={!shown}
          title={docked ? undefined : 'Double-click to pin the menu'}
          className={cn(
            'flex flex-col gap-5 overflow-y-auto bg-background px-[18px] select-none',
            docked
              ? 'sticky top-[84px] z-10 h-[calc(100vh-84px)] pt-2 pb-6'
              : 'fixed inset-y-0 left-0 z-40 w-[280px] py-6 transition-transform duration-200',
            !docked && (open ? 'translate-x-0 shadow-raised' : '-translate-x-full'),
          )}
        >
          <div className="flex items-center gap-3 px-1">
            {!docked && <Logo />}
            <div className="min-w-0 grow">
              {docked ? (
                <div
                  className="px-2 text-xs font-semibold text-muted-foreground"
                  title="Double-click outside the menu to fold it away"
                >
                  Menu pinned
                </div>
              ) : (
                <>
                  <div className="font-extrabold">HRMS</div>
                  <div className="truncate text-xs font-semibold text-muted-foreground">
                    {me.tenant.name}
                  </div>
                </>
              )}
            </div>
            {wide && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={docked ? 'Unpin menu' : 'Pin menu'}
                title={docked ? 'Unpin menu' : 'Pin menu'}
                onClick={() => {
                  pinned.set(!docked);
                  setOpen(false);
                }}
              >
                {docked ? <PinOff /> : <Pin />}
              </Button>
            )}
            {!docked && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
              >
                <X />
              </Button>
            )}
          </div>
          <nav aria-label="Main" className="grid gap-4">
            {NAV.map(({ group, items }) => {
              const visible = items.filter((n) => n.show(can, Boolean(me.employee)));
              if (!visible.length) return null;
              return (
                <div key={group} className="grid gap-1">
                  <div className="px-3 pb-1 text-xs font-bold tracking-[0.1em] text-muted-foreground uppercase">
                    {group}
                  </div>
                  {visible.map((n) => {
                    const active = pathname === n.href || pathname.startsWith(n.href + '/');
                    return (
                      <Link
                        key={n.label}
                        href={n.href}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'flex items-center gap-3 rounded-xl px-3 py-2.5 font-semibold no-underline transition-all',
                          active
                            ? 'bg-surface text-primary shadow-raised-sm'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        <n.icon className="size-[18px]" />
                        <span className="grow">{n.label}</span>
                        {n.badge === 'inbox' && inboxCount > 0 && (
                          <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground tabular">
                            {inboxCount}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
          <div className="mt-auto flex items-center justify-between gap-3 rounded-2xl bg-surface p-3 shadow-raised-sm sm:hidden">
            <span className="text-[13px] font-semibold text-muted-foreground">Theme</span>
            <ThemeToggle />
          </div>
        </aside>
        <main className="min-w-0 px-4 pt-3 pb-14 sm:px-6">
          <div
            className={cn(
              'mx-auto grid gap-6',
              // The attendance dashboard uses the full width for its register.
              pathname.startsWith('/attendance') ? 'max-w-[1440px]' : 'max-w-[1120px]',
            )}
          >
            {security && !security.emailVerified && pathname !== '/account/security' && (
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-warning/10 px-4 py-3 text-[13.5px] text-warning">
                <MailWarning className="size-4" />
                <span className="grow">
                  Confirm your email ({me.user.email}) so you can reset your password if you forget
                  it.
                </span>
                <Link href="/account/security" className="font-bold">
                  Resend the link
                </Link>
              </div>
            )}
            <div>{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <RequireSession>
      <Shell>{children}</Shell>
    </RequireSession>
  );
}
