"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { demoAnnouncements, demoShop, navGroups } from "@/lib/seed";
import { announcementViews, markAnnouncementRead, navForPreset, openNotificationCount, type TeamPresetName } from "@/lib/complete";
import { seedOps2 } from "@/lib/ops2";
import Icon from "./icons";

const iconFor: Record<string, string> = {
  Overview: "grid", Inbox: "inbox", Notifications: "bell", Comments: "message", Orders: "package",
  Analytics: "chart", Products: "box", Knowledge: "book", "Saved replies": "zap", Delivery: "truck",
  Offers: "tag", "Agent Desk": "bot", "Photo + voice": "mic", "Follow-ups": "repeat", Broadcasts: "megaphone",
  "Leads + bookings": "users", "Courier + SMS": "truck", "Website widget + shop": "globe", "Social scheduler": "calendar",
  "Business profile": "building", "Setup checklist": "check", Channels: "plug", "Credits + usage": "coins",
  Billing: "card", "Team + calls": "phone", Developers: "code", Inventory: "warehouse", Help: "help", Feedback: "message", Operations: "grid", "Welcome sequence": "zap",
};
// Real derived badge: open items in the (demo) notifications queue — not hardcoded.
const openNotifications = openNotificationCount(seedOps2().notifications);
const badgeFor: Record<string, string> = { Notifications: String(openNotifications) };

