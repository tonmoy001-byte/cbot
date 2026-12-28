"use client";
import Link from "next/link";
import { useState } from "react";
import Icon from "./icons";

const copy = {
  en: {
    title: "Your shop answers itself.",
    sub: "Messenger replies in Bangla and Banglish, priced only from your catalog.",
    cta: "Open demo dashboard", login: "Demo login", setup: "Setup checklist",
    note: "Demo only. No Page, WhatsApp, payment or AI provider is connected yet.",
    proof: [["Catalog first", "Price, stock and offers come from shop data, never model guesses.", "box"],
      ["Order in chat", "Name, phone, address and total are checked in code before confirmation.", "package"],
      ["Human stays in control", "Take over any conversation. AI disclosure stays on.", "users"]] as const,
  },
  bn: {
    title: "আপনার দোকান নিজেই উত্তর দেবে।",
    sub: "বাংলা ও Banglish-এ Messenger রিপ্লাই, দাম শুধু আপনার ক্যাটালগ থেকে।",
    cta: "ডেমো ড্যাশবোর্ড খুলুন", login: "ডেমো লগইন", setup: "সেটআপ চেকলিস্ট",
    note: "শুধু ডেমো। এখনো কোনো Page, WhatsApp, পেমেন্ট বা AI provider যুক্ত নয়।",
    proof: [["আগে ক্যাটালগ", "দাম, স্টক ও অফার আসবে দোকানের তথ্য থেকে, অনুমান থেকে নয়।", "box"],
      ["চ্যাটেই অর্ডার", "নাম, ফোন, ঠিকানা ও মোট হিসাব কোডে যাচাই হবে।", "package"],
      ["নিয়ন্ত্রণ মানুষের হাতে", "যেকোনো কথোপকথন নিজে নিন। AI পরিচয় প্রকাশ থাকবে।", "users"]] as const,
  },
};

