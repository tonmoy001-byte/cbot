"use client";
import { useState } from "react";
const card="min-w-0 rounded-3xl border border-line bg-card p-5";
const btn="rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost="rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const input="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const sections=[["teach","Teach 👍/👎"],["pay","Payment links + QR"],["risk","Fake-order scoring"],["copilot","Copilot"],["queue","Notifications queue"],["courier","Bulk courier"],["growth2","Follow-up + broadcast"],["leads","Leads + bookings"],["knowledge2","Knowledge upload"],["analytics2","Analytics"],["team2","Team permissions"],["announce","Announcements + feedback"]] as const;
export function OpsPage(){
 const [tab,setTab]=useState<string>("teach"); const [log,setLog]=useState<string[]>([]);
 const [correction,setCorrection]=useState("Dhaka delivery ৳60, 1-2 din."); const [reason,setReason]=useState("wrong information");
 const [amount,setAmount]=useState(1450); const [links,setLinks]=useState(0);
 const [done,setDone]=useState<string[]>([]); const [selected,setSelected]=useState<string[]>(["#1001","#1002"]);
 const [knowledge,setKnowledge]=useState(""); const [query,setQuery]=useState("delivery");
 const act=(s:string)=>setLog(x=>[s,...x].slice(0,8));
 return <div className="mt-6 grid min-w-0 gap-4 xl:grid-cols-[240px_minmax(0,1fr)]">
  <nav className={card}><h2 className="font-bold">Operations</h2><p className="mt-1 text-xs text-muted">Demo state browser-e. Real send/payment/model gated — fake success na.</p>
   <div className="mt-3 flex flex-wrap gap-2 xl:flex-col">{sections.map(([id,label])=><button key={id} onClick={()=>setTab(id)} className={tab===id?btn:ghost}>{label}</button>)}</div></nav>
  <section className={card}>
   {tab==="teach"&&<><h2 className="text-xl font-bold">Teach from inbox</h2><p className="text-sm text-muted">👎 → reason chip → correction → diff confirm → replay → regression → publish. Limit 30/day.</p>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">Customer: delivery koto din?<br/>AI: Chittagong 2–3 din, ৳120 <button className={ghost}>👍</button> <button className={ghost}>👎</button></div>
    <div className="mt-3 flex flex-wrap gap-2">{["wrong information","wrong product","language/tone","should hand to human"].map(r=><button key={r} className={reason===r?btn:ghost} onClick={()=>setReason(r)}>{r}</button>)}</div>
    <textarea className={`${input} mt-3`} value={correction} onChange={e=>setCorrection(e.target.value)} aria-label="Correction"/>
    <p className="mt-2 text-sm"><span className="text-red-400">- Chittagong 2–3 din, ৳120</span><br/><span className="text-emerald-400">+ {correction}</span></p>
    <div className="mt-3 flex gap-2"><button className={btn} onClick={()=>act("Replay passed (demo grounded mock); regression 12/12")}>Replay + regression</button><button className={ghost} onClick={()=>act("Teach published as new instruction version (demo)")}>Confirm diff + publish</button></div></>}
   {tab==="pay"&&<><h2 className="text-xl font-bold">Payment links + Bangla QR</h2><p className="text-sm text-muted">Admin create, max 5/day, payer no-login. Paid only verified callback/owner confirm.</p>
    <input type="number" className={`${input} mt-3`} value={amount} onChange={e=>setAmount(+e.target.value)} aria-label="Amount BDT"/>
    <button className={`${btn} mt-3`} disabled={links>=5} onClick={()=>{setLinks(links+1);act(`Payment link created demo ৳${amount} (${links+1}/5 today), status pending`)}}>Create link</button>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">Bangla QR intent: ৳{amount}, expires 60s. QR image/provider not configured — payload only, no fake paid.<br/>A4 receipt available after verified payment.</div></>}
   {tab==="risk"&&<><h2 className="text-xl font-bold">Fake-order scoring</h2>{[["#1001","Safe",12,"phone valid, repeat buyer"],["#1002","Doubtful",68,"new phone, address vague, COD high"]].map(([id,label,score,why])=><div key={id} className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-paper p-3 text-sm"><b>{id} {label} {score}</b><span className="text-muted">{why}</span><button className={ghost} onClick={()=>act(`${id} approved`)}>Approve</button><button className={ghost} onClick={()=>act(`${id} call task created`)}>Call</button><button className={ghost} onClick={()=>act(`${id} blocked`)}>Block</button></div>)}
    <button className={`${btn} mt-3`} onClick={()=>act("Approve-all-safe done (demo)")}>Approve all safe</button></>}
   {tab==="copilot"&&<><h2 className="text-xl font-bold">Dashboard copilot</h2><p className="text-sm text-muted">Read answers free-form demo; every write confirm card. Model not configured for AI rewrite/match-suggest.</p>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">Pending orders: 2. Propose ship #1001 via Steadfast?<div className="mt-2 flex gap-2"><button className={btn} onClick={()=>act("Copilot action confirmed; courier gated not_configured, nothing sent")}>Confirm</button><button className={ghost} onClick={()=>act("Copilot action rejected")}>Reject</button></div></div>
    <button className={`${ghost} mt-3`} onClick={()=>act("AI rewrite: not_configured (MODEL_PROVIDER_API_KEY missing); numbers/links guard ready")}>AI rewrite saved reply</button></>}
   {tab==="queue"&&<><h2 className="text-xl font-bold">Notifications action queue</h2>{[["Handover","Rahim","complaint","waiting 12m"],["Order","Sadia","advance verify","waiting 40m"],["Low credit","Owner","balance 18","waiting 2h"]].map(([type,who,why,wait])=><div key={type} className="mt-3 flex flex-wrap gap-2 rounded-2xl bg-paper p-3 text-sm"><b>{type}</b><span>{who} · {why} · {wait}</span>{done.includes(type)?<span>Done ✓</span>:<button className={ghost} onClick={()=>setDone([...done,type])}>Mark done</button>}<button className={ghost}>Assign</button></div>)}</>}
   {tab==="courier"&&<><h2 className="text-xl font-bold">Bulk courier + labels</h2>{["#1001","#1002","#1003"].map(id=><label key={id} className="mt-2 flex gap-2 text-sm"><input type="checkbox" checked={selected.includes(id)} onChange={e=>setSelected(e.target.checked?[...selected,id]:selected.filter(x=>x!==id))}/>{id} label ready</label>)}
    <div className="mt-3 flex flex-wrap gap-2"><button className={btn} onClick={()=>act(`Bulk courier ${selected.length}: gated not_configured, labels preview only`)}>Bulk send</button><button className={ghost} onClick={()=>window.print()}>Print labels</button><button className={ghost} onClick={()=>act("Export-and-handoff lock applied (demo)")}>Export + lock</button></div></>}
   {tab==="growth2"&&<><h2 className="text-xl font-bold">Interest follow-ups + broadcast test</h2><p className="text-sm text-muted">Hot = 2 reminders, warm = 1. Exact product/code memory, 23h window only, opt-out stops.</p>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">Hot: Wireless earbuds P-101 — reminder 1 tomorrow, reminder 2 before window ends.</div>
    <button className={`${btn} mt-3`} onClick={()=>act("Broadcast test-send to owner demo; launch blocked until test passes")}>Test-send broadcast</button></>}
   {tab==="leads"&&<><h2 className="text-xl font-bold">Leads 6-stage + bookings</h2><p className="text-sm">New → Contacted → Qualified → Proposal → Won / Lost (reason required). Daily queue sorted next action. CSV export ready.</p>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm">Booking: propose new time / decline, advance ৳500 verify before confirm, day-before reminder, 24h delivery warning.</div>
    <div className="mt-3 flex gap-2"><button className={ghost} onClick={()=>act("Lead CSV exported (demo)")}>Export leads</button><button className={ghost} onClick={()=>act("Booking advance marked verified by owner (demo)")}>Verify advance</button></div></>}
   {tab==="knowledge2"&&<><h2 className="text-xl font-bold">Knowledge upload + index</h2><textarea className={`${input} mt-3`} rows={5} placeholder="Paste policy / FAQ text, or upload .txt/.md in production" value={knowledge} onChange={e=>setKnowledge(e.target.value)}/>
    <div className="mt-3 flex gap-2"><input className={input} value={query} onChange={e=>setQuery(e.target.value)} aria-label="Knowledge test query"/><button className={btn} onClick={()=>act(knowledge.toLowerCase().includes(query.toLowerCase())?"Knowledge test: chunk matched":"Knowledge test: no chunk, AI must not invent")}>Test</button></div></>}
   {tab==="analytics2"&&<><h2 className="text-xl font-bold">Analytics</h2><div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[["Resolved alone","72%"],["First reply","18s"],["Peak hour","8–9 PM"],["Agent vs team","84 / 16"]].map(([k,v])=><div key={k} className="rounded-2xl bg-paper p-4"><p className="text-xs text-muted">{k}</p><b className="text-2xl">{v}</b><p className="text-xs text-muted">demo until DB</p></div>)}</div></>}
   {tab==="team2"&&<><h2 className="text-xl font-bold">Team presets + per-module permissions</h2><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Preset</th><th>Inbox</th><th>Orders</th><th>Billing</th><th>Settings</th></tr></thead><tbody>{[["Owner","act","act","act","act"],["Admin","act","act","view","act"],["Sales agent","act","act","—","—"],["Support","act","view","—","—"],["Viewer","view","view","view","—"]].map(r=><tr key={r[0]}>{r.map(c=><td key={c} className="border-t border-line py-2 pr-3">{c}</td>)}</tr>)}</tbody></table></div></>}
   {tab==="announce"&&<><h2 className="text-xl font-bold">Announcements + feedback</h2><div className="mt-3 rounded-2xl bg-paper p-3 text-sm">📣 Banner: Eid delivery cutoff Friday 6 PM. Popup/badge variants supported.</div>
    <textarea className={`${input} mt-3`} placeholder="Feedback category + details; voice/screenshot attach in production" aria-label="Feedback"/>
    <button className={`${btn} mt-3`} onClick={()=>act("Feedback submitted (demo)")}>Submit feedback</button></>}
   {log.length>0&&<div className="mt-5 rounded-2xl border border-line p-3 text-sm"><b>Activity</b>{log.map((l,i)=><p key={i} className="mt-1 text-muted">{l}</p>)}</div>}
  </section></div>;
}
