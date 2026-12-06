'use client';

import * as Menu from '@radix-ui/react-dropdown-menu';
import { Bell, CalendarDays, CheckCheck, Inbox, Lock } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, type NotificationItem } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from './ui/button';
import { IconTile } from './ui/page';

const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

const iconFor = (kind: string) =>
  kind.startsWith('holiday') ? <CalendarDays /> : kind.includes('closed') ? <Lock /> : <Bell />;

/**
 * The bell in the top bar: holiday reminders, payroll hand-offs and other notices, plus a link
 * to the inbox when messages or approvals are waiting.
 */
export function NotificationsMenu({ inboxCount }: { inboxCount: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ unread: number; items: NotificationItem[] }>({
    unread: 0,
    items: [],
  });

  const load = useCallback(() => {
    api<{ unread: number; items: NotificationItem[] }>('/notifications')
      .then(setData)
      .catch(() => undefined);
  }, []);
  useEffect(load, [load, pathname]);
  // Pick up reminders that arrive while the page stays open.
  useEffect(() => {
    const t = setInterval(load, 120_000);
    return () => clearInterval(t);
  }, [load]);

  const total = data.unread + inboxCount;

  async function openItem(n: NotificationItem) {
    if (!n.readAt) await api(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => null);
    setOpen(false);
    load();
    if (n.link) router.push(n.link);
  }

  return (
    <Menu.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) load();
      }}
    >
      <Menu.Trigger
        aria-label={total ? `Notifications, ${total} new` : 'Notifications'}
        className="relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl bg-surface text-foreground shadow-raised-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Bell className="size-[18px]" />
        {total > 0 && (
          <span className="absolute -top-1 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground tabular">
            {total > 99 ? '99+' : total}
          </span>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={10}
          className="z-50 grid max-h-[70vh] w-[min(380px,calc(100vw-24px))] grid-rows-[auto_1fr_auto] overflow-hidden rounded-2xl bg-surface shadow-raised"
        >
          <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
            <div className="font-bold">Notifications</div>
            {data.unread > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={async (e) => {
                  e.preventDefault();
                  await api('/notifications/read', { method: 'POST' }).catch(() => null);
                  load();
                }}
              >
                <CheckCheck /> Mark all read
              </Button>
            )}
          </div>
          <ul className="grid content-start gap-1 overflow-y-auto px-2 pb-2">
            {data.items.length === 0 && (
              <li className="px-3 py-8 text-center text-[13px] text-muted-foreground">
                Nothing new. Holiday reminders and updates show up here.
              </li>
            )}
            {data.items.map((n) => (
              <li key={n.id}>
                <Menu.Item
                  onSelect={() => void openItem(n)}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2.5 text-left outline-none data-[highlighted]:bg-surface-2/70',
                    !n.readAt && 'bg-primary/6',
                  )}
                >
                  <IconTile size={36} tone={n.kind === 'holiday.emergency' ? 'warning' : 'primary'}>
                    {iconFor(n.kind)}
                  </IconTile>
                  <span className="min-w-0 grow">
                    <span className="block text-[13.5px] leading-snug font-semibold">
                      {n.title}
                    </span>
                    {n.body && (
                      <span className="mt-0.5 line-clamp-2 block text-[12.5px] text-muted-foreground">
                        {n.body}
                      </span>
                    )}
                    <span className="mt-1 block text-[11.5px] text-muted-foreground">
                      {ago(n.createdAt)}
                    </span>
                  </span>
                  {!n.readAt && (
                    <span
                      className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                      aria-label="New"
                    />
                  )}
                </Menu.Item>
              </li>
            ))}
          </ul>
          <Menu.Item asChild>
            <Link
              href="/inbox"
              className="flex items-center gap-2 bg-surface-2/60 px-4 py-3 text-[13px] font-semibold text-foreground no-underline hover:bg-surface-2 outline-none data-[highlighted]:bg-surface-2"
            >
              <Inbox className="size-4" />
              <span className="grow">Inbox</span>
              {inboxCount > 0 && (
                <span className="text-muted-foreground">{inboxCount} waiting</span>
              )}
            </Link>
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
