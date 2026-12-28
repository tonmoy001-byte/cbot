"use client";
import Link from "next/link";
import { useState } from "react";
const copy = {
  en: { nav: "Phase 0 foundations", title: "Your shop answers from your own catalog.", sub: "cbot is being built for Bangladeshi sellers: Messenger replies in Bangla, English and Banglish, grounded in real price, stock and delivery rules. No invented discount. Human handover when needed.", cta: "Open demo dashboard", login: "Demo login", note: "Demo only. No Page, WhatsApp, payment or AI provider is connected yet.", cards: [["Catalog first", "Price, stock and offers come from shop data, not model guesses."], ["Order in chat", "Name, phone, address and total checked in code before confirmation."], ["Human stays in control", "Take over any conversation. AI disclosure stays on."]] },
  bn: { nav: "Phase 0 ভিত্তি", title: "আপনার দোকান উত্তর দেবে নিজের ক্যাটালগ থেকে।", sub: "বাংলাদেশি বিক্রেতাদের জন্য cbot তৈরি হচ্ছে: বাংলা, English ও Banglish-এ Messenger রিপ্লাই, আসল দাম, স্টক ও ডেলিভারি নিয়ম অনুযায়ী। বানানো ছাড় নয়। দরকারে মানুষ দায়িত্ব নেবে।", cta: "ডেমো ড্যাশবোর্ড খুলুন", login: "ডেমো লগইন", note: "শুধু ডেমো। এখনো কোনো Page, WhatsApp, পেমেন্ট বা AI provider যুক্ত নয়।", cards: [["আগে ক্যাটালগ", "দাম, স্টক ও অফার আসবে দোকানের তথ্য থেকে, অনুমান থেকে নয়।"], ["চ্যাটেই অর্ডার", "নাম, ফোন, ঠিকানা ও মোট হিসাব কোডে যাচাই হবে।"], ["নিয়ন্ত্রণ মানুষের হাতে", "যেকোনো কথোপকথন নিজে নিন। AI পরিচয় প্রকাশ থাকবে।"]] },
};
export default function Landing() {
  const [lang, setLang] = useState<"en" | "bn">("en");
  const t = copy[lang];
  return (
    <main className="mx-auto w-full max-w-6xl px-5 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div className="text-2xl font-black tracking-tight">cbot<span className="text-signal">.</span></div>
        <div className="flex items-center gap-2 text-sm">
          <span className="hidden text-muted sm:inline">{t.nav}</span>
          <button className="rounded-full border border-line bg-card px-3 py-2" onClick={() => setLang(lang === "en" ? "bn" : "en")}>{lang === "en" ? "বাংলা" : "English"}</button>
          <Link className="rounded-full bg-moss px-4 py-2 font-semibold text-white" href="/login">{t.login}</Link>
        </div>
      </header>
      <section className="grid items-center gap-10 py-10 md:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] md:py-16">
        <div className="min-w-0">
          <h1 className="break-words text-4xl font-black leading-[1.05] sm:text-6xl">{t.title}</h1>
          <p className="mt-5 max-w-xl text-lg leading-8 text-muted">{t.sub}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link className="rounded-full bg-ink px-6 py-3 font-semibold text-white" href="/dashboard">{t.cta}</Link>
            <Link className="rounded-full border border-line bg-card px-6 py-3 font-semibold" href="/dashboard/setup">Setup checklist</Link>
          </div>
          <p className="mt-4 text-sm text-muted">{t.note}</p>
        </div>
        <div className="min-w-0 rounded-[2rem] border border-line bg-card p-5 shadow-sm" aria-label="Demo conversation preview">
          <p className="text-sm font-semibold text-muted">Demo conversation preview</p>
          <div className="mt-4 space-y-3 text-[15px] leading-6">
            <p className="max-w-[85%] rounded-2xl rounded-bl-md bg-paper p-3">Earbuds tar dam koto? Delivery Dhaka te?</p>
            <p className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-moss p-3 text-white">আমি cbot AI সহকারী। Demo earbuds ৳1,450, stock আছে। Delivery rule Phase 1-এ সেট হবে, তাই এখন মোট বলছি না।</p>
            <p className="max-w-[85%] rounded-2xl rounded-bl-md bg-paper p-3">Order korte chai</p>
            <p className="ml-auto max-w-[88%] rounded-2xl rounded-br-md bg-moss p-3 text-white">নাম, ফোন আর ঠিকানা দিন। Total code দিয়ে যাচাই করে confirm করব।</p>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-2 text-center text-xs text-muted">
            <span className="rounded-xl bg-paper p-2">Catalog grounded</span><span className="rounded-xl bg-paper p-2">AI disclosed</span><span className="rounded-xl bg-paper p-2">Human handover</span>
          </div>
        </div>
      </section>
      <section className="grid gap-4 md:grid-cols-3">
        {t.cards.map(([h, b]) => <article key={h} className="rounded-3xl border border-line bg-card p-6"><h2 className="text-xl font-bold">{h}</h2><p className="mt-2 leading-7 text-muted">{b}</p></article>)}
      </section>
      <footer className="mt-12 border-t border-line pt-5 text-sm text-muted">cbot Phase 0 · Clean-room build · Messenger first · Official WhatsApp Business API later, no linked-device route.</footer>
    </main>
  );
}