export default function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [query, setQuery] = useState("");
  const [onDuty, setOnDuty] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [preset, setPreset] = useState<TeamPresetName>("owner");
  const [readIds, setReadIds] = useState<string[]>(() => {
    try { return JSON.parse(window.localStorage.getItem("cbot-ann-read") ?? "[]"); } catch { return []; }
  });
  const ann = announcementViews(demoAnnouncements, readIds);
  const markRead = (id: string) => { const next = markAnnouncementRead(readIds, id); setReadIds(next);
    try { window.localStorage.setItem("cbot-ann-read", JSON.stringify(next)); } catch { /* demo */ } };
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement)) { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const groups = useMemo(() => navForPreset(navGroups, preset).map((g) => ({
    ...g,
    items: g.items.filter(([label]) => label.toLowerCase().includes(query.trim().toLowerCase())),
  })).filter((g) => g.items.length > 0), [query, preset]);

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 pb-2 pt-5">
        <Link href="/" className="text-[24px] font-extrabold tracking-tight text-ink">cbot<span className="text-signal">.</span></Link>
        <span className="rounded-full bg-tint px-2 py-0.5 text-[11px] font-semibold text-moss">Demo</span>
      </div>
      <div className="mx-3 mt-3 flex items-center gap-3 rounded-[10px] border border-line bg-paper px-3 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-moss text-sm font-bold text-white">DG</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-ink">{demoShop.name}</span>
          <span className="block truncate text-xs text-sidebar-text">{demoShop.owner} · {demoShop.role}</span>
        </span>
      </div>
      <nav className="mt-4 flex-1 overflow-y-auto px-3 pb-4" aria-label="Dashboard">
        {groups.map((g) => (
          <div key={g.title} className="mt-4 first:mt-0">
            <p className="px-2 text-xs font-medium text-muted">{g.title}</p>
            <ul className="mt-1.5 space-y-0.5">
              {g.items.map(([label, href]) => {
                const active = href !== "#" && pathname === href.split("#")[0] && (label !== "Overview" || pathname === "/dashboard");
                const inner = <>
                  <Icon name={iconFor[label] ?? "grid"} className="h-[17px] w-[17px] shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {badgeFor[label] && badgeFor[label] !== "0" && <span className="rounded-full bg-moss px-1.5 py-px text-[11px] font-bold text-white">{badgeFor[label]}</span>}
                </>;
                return <li key={label}>{href === "#"
                  ? <span className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-sidebar-text">{inner}</span>
                  : <Link href={href} aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}
                      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${active ? "bg-sidebar-soft font-semibold text-moss-deep shadow-[inset_2px_0_0_var(--moss)]" : "font-medium text-sidebar-text hover:bg-paper hover:text-ink"}`}>{inner}</Link>}
                </li>;
              })}
            </ul>
          </div>
        ))}
        {groups.length === 0 && <p className="px-2 pt-4 text-sm text-sidebar-text">No match for “{query}”.</p>}
      </nav>
      <div className="border-t border-line px-5 py-4 text-xs leading-5 text-sidebar-text">
        Demo workspace. No channel, payment or AI provider connected yet.
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-line bg-sidebar lg:block">{sidebar}</aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 border-b border-line bg-card">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-2 px-4 py-2.5 sm:px-6">
            <button className="rounded-lg border border-line bg-card px-3 py-2 text-sm font-semibold lg:hidden" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>
              {menuOpen ? "Close menu" : "Menu"}
            </button>
            <Link href="/" className="text-xl font-extrabold tracking-tight lg:hidden">cbot<span className="text-signal">.</span></Link>
            <label className="relative order-3 w-full sm:order-none sm:w-auto sm:flex-1 sm:max-w-sm">
              <span className="sr-only">Search dashboard</span>
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pages…  ( / )"
                className="w-full rounded-lg border border-line bg-paper py-2 pl-9 pr-4 text-sm placeholder:text-muted focus:bg-card" />
            </label>
            <div className="ml-auto flex items-center gap-2">
              <button onClick={() => setOnDuty(!onDuty)} aria-pressed={onDuty}
                className={`flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold ${onDuty ? "border-moss bg-tint text-moss" : "border-line bg-card text-muted"}`}>
                <span className={`h-2 w-2 rounded-full ${onDuty ? "live-dot bg-moss" : "bg-muted"}`} />
                {onDuty ? "On duty" : "Off duty"}
              </button>
              <Link href="/dashboard/operations#queue" aria-label={`Notifications, ${openNotifications} open (demo queue)`} className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-card text-sidebar-text hover:text-ink">
                <Icon name="bell" className="h-[18px] w-[18px]" />
                {openNotifications > 0 && <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-moss px-1 text-[10px] font-bold text-white">{openNotifications}</span>}
              </Link>
              <label className="sr-only" htmlFor="preset">Team preset (nav filter demo)</label>
              <select id="preset" value={preset} onChange={(e) => setPreset(e.target.value as TeamPresetName)}
                className="rounded-full border border-line bg-card px-3 py-2 text-sm font-semibold">
                {["owner","admin","manager","sales","support","caller","viewer"].map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <Link href="/dashboard/billing" className="tabular rounded-full border border-line bg-card px-3.5 py-2 text-sm font-semibold hover:border-moss hover:text-moss">
                {demoShop.credits} credits
              </Link>
            </div>
          </div>
          {menuOpen && <div className="max-h-[70vh] overflow-y-auto bg-sidebar lg:hidden">{sidebar}</div>}
        </header>
        <main className="mx-auto w-full max-w-[1280px] px-4 pb-14 pt-6 sm:px-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-[24px] font-bold leading-tight tracking-tight sm:text-[26px]">{title}</h1>
              <p className="mt-1 text-sm text-muted">{demoShop.name} · demo data, nothing connected yet</p>
            </div>
            <Link href="/dashboard/inbox" className="flex items-center gap-2 rounded-full bg-moss px-4 py-2.5 text-sm font-semibold text-white hover:bg-moss-deep">
              Open inbox <Icon name="arrow" className="h-4 w-4" />
            </Link>
          </div>
          {ann.banner && <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-card p-3 text-sm" role="status">
            <b>{ann.banner.title}</b><span className="text-muted">{ann.banner.body}</span>
            <button className="ml-auto rounded-full border border-line bg-paper px-3 py-1 font-semibold" onClick={() => markRead(ann.banner!.id)}>Mark read</button></div>}
          {ann.popup && <div className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-tint p-3 text-sm" role="dialog" aria-label="Announcement">
            <b>{ann.popup.title}</b><span className="text-muted">{ann.popup.body}</span>
            <button className="ml-auto rounded-full border border-line bg-card px-3 py-1 font-semibold" onClick={() => markRead(ann.popup!.id)}>Dismiss</button></div>}
          {children}
        </main>
      </div>
    </div>
  );
}
