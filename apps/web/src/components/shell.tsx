'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, Badge, Button, cn, Dialog, Input, Menu, MenuItem, MenuLabel, MenuLine, Popover, Skeleton } from '@nexzware/ui';
import { BarChart3, Bell, Package, Building2, CalendarDays, CalendarClock, ChevronDown, ClipboardList, FileText, Filter, BadgeCheck, Headphones, HelpCircle, IndianRupee, Keyboard, LayoutDashboard, LogOut, Megaphone, Menu as MenuIcon, MessageSquare, Moon, NotebookPen, PanelLeftClose, PanelLeftOpen, Phone, PhoneCall, Plus, Radio, Search, Settings, ShieldCheck, Sparkles, Star, Sun, UserCog, Users, WifiOff, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { api, useAct, useCan, useGet, useMe } from '@/lib/api';
import { useActiveCall, useDesk } from '@/lib/desk';
import { ago, label, setCurrency, setStatusNames, setTimeZone } from '@/lib/format';
import { LiveProvider, useOnline } from '@/lib/live';
import { syncPushOnStartup } from '@/lib/push';
import type { Me, Notice, SearchResult } from '@/lib/types';
import { MODULES, moduleForRoute } from '@nexzware/shared';
import { AppIcon, AppLogo } from './brand';
import { useQuick } from '@/lib/quick';
import { QuickEnquiry } from './quick-enquiry';
import { QuickNote } from './quick-note';
import { BrandStyle, CompanyFooter, type BrandInfo } from './company';
import { ActiveCallBar, IncomingCall } from './call-ui';
import { useDebounced } from './lead-ui';
import { ReminderPopup } from './reminders';

type Item = [href: string, text: string, icon: LucideIcon, permission?: string];
/** The working menu of the Telecalling CRM. */
export const MAIN: Item[] = [
  ['/overview', 'Dashboard', LayoutDashboard], ['/leads', 'Enquiries', Users, 'leads.view'], ['/follow-ups', 'Follow-ups', CalendarDays, 'followups.manage'], ['/calendar', 'Calendar', CalendarClock, 'followups.manage'],
  ['/notes', 'Quick Notes', NotebookPen], ['/courses', 'Products & Services', Package, 'leads.view'], ['/admissions', 'Conversions', BadgeCheck, 'deals.view'], ['/reports', 'Reports', BarChart3, 'reports.view'],
];
export const ADMIN: Item[] = [['/employees', 'Employees', UserCog, 'employees.view'], ['/settings', 'Settings', Settings, 'settings.manage']];
/** Earlier modules, kept working and switchable in Settings → Modules. */
export const MORE: Item[] = [
  ['/call-desk', 'Call desk', Phone, 'calls.make'], ['/analytics', 'Calling analytics', BarChart3, 'reports.view'], ['/pipeline', 'Conversion pipeline', Filter, 'deals.view'], ['/campaigns', 'Campaigns', Megaphone, 'campaigns.view'], ['/customers', 'Billing accounts', Building2, 'customers.view'], ['/calls', 'Call history', PhoneCall, 'calls.view'], ['/monitoring', 'Live monitoring', Radio, 'monitoring.view'], ['/attendance', 'Attendance', ClipboardList, 'attendance.self'],
  ['/quality', 'Quality management', Star, 'quality.view'], ['/communication', 'Communication', MessageSquare, 'messages.view'], ['/quotations', 'Quotations', FileText, 'quotations.view'], ['/payments', 'Invoices & payments', IndianRupee, 'payments.view'], ['/support', 'Support tickets', Headphones, 'tickets.view'], ['/assistant', 'AI assistant', Sparkles, 'ai.use'], ['/audit-logs', 'Audit logs', ShieldCheck, 'audit.view'], ['/contact', 'Contact & support', HelpCircle],
];
const ALL = [...MAIN, ...ADMIN, ...MORE];
const PRESENCE_DOT: Record<string, string> = { AVAILABLE: 'bg-[#22c55e]', ON_CALL: 'bg-brand', RINGING: 'bg-warn', AFTER_CALL_WORK: 'bg-warn', ON_BREAK: 'bg-warn', IN_MEETING: 'bg-violet', OFFLINE: 'bg-muted' };
export const Dot = ({ status, className }: { status: string; className?: string }) => <span aria-hidden className={cn('inline-block size-2.5 rounded-full', PRESENCE_DOT[status] ?? 'bg-muted', className)} />;

export { AppLogo, AppIcon };
export const brandOf = (me: Me): BrandInfo => ({ ...me.brand, logo: me.brand.assets.logo, favicon: me.brand.assets.favicon });

export function AppShell({ children }: { children: ReactNode }) {
  const { data: me, error, refetch } = useMe();
  if (error && error.status !== 401) return <main className="flex min-h-dvh items-center justify-center p-6"><div role="alert" className="text-center"><p className="font-semibold">The CRM server cannot be reached</p><p className="mt-1 text-sm text-muted">{error.message}</p><Button className="mt-4" onClick={() => void refetch()}>Try again</Button></div></main>;
  if (!me) return <div role="status" className="p-6" aria-label="Loading"><Skeleton className="h-12" /><div className="mt-6 grid gap-4 md:grid-cols-3"><Skeleton className="h-96" /><Skeleton className="h-96" /><Skeleton className="h-96" /></div></div>;
  setTimeZone(me.organization.timezone); setCurrency(me.organization.currency); setStatusNames(me.enquiry.statusLabels);
  return <LiveProvider><Frame me={me}>{children}</Frame></LiveProvider>;
}

function NavList({ items, on, collapsed, onPick }: { items: Item[]; on: (h: string) => boolean; collapsed?: boolean; onPick?: () => void }) {
  return <ul className="space-y-0.5">{items.map(([h, t, I]) => <li key={h}><Link href={h} onClick={onPick} title={collapsed ? t : undefined} aria-current={on(h) ? 'page' : undefined} className={cn('flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors', collapsed && 'justify-center px-0', on(h) ? 'bg-brand-soft font-semibold text-brand-ink' : 'text-ink hover:bg-subtle')}><I className="size-[18px] shrink-0" strokeWidth={1.9} aria-hidden /><span className={cn('truncate', collapsed && 'sr-only')}>{t}</span></Link></li>)}</ul>;
}
function Sidebar({ main, admin, more, on, collapsed, onPick, me }: { main: Item[]; admin: Item[]; more: Item[]; on: (h: string) => boolean; collapsed?: boolean; onPick?: () => void; me: Me }) {
  const [tools, setTools] = useState(() => more.some((i) => on(i[0])));
  return (
    <div className="flex h-full flex-col">
      <Link href="/overview" onClick={onPick} aria-label={collapsed ? `${me.brand.productName}, dashboard` : undefined} title="Dashboard" className={cn('flex h-16 shrink-0 items-center border-b px-4', collapsed && 'justify-center px-0')}>
        {collapsed ? <AppIcon logo={me.brand.assets.logo} className="size-9 shrink-0" /> : <AppLogo logo={me.brand.assets.logo} productName={me.brand.productName} height={32} />}
      </Link>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-2.5 py-3">
        <NavList items={main} on={on} collapsed={collapsed} onPick={onPick} />
        {admin.length > 0 && <><p className={cn('mt-5 mb-1 px-3 text-[11px] font-semibold tracking-wider text-muted uppercase', collapsed && 'sr-only')}>Administration</p>{collapsed && <hr className="my-3" />}<NavList items={admin} on={on} collapsed={collapsed} onPick={onPick} /></>}
        {more.length > 0 && !collapsed && <div className="mt-5"><button type="button" aria-expanded={tools} onClick={() => setTools(!tools)} className="flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase hover:bg-subtle">Other tools<ChevronDown className={cn('size-4 transition-transform', tools && 'rotate-180')} /></button>{tools && <div className="mt-1"><NavList items={more} on={on} onPick={onPick} /></div>}</div>}
      </nav>
    </div>
  );
}

function Frame({ me, children }: { me: Me; children: ReactNode }) {
  const can = useCan(), path = usePathname(), router = useRouter(), online = useOnline(), { call, skew } = useActiveCall(can('calls.make'));
  const [nav, setNav] = useState(false), [search, setSearch] = useState(false), [help, setHelp] = useState(false), [collapsed, setCollapsed] = useState(false);
  const quick = useQuick();
  const off = new Set<string>(me.modulesOff), offHere = moduleForRoute(path), blocked = offHere && off.has(offHere) ? offHere : null;
  const allowed = (i: Item) => (!i[3] || can(i[3])) && !off.has(moduleForRoute(i[0]) ?? ''), main = MAIN.filter(allowed), admin = ADMIN.filter(allowed), more = MORE.filter(allowed), on = (h: string) => path === h || path.startsWith(`${h}/`);
  const canEnquire = can('leads.create');
  useEffect(() => setNav(false), [path]);
  useEffect(() => { try { setCollapsed(localStorage.getItem('nx-sidebar') === 'collapsed'); } catch { /* private mode */ } }, []);
  const toggle = () => { setCollapsed((c) => { try { localStorage.setItem('nx-sidebar', c ? 'open' : 'collapsed'); } catch { /* private mode */ } return !c; }); };
  useEffect(() => { void syncPushOnStartup(); }, []);
  useEffect(() => { document.documentElement.classList.toggle('dark', me.user.theme === 'dark'); try { localStorage.setItem('nx-theme', me.user.theme); } catch { /* private mode */ } }, [me.user.theme]);
  useEffect(() => { const page = ALL.find((i) => path === i[0] || path.startsWith(`${i[0]}/`)); document.title = `${page?.[1] ?? me.brand.name} · ${me.brand.productName}`; }, [path, me.brand.name, me.brand.productName]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]');
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch(true); return; }
      if (!e.altKey || e.ctrlKey || e.metaKey) { if (e.key === '?' && !typing) setHelp(true); return; }
      // On the Call Desk, Alt+E ends the call, as it always has.
      if (e.code === 'KeyE' && canEnquire && !path.startsWith('/call-desk')) { e.preventDefault(); quick.openEnquiry(); }
      else if (e.code === 'KeyN') { e.preventDefault(); quick.openNote(); }
      else if (e.code === 'KeyF' && can('followups.manage')) { e.preventDefault(); router.push('/follow-ups?view=today'); }
      else if (/^Digit[1-8]$/.test(e.code) && main[+e.code.slice(5) - 1]) { e.preventDefault(); router.push(main[+e.code.slice(5) - 1]![0]); }
    };
    addEventListener('keydown', key); return () => removeEventListener('keydown', key);
  });
  const allowedHere = ALL.filter((i) => on(i[0])).every(allowed);
  const logout = useLogout();
  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2">Skip to content</a>
      <aside className={cn('sticky top-0 hidden h-dvh shrink-0 border-r bg-card transition-[width] duration-150 lg:block print:hidden', collapsed ? 'w-[68px]' : 'w-[248px]')}>
        <Sidebar main={main} admin={admin} more={more} on={on} collapsed={collapsed} me={me} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b bg-card print:hidden">
          <div className="flex h-16 items-center gap-1.5 px-3 sm:gap-2 sm:px-4 xl:px-6">
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setNav(true)}><MenuIcon className="size-5" /></Button>
            <Link href="/overview" aria-label={`${me.brand.productName}, dashboard`} className="shrink-0 lg:hidden"><AppIcon logo={me.brand.assets.logo} className="size-8 sm:hidden" /><AppLogo logo={me.brand.assets.logo} productName={me.brand.productName} height={26} className="hidden sm:inline-flex" /></Link>
            <Button variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggle}>{collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}</Button>
            <button type="button" onClick={() => setSearch(true)} title="Search (Ctrl+K)" className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-subtle px-3 text-left text-sm text-muted hover:border-line-strong sm:max-w-md"><Search className="size-4 shrink-0" /><span className="truncate">Search customers, mobile, enquiry ID…</span><kbd className="ml-auto hidden rounded border bg-card px-1.5 py-0.5 font-sans text-[11px] md:inline">Ctrl K</kbd></button>
            <div className="ml-auto flex shrink-0 items-center gap-1">
              
              {canEnquire && <Button size="sm" className="h-10" title="Quick Add Enquiry (Alt+E)" onClick={() => quick.openEnquiry()}><Plus className="size-4" /><span className="hidden md:inline">Quick Add Enquiry</span><span className="sr-only md:hidden">Quick Add Enquiry</span></Button>}
              <Button variant="outline" size="sm" className="hidden h-10 sm:inline-flex" title="Quick Note (Alt+N)" onClick={() => quick.openNote()}><NotebookPen className="size-4" /><span className="hidden xl:inline">Quick Note</span><span className="sr-only xl:hidden">Quick Note</span></Button>
              <Notifications unread={me.unread} />
              <Profile me={me} onHelp={() => setHelp(true)} />
              <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label="Sign out" title="Sign out" onClick={() => logout.mutate()}><LogOut className="size-5" /></Button>
            </div>
          </div>
          {!online && <p role="status" className="flex items-center justify-center gap-2 bg-warn-soft px-4 py-1 text-[13px] text-warn-ink"><WifiOff className="size-4" />Live updates are reconnecting. Your work is safe.</p>}
          <ActiveCallBar call={call} skew={skew} />
        </header>
        <main id="main" tabIndex={-1} className="w-full flex-1 px-3 py-4 outline-none sm:px-4 xl:px-6">{blocked ? <div className="py-20 text-center"><p className="text-lg font-semibold">{MODULES[blocked].name} is switched off</p><p className="mt-1 text-sm text-muted">{can('settings.manage') ? <>Turn it on again in <Link className="text-brand-ink underline" href="/settings?tab=modules">Settings → Modules</Link>. Its data is kept.</> : 'An administrator has turned this module off for your organization or role.'}</p></div> : allowedHere ? children : <div className="py-20 text-center"><p className="text-lg font-semibold">You do not have access to this page</p><p className="mt-1 text-sm text-muted">Ask an administrator if you need it for your work.</p></div>}</main>
        <CompanyFooter brand={brandOf(me)} contactLink className="border-t px-4 py-4 print:hidden" />
      </div>
      <button type="button" onClick={() => quick.openNote()} title="Quick Note (Alt+N)" aria-label="Quick Note" className="fixed right-4 bottom-4 z-30 flex size-12 items-center justify-center rounded-full bg-navy text-white shadow-pop hover:bg-brand print:hidden sm:right-6 sm:bottom-6"><NotebookPen className="size-5" /></button>
      <BrandStyle brand={brandOf(me)} />
      <IncomingCall call={call} />
      {can('followups.manage') && <ReminderPopup />}
      <SearchDialog open={search} onOpenChange={setSearch} />
      {quick.enquiry && <QuickEnquiry prefill={quick.enquiry} onClose={quick.closeEnquiry} />}
      {quick.note && <QuickNote start={quick.note} onClose={quick.closeNote} />}
      <Dialog open={help} onOpenChange={setHelp} title="Keyboard shortcuts">
        <dl className="space-y-2 text-sm">{[['Ctrl + K', 'Search everything'], ['Alt + E', 'Quick Add Enquiry'], ['Alt + N', 'Quick Note'], ['Alt + F', "Today's follow-ups"], ['Alt + 1 to 8', 'Open a main page'], ['Escape', 'Close the open drawer or dialog'], ['?', 'Show this list'], ['On the Call Desk', 'Alt + C call · Alt + M mute · Alt + H hold · Alt + E end · Alt + S save']].map(([k, d]) => <div key={k} className="flex items-center justify-between gap-4"><dt><kbd className="rounded-md border bg-subtle px-2 py-1 font-sans text-xs font-medium">{k}</kbd></dt><dd className="text-right text-muted">{d}</dd></div>)}</dl>
      </Dialog>
      {nav && <div className="fixed inset-0 z-50 lg:hidden"><button type="button" aria-label="Close menu" className="absolute inset-0 bg-navy-deep/50" onClick={() => setNav(false)} /><div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] bg-card shadow-pop"><Sidebar main={main} admin={admin} more={more} on={on} me={me} onPick={() => setNav(false)} /></div></div>}
    </div>
  );
}
function useLogout() {
  const qc = useQueryClient();
  return useAct(() => api('auth/logout', { method: 'POST' }), { onOk: () => { useDesk.getState().reset(); qc.clear(); location.href = '/login'; } });
}