export default function Landing() {
  const [lang, setLang] = useState<"en" | "bn">("en");
  const t = copy[lang];
  return (
    <main className="mx-auto w-full max-w-[1160px] px-5 pb-16 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div className="text-[26px] font-extrabold tracking-tight">cbot<span className="text-signal">.</span></div>
        <nav className="flex items-center gap-2 text-sm" aria-label="Main">
          <Link className="hidden rounded-full px-3 py-2 font-medium text-muted hover:text-ink sm:inline" href="/shop">Demo shop</Link>
          <Link className="hidden rounded-full px-3 py-2 font-medium text-muted hover:text-ink sm:inline" href="/widget">Website widget</Link>
          <button className="rounded-full border border-line bg-card px-3.5 py-2 font-semibold" onClick={() => setLang(lang === "en" ? "bn" : "en")}>{lang === "en" ? "বাংলা" : "English"}</button>
          <Link className="rounded-full bg-ink px-4 py-2 font-semibold text-white hover:bg-moss-deep" href="/login">{t.login}</Link>
        </nav>
      </header>

      <section className="grid items-center gap-10 pb-14 pt-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] md:pt-14">
        <div className="min-w-0">
          <h1 className="rise break-words text-[40px] font-bold leading-[1.08] tracking-[-0.025em] sm:text-[56px]">{t.title}</h1>
          <p className="rise rise-1 mt-5 max-w-md text-lg leading-8 text-muted">{t.sub}</p>
          <div className="rise rise-2 mt-7 flex flex-wrap gap-3">
            <Link className="flex items-center gap-2 rounded-full bg-moss px-6 py-3.5 font-semibold text-white hover:bg-moss-deep" href="/dashboard">
              {t.cta} <Icon name="arrow" className="h-4 w-4" />
            </Link>
            <Link className="rounded-full border border-line bg-card px-6 py-3.5 font-semibold hover:border-ink" href="/dashboard/setup">{t.setup}</Link>
          </div>
          <p className="rise rise-3 mt-5 flex items-center gap-2 text-sm text-muted">
            <span className="h-2 w-2 shrink-0 rounded-full bg-moss" /> {t.note}
          </p>
        </div>

        <div className="rise rise-1 min-w-0 relative rounded-[14px] border border-line bg-card p-5 shadow-card sm:p-6" aria-label="Demo conversation">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-moss text-sm font-bold text-white">DG</span>
              <span>
                <span className="block text-sm font-semibold text-ink">Demo Gadget House</span>
                <span className="block text-xs text-sidebar-text">Messenger · demo conversation</span>
              </span>
            </div>
            <span className="rounded-full border border-line bg-tint px-2.5 py-1 text-xs font-semibold text-moss">AI disclosed</span>
          </div>
          <div className="mt-5 space-y-2.5 text-[15px] leading-6">
            <p className="max-w-[82%] rounded-2xl rounded-bl-md bg-paper px-4 py-3">Earbuds tar dam koto? Dhaka delivery?</p>
            <p className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-moss px-4 py-3 text-white">আমি cbot AI সহকারী। Wireless earbuds ৳1,450, stock আছে 18টি। Dhaka delivery ৳60, মোট ৳1,510।</p>
            <p className="max-w-[82%] rounded-2xl rounded-bl-md bg-paper px-4 py-3">Order korte chai</p>
            <div className="ml-auto max-w-[88%] rounded-2xl rounded-br-md border border-line bg-card p-4">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-tint text-moss"><Icon name="headphones" className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <b className="block truncate text-sm">Wireless earbuds</b>
                  <span className="text-[13px] text-muted">৳1,450 + delivery ৳60</span>
                </span>
                <b className="tabular">৳1,510</b>
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[13px] font-medium text-moss"><Icon name="check" className="h-4 w-4" /> Total checked in code, COD, name phone address next</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-paper px-3 py-1.5 text-sidebar-text">Catalog grounded</span>
            <span className="rounded-full bg-paper px-3 py-1.5 text-sidebar-text">No invented discount</span>
            <span className="rounded-full bg-paper px-3 py-1.5 text-sidebar-text">Human handover</span>
          </div>
        </div>
      </section>

      <section className="grid gap-4 border-t border-line pt-10 md:grid-cols-3">
        {t.proof.map(([h, b, icon]) => (
          <article key={h} className="rounded-[12px] border border-line bg-card p-5 shadow-card">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-tint text-moss"><Icon name={icon} className="h-5 w-5" /></span>
            <h2 className="mt-4 text-xl font-bold tracking-tight">{h}</h2>
            <p className="mt-1.5 leading-7 text-muted">{b}</p>
          </article>
        ))}
      </section>

      <section className="mt-10 rounded-[12px] border border-line bg-card p-5 shadow-card sm:p-6" aria-label="Channels and pricing">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight">{lang === "en" ? "Messenger first. Prepaid credits, no monthly core fee planned." : "আগে Messenger। প্রিপেইড ক্রেডিট, মাসিক মূল ফি পরিকল্পনায় নেই।"}</h2>
            <p className="mt-1 text-sm text-muted">{lang === "en" ? "Welcome sequence and saved replies free. AI reply, photo and voice charged only when they succeed." : "Welcome sequence ও saved reply ফ্রি। AI reply, photo, voice সফল হলেই চার্জ।"}</p>
          </div>
          <Link className="rounded-lg bg-moss px-5 py-3 text-sm font-semibold text-white hover:bg-moss-deep" href="/dashboard/billing">{lang === "en" ? "See billing demo" : "বিলিং ডেমো দেখুন"}</Link>
        </div>
      </section>

      <footer className="mt-14 flex flex-wrap justify-between gap-3 border-t border-line pt-5 text-sm text-muted">
        <span><b className="text-ink">cbot.</b> Messenger first, for Bangladeshi shops.</span>
        <span>Official WhatsApp Business API later. No linked-device route.</span>
      </footer>
    </main>
  );
}