function Notifications({ unread }: { unread: number }) {
  const [open, setOpen] = useState(false), router = useRouter();
  const { data } = useGet<{ items: Notice[]; unread: number }>(open ? 'notifications?pageSize=30' : null);
  const read = useAct((id?: string) => api(id ? `notifications/${id}/read` : 'notifications/read-all', { method: 'POST' }), { refresh: ['notifications', 'me'] });
  return (
    <Popover label="Notifications" open={open} onOpenChange={setOpen} className="w-96 p-0" trigger={<Button variant="ghost" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} className="relative"><Bell className="size-[22px]" />{unread > 0 && <span className="tnum absolute top-0.5 right-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-bad px-1 text-[11px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}</Button>}>
      <div className="flex items-center justify-between border-b px-4 py-3"><p className="font-semibold">Notifications</p><Button variant="link" size="sm" disabled={!unread} onClick={() => read.mutate(undefined)}>Mark all as read</Button></div>
      <div className="max-h-[min(28rem,70vh)] overflow-y-auto">{!data ? <div className="space-y-2 p-4"><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : data.items.length === 0 ? <p className="px-4 py-10 text-center text-sm text-muted">Nothing new.</p> : data.items.map((n) => <button key={n.id} type="button" onClick={() => { if (!n.readAt) read.mutate(n.id); setOpen(false); if (n.link) router.push(n.link); }} className="flex w-full gap-3 border-b px-4 py-3 text-left last:border-0 hover:bg-subtle"><span className={cn('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand')} /><span className="min-w-0"><span className={cn('block text-sm', !n.readAt && 'font-semibold')}>{n.title}{!n.readAt && <span className="sr-only"> (unread)</span>}</span>{n.body && <span className="line-clamp-2 block text-[13px] text-muted">{n.body}</span>}<span className="text-xs text-muted">{ago(n.createdAt)}</span></span></button>)}</div>
    </Popover>
  );
}

function Profile({ me, onHelp }: { me: Me; onHelp: () => void }) {
  const presence = useAct((status: string) => api('presence', { body: { status } }), { ok: 'Status updated', refresh: ['me', 'attendance', 'monitoring', 'directory'] });
  const theme = useAct(() => api('auth/profile', { method: 'PATCH', body: { theme: me.user.theme === 'dark' ? 'light' : 'dark' } }), { refresh: ['me'] });
  const logout = useLogout();
  const busy = ['ON_CALL', 'RINGING', 'AFTER_CALL_WORK'].includes(me.user.status);
  return (
    <Menu className="w-64" trigger={<button type="button" className="flex items-center gap-2.5 rounded-full p-1 pr-1.5 hover:bg-subtle"><span className="sr-only">{`${me.user.name}, ${label(me.user.status)}. Account menu`}</span><span aria-hidden className="relative"><Avatar name={me.user.name} index={3} className="size-9 text-sm" /><Dot status={me.user.status} className="absolute right-0 bottom-0 size-3 border-2 border-card" /></span><span aria-hidden className="hidden max-w-28 truncate font-semibold sm:block lg:max-xl:hidden">{me.user.name.split(' ')[0]}</span><ChevronDown className="hidden size-4 sm:block" /></button>}>
      <div className="px-2.5 pt-1.5 pb-2"><p className="truncate font-semibold">{me.user.name}</p><p className="truncate text-xs text-muted">{me.user.email}</p><Badge tone="brand" className="mt-1.5">{me.user.roleName}</Badge></div><MenuLine />
      <MenuLabel>{busy ? `Status: ${label(me.user.status)} (set by your call)` : 'Availability'}</MenuLabel>
      {!busy && ['AVAILABLE', 'IN_MEETING', 'ON_BREAK', 'OFFLINE'].map((s) => <MenuItem key={s} onSelect={() => presence.mutate(s)} className={me.user.status === s ? 'font-semibold' : ''}><Dot status={s} />{label(s)}{me.user.status === s && <span className="ml-auto text-xs font-normal text-muted">Current</span>}</MenuItem>)}
      <MenuLine />
      <MenuItem asChild><Link href="/profile"><UserCog />Profile settings</Link></MenuItem>
      <MenuItem onSelect={(e) => { e.preventDefault(); theme.mutate(); }}>{me.user.theme === 'dark' ? <Sun /> : <Moon />}{me.user.theme === 'dark' ? 'Light theme' : 'Dark theme'}</MenuItem>
      <MenuItem onSelect={onHelp}><Keyboard />Keyboard shortcuts</MenuItem>
      <MenuLine /><MenuItem tone="bad" onSelect={() => logout.mutate()}><LogOut />Sign out</MenuItem>
    </Menu>
  );
}

function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [q, setQ] = useState(''), [at, setAt] = useState(0), d = useDebounced(q, 200), router = useRouter(), can = useCan(), { data: me } = useMe(), off = new Set<string>(me?.modulesOff ?? []);
  const { data, isFetching } = useGet<SearchResult>(open && d.trim().length > 1 ? `search?q=${encodeURIComponent(d.trim())}` : null);
  useEffect(() => { if (open) { setQ(''); setAt(0); } }, [open]);
  const rows: { href: string; title: string; sub: string; kind: string; icon: LucideIcon }[] = q.trim().length > 1 && data ? [
    ...data.leads.map((l) => ({ href: `/leads/${l.id}`, title: l.name, sub: [l.company, l.phone, l.code].filter(Boolean).join(' · '), kind: 'Enquiry', icon: Users })), ...data.deals.map((x) => ({ href: `/pipeline?deal=${x.id}`, title: x.title, sub: `${x.code} · ${label(x.status)}`, kind: 'Conversion', icon: Filter })),
    ...data.customers.map((c) => ({ href: `/customers/${c.id}`, title: c.name, sub: [c.company, c.code].filter(Boolean).join(' · '), kind: 'Customer', icon: Building2 })), ...data.tickets.map((t) => ({ href: `/support?id=${t.id}`, title: t.subject, sub: `${t.code} · ${label(t.status)}`, kind: 'Ticket', icon: Headphones })),
  ] : ALL.filter((i) => (!i[3] || can(i[3])) && !off.has(moduleForRoute(i[0]) ?? '') && i[1].toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8).map(([href, title, icon]) => ({ href, title, sub: '', kind: 'Page', icon }));
  const go = (h: string) => { onOpenChange(false); router.push(h); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Search" wide>
      <Input role="combobox" aria-expanded aria-controls="search-results" aria-label="Search enquiries, conversions, customers and tickets" autoFocus placeholder="Name, company, phone, enquiry ID, ticket…" value={q} className="h-12 text-base" onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); setAt((a) => Math.min(rows.length - 1, a + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); } if (e.key === 'Enter' && rows[at]) go(rows[at]!.href); }} />
      <div id="search-results" role="listbox" className="mt-3 min-h-40">{rows.map((r, i) => <button key={r.href} type="button" role="option" aria-selected={i === at} onClick={() => go(r.href)} onMouseMove={() => setAt(i)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', i === at && 'bg-subtle')}><r.icon className="size-[18px] shrink-0 text-muted" aria-hidden /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{r.title}</span>{r.sub && <span className="block truncate text-[13px] text-muted">{r.sub}</span>}</span><span className="text-xs text-muted">{r.kind}</span></button>)}{!rows.length && <p className="flex items-center gap-2 px-3 py-6 text-sm text-muted"><HelpCircle className="size-4" />{isFetching ? 'Searching…' : `Nothing found for “${q}”.`}</p>}</div>
    </Dialog>
  );
}
