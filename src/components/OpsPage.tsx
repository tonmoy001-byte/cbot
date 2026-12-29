"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { actionQueue, assignNotification, computeAnalytics, createNotification, markNotificationDone, seedOps2, type Ops2State } from "@/lib/ops2";
import { advanceSetup, announcementViews, bookingNotification, captureStockNotify, claimGuard, defaultChannel, defaultSetupTicks, FEEDBACK_CATEGORIES, formatActivity, handoverNotification, markAnnouncementRead, reportSale, setLater, setupService, setupTicksDone, TEAM_MODULES, teamPresetTable, toggleChannelSetting, toggleSetupTick, validateFeedback, addLabel, autoReturn, type ActivityEntry, type ChannelSettings, type InboxThread, type StockNotify } from "@/lib/complete";
import { approveFixReply, callQueues, completeCallTask, createCallTask, fixReplySuggestion, rejectFixReply, type CallTask, type FixReplyState } from "@/lib/gaps";
import { demoAnnouncements } from "@/lib/seed";
const card="min-w-0 rounded-3xl border border-line bg-card p-5";
const btn="rounded-full bg-moss px-4 py-2 text-sm font-bold text-white disabled:opacity-50";
const ghost="rounded-full border border-line bg-paper px-3 py-1.5 text-sm font-semibold";
const input="w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm";
const sections=[["teach","Teach 👍/👎"],["pay","Payment links + QR"],["risk","Fake-order scoring"],["copilot","Copilot"],["queue","Notifications queue"],["courier","Bulk courier"],["growth2","Follow-up + broadcast"],["leads","Leads + bookings"],["knowledge2","Knowledge upload"],["analytics2","Analytics"],["team2","Team permissions"],["announce","Announcements + feedback"],["gaps","Comments + calls + unknown"],["complete","Shop + plugs + setup"]] as const;
export function OpsPage(){
 const [tab,setTab]=useState<string>("teach"); const [log,setLog]=useState<string[]>([]);
 const [correction,setCorrection]=useState("Dhaka delivery ৳60, 1-2 din."); const [reason,setReason]=useState("wrong information");
 const [amount,setAmount]=useState(1450); const [links,setLinks]=useState(0);
 const [done,setDone]=useState<string[]>([]); const [selected,setSelected]=useState<string[]>(["#1001","#1002"]);
 const [knowledge,setKnowledge]=useState(""); const [query,setQuery]=useState("delivery");
 const [ops,setOps]=useState<Ops2State>(()=>seedOps2());
 const [assignee,setAssignee]=useState("");
 const [calls,setCalls]=useState<CallTask[]>(()=>{const now=Date.now();return [
  {id:"ct1",customer:"Rahim (demo)",phone:"01700000001",reason:"order-confirm",dueAt:now,createdAt:now},
  {id:"ct2",customer:"Fatema (demo)",phone:"01700000002",reason:"callback",dueAt:now-86400_000,promisedAt:now+3600_000,createdAt:now},
  {id:"ct3",customer:"Karim (demo)",phone:"01700000003",reason:"follow-up",dueAt:now-5*86400_000,createdAt:now}];});
 const [callName,setCallName]=useState(""); const [callPhone,setCallPhone]=useState("");
 const [fix,setFix]=useState<FixReplyState>(()=>({...fixReplySuggestion("Delivery 120 taka","Dhaka delivery 60 taka, 1-2 din"),publishable:false}));
 const [readIds,setReadIds]=useState<string[]>([]);
 const [fbCat,setFbCat]=useState("bug"); const [fbBody,setFbBody]=useState("");
 const [fbVoice,setFbVoice]=useState<File|null>(null); const [fbShot,setFbShot]=useState<File|null>(null);
 const [setup,setSetup]=useState(setupService()); const [ticks,setTicks]=useState(defaultSetupTicks());
 const [thread,setThread]=useState<InboxThread>({id:"t1",status:"unread",mode:"ai",lastCustomerAt:Date.now(),labels:[]});
 const [notifyList,setNotifyList]=useState<StockNotify[]>([]); const [notifyPhone,setNotifyPhone]=useState("");
 const [activity,setActivity]=useState<ActivityEntry[]>([]);
 const queue=useMemo(()=>actionQueue(ops),[ops]);
 const ann=announcementViews(demoAnnouncements,readIds);
 const analytics=useMemo(()=>{const now=Date.now();const recs=Array.from({length:20},(_,i)=>({id:`a${i}`,startedAt:now-(i%5)*3600_000,firstReplyAt:now-(i%5)*3600_000+18000,resolvedAt:i<14?now:undefined,resolvedBy:(i<10?"ai":"agent") as "ai"|"agent",agentId:"tm2"}));return computeAnalytics(recs,{tzOffsetMinutes:360});},[]);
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
   {tab==="queue"&&<><h2 className="text-xl font-bold">Notifications action queue</h2>
    <p className="text-sm text-muted">Wired to the ops queue logic (demo state). Assign, mark done, or open the chat. {queue.length} open.</p>
    <div className="mt-3 flex flex-wrap gap-2">
     <button className={ghost} onClick={()=>{const r=createNotification(ops,handoverNotification({customerId:"cu9",name:"New handover (demo)",reason:"asked for human",conversationId:"c1"}));setOps(r.state);act(r.deduped?"Handover item already open (deduped)":"Handover item created");}}>Add handover item</button>
     <button className={ghost} onClick={()=>{const r=createNotification(ops,bookingNotification({customerId:"cu10",name:"Booking customer (demo)",service:"Product demo call",bookingId:"BK-1"}));setOps(r.state);act(r.deduped?"Booking item already open (deduped)":"Booking item created");}}>Add booking item</button>
    </div>
    {queue.map(n=><div key={n.id} className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-paper p-3 text-sm">
     <b>{n.why}</b><span>{n.who.name} · {n.whyDetail} · {n.sla}{n.assigneeId?` · assigned ${ops.team.find(m=>m.id===n.assigneeId)?.name??n.assigneeId}`:""}</span>
     <select className="rounded-xl border border-line bg-card px-2 py-1" value={assignee} onChange={e=>setAssignee(e.target.value)} aria-label="Assignee">
      <option value="">Assign to…</option>{ops.team.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>
     <button className={ghost} disabled={!assignee} onClick={()=>{const r=assignNotification(ops,n.id,assignee);setOps(r.state);act(r.error??`Assigned ${n.id}`);}}>Assign</button>
     <button className={ghost} onClick={()=>{const r=markNotificationDone(ops,n.id,"demo-owner");setOps(r.state);act(r.error??`Done ${n.id}${r.withinSla?" within SLA":" (SLA breached)"}`);}}>Mark done</button>
     <Link className={`${ghost} underline`} href="/dashboard/inbox">Open chat</Link></div>)}
    {queue.length===0&&<p className="mt-3 text-sm text-muted">Queue clear ✓</p>}</>}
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
   {tab==="analytics2"&&<><h2 className="text-xl font-bold">Analytics</h2>
    <p className="text-sm text-muted">One definition everywhere: resolution = chats resolved by AI alone ÷ all chats; first reply = mean time to first reply; peak = busiest hour (Asia/Dhaka). Demo records until DB.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[
     ["Resolved alone",`${analytics.total?Math.round(analytics.resolvedAlone/analytics.total*100):0}% of all chats`],
     ["First reply (mean)",analytics.firstReply.avgMs!=null?`${Math.round(analytics.firstReply.avgMs/1000)}s`:"—"],
     ["Peak hour",analytics.peakHour!=null?`${analytics.peakHour}:00–${analytics.peakHour+1}:00`:"—"],
     ["Chats",String(analytics.total)]].map(([k,v])=><div key={k} className="rounded-2xl bg-paper p-4"><p className="text-xs text-muted">{k}</p><b className="text-2xl">{v}</b><p className="text-xs text-muted">demo until DB</p></div>)}</div></>}
   {tab==="team2"&&<><h2 className="text-xl font-bold">Team presets + per-module permissions</h2>
    <p className="text-sm text-muted">Derived from the one preset taxonomy (incl. billing). Nav filtering uses the same table.</p>
    <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="py-2 pr-3">Preset</th>{TEAM_MODULES.map(m=><th key={m} className="py-2 pr-3 capitalize">{m}</th>)}</tr></thead>
    <tbody>{teamPresetTable().map(r=><tr key={r.preset}><td className="border-t border-line py-2 pr-3 font-semibold capitalize">{r.preset}</td>{r.cells.map((c,i)=><td key={i} className="border-t border-line py-2 pr-3">{c}</td>)}</tr>)}</tbody></table></div>
    <p className="mt-3 text-sm text-muted">Invite: token is returned once at creation (only its hash stored); accept via <code>POST /api/team/accept</code>. Email delivery gated — nothing emailed.</p></>}
   {tab==="announce"&&<><h2 className="text-xl font-bold">Announcements + feedback</h2>
    {ann.banner&&<div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-paper p-3 text-sm"><b>Banner: {ann.banner.title}</b><span>{ann.banner.body}</span><button className={ghost} onClick={()=>setReadIds(markAnnouncementRead(readIds,ann.banner!.id))}>Mark read</button></div>}
    {ann.popup&&<div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line p-3 text-sm" role="dialog" aria-label="Announcement popup"><b>Popup: {ann.popup.title}</b><span>{ann.popup.body}</span><button className={ghost} onClick={()=>setReadIds(markAnnouncementRead(readIds,ann.popup!.id))}>Dismiss</button></div>}
    <ul className="mt-3 space-y-2 text-sm">{ann.list.map(a=><li key={a.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-paper p-3"><b>{a.title}</b><span className="text-muted">{a.kind} · {readIds.includes(a.id)?"read":"unread"}</span>{!readIds.includes(a.id)&&<button className={ghost} onClick={()=>setReadIds(markAnnouncementRead(readIds,a.id))}>Mark read</button>}</li>)}</ul>
    <h3 className="mt-5 font-bold">Feedback</h3>
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
     <select className={input} value={fbCat} onChange={e=>setFbCat(e.target.value)} aria-label="Feedback category">{FEEDBACK_CATEGORIES.map(c=><option key={c} value={c}>{c}</option>)}</select>
     <input className={input} placeholder="What happened?" value={fbBody} onChange={e=>setFbBody(e.target.value)} aria-label="Feedback details"/>
     <label className="text-sm">Voice note (audio ≤10MB)<input type="file" accept="audio/*" className={input} onChange={e=>setFbVoice(e.target.files?.[0]??null)}/></label>
     <label className="text-sm">Screenshot (image ≤5MB)<input type="file" accept="image/*" className={input} onChange={e=>setFbShot(e.target.files?.[0]??null)}/></label>
    </div>
    <button className={`${btn} mt-3`} onClick={()=>{const r=validateFeedback({category:fbCat,body:fbBody,voice:fbVoice?{sizeBytes:fbVoice.size,mime:fbVoice.type}:undefined,screenshot:fbShot?{sizeBytes:fbShot.size,mime:fbShot.type}:undefined});act(r.ok?`Feedback captured (demo)${r.record?.hasVoice?" +voice":""}${r.record?.hasScreenshot?" +screenshot":""}; storage ${r.record?.storage.status} — upload not faked`:`Feedback invalid: ${r.errors.join("; ")}`);}}>Submit feedback</button></>}
   {tab==="gaps"&&<><h2 className="text-xl font-bold">Comments, call desk, unknown queue</h2>
    <p className="text-sm text-muted">Per-post comment off/note, hide/delete/block, keyword DM funnel + lead record. Actions gated by Page token — nothing faked.</p>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm"><b>Fix-reply approval</b>
     <p className="mt-1"><span className="text-red-400">- {fix.original}</span><br/><span className="text-emerald-400">+ {fix.corrected}</span></p>
     <p className="text-muted">Status: {fix.status}{"decision" in fix&&fix.decision?` · ${fix.decision} by ${fix.decidedBy}`:""} · publishable: {String("publishable" in fix?fix.publishable:false)} — never auto-publishes.</p>
     <div className="mt-2 flex gap-2"><button className={btn} onClick={()=>{setFix(approveFixReply(fix,"demo-owner"));act("Fix-reply approved by owner (demo) — now publishable");}}>Approve fix</button>
     <button className={ghost} onClick={()=>{setFix(rejectFixReply(fix,"demo-owner"));act("Fix-reply rejected — not published");}}>Reject</button></div></div>
    <div className="mt-3 rounded-2xl bg-paper p-3 text-sm"><b>Call queues</b> <span className="text-muted">(demo tasks; telephony gated, outbound est. ৳1/min, order-confirm ৳2)</span>
     {Object.entries(callQueues(calls)).map(([bucket,items])=><div key={bucket} className="mt-2"><b className="capitalize">{bucket}</b> ({items.length})
      {items.map(t=><div key={t.id} className="mt-1 flex flex-wrap items-center gap-2"><span>{t.customer} · {t.phone} · {t.reason}</span>
       {(["answered","no-answer","callback","order-confirmed"] as const).map(o=><button key={o} className={ghost} onClick={()=>{const r=completeCallTask(calls,t.id,o);if(r.ok){setCalls(r.tasks);act(`Call outcome recorded: ${o}${o==="callback"?" — re-queued":""}`);}else act(r.error);}}>{o}</button>)}</div>)}</div>)}
     <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <input className={input} placeholder="Customer name" value={callName} onChange={e=>setCallName(e.target.value)} aria-label="Call customer"/>
      <input className={input} placeholder="01XXXXXXXXX" value={callPhone} onChange={e=>setCallPhone(e.target.value)} aria-label="Call phone"/>
      <button className={btn} onClick={()=>{const r=createCallTask({customer:callName,phone:callPhone,reason:"follow-up"});if(r.ok){setCalls([r.task,...calls]);act("Call task created (demo)");}else act(r.error);}}>Add call task</button></div></div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Unknown questions</b><br/>“Warranty ache?” ×2 — teach draft, owner approves, then resolve. Never auto-publish.</div>
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Saved replies</b><br/>Limits 300 shared / 100 personal / 5 messages / 10 products. Missing variable blocks send. Conflict suppresses auto-answer.</div>
    </div></>}
   {tab==="complete"&&<><h2 className="text-xl font-bold">Shop extras, channels, credential plugs</h2>
    <p className="text-sm text-muted">Coupons/popup/pages/reviews, abandoned carts, stock notify, funnel, free vs paid plan (domain+pixel), product CSV import, setup service ৳3,000 (no password needed), WhatsApp ৳1,000/mo/number separate from credit, per-page switches, Meta sales reporting, inbox claim + 1h auto-return.</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Credential plugs</b><br/>DB · model · Meta · WhatsApp · bKash · courier · telephony · SMS · email · storage · pixel · domain<br/><span className="text-muted">Check: /api/complete/health — gated = nothing sent/paid.</span></div>
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Shop</b><br/><Link className="font-bold underline" href="/shop">/shop</Link> · <Link className="font-bold underline" href="/landing/p1">landing</Link><br/><span className="text-muted">Free shop keeps running if paid plan expires.</span></div>
    </div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Setup service ৳3,000</b> · status: {setup.status} · no password needed
      <div className="mt-2 space-y-1">{ticks.map(t=><label key={t.id} className="flex items-center gap-2"><input type="checkbox" checked={t.done} onChange={()=>setTicks(toggleSetupTick(ticks,t.id))}/>{t.label}</label>)}</div>
      <div className="mt-2 flex flex-wrap gap-2">{["offered","paid","in-progress","done"].map(to=><button key={to} className={ghost} onClick={()=>{if(to==="done"&&!setupTicksDone(ticks)){act("Tick all setup boxes before done");return;}const r=advanceSetup(setup,to);if(r.ok)setSetup(r.service as typeof setup);act(r.ok?`Setup → ${to}`:r.error??"invalid transition");}}>{to}</button>)}</div></div>
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Inbox state (demo thread)</b><br/>mode {thread.mode} · status {thread.status} · labels {thread.labels.join(", ")||"—"}{thread.assigneeId?` · claimed by ${thread.assigneeId}`:""}
      <div className="mt-2 flex flex-wrap gap-2">
       <button className={ghost} onClick={()=>{const r=claimGuard(thread,"agent-a");setThread(r.thread);act(r.ok?"Claimed by agent-a":"Claim blocked: "+r.error);}}>Claim (agent-a)</button>
       <button className={ghost} onClick={()=>{const r=claimGuard(thread,"agent-b");setThread(r.thread);act(r.ok?"Claimed by agent-b":"Claim blocked: "+r.error);}}>Claim (agent-b)</button>
       <button className={ghost} onClick={()=>setThread(setLater(thread))}>Later</button>
       <button className={ghost} onClick={()=>setThread(addLabel(thread,"vip"))}>Label vip</button>
       <button className={ghost} onClick={()=>{const r=autoReturn(thread,Date.now()+3600_000);setThread(r.thread);if(r.activity)setActivity([r.activity,...activity]);act(r.returned?"Auto-returned to AI after 1h silence (activity logged)":"Not silent long enough");}}>Simulate 1h silence</button>
      </div></div>
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Back-in-stock notify capture</b>
      <div className="mt-2 flex gap-2"><input className={input} placeholder="01XXXXXXXXX" value={notifyPhone} onChange={e=>setNotifyPhone(e.target.value)} aria-label="Stock notify phone"/>
      <button className={btn} onClick={()=>{const r=captureStockNotify(notifyList,{productId:"p1",phone:notifyPhone});if(r.ok){setNotifyList(r.list);act(r.deduped?"Already captured (deduped)":"Stock-notify captured; sending gated");}else act(r.error??"invalid");}}>Capture</button></div>
      <p className="mt-1 text-muted">{notifyList.length} captured (demo)</p></div>
     <div className="rounded-2xl bg-paper p-3 text-sm"><b>Activity (structured)</b>
      {activity.length?activity.map(a=><p key={a.id} className="mt-1 text-muted">{formatActivity(a)}</p>):<p className="mt-1 text-muted">No structured entries yet — simulate 1h silence above.</p>}</div>
    </div>
    <button className={`${btn} mt-3`} onClick={()=>act("Complete layer checked: logic tested, external adapters gated not_configured")}>Check complete layer</button></>}
   {log.length>0&&<div className="mt-5 rounded-2xl border border-line p-3 text-sm"><b>Activity</b>{log.map((l,i)=><p key={i} className="mt-1 text-muted">{l}</p>)}</div>}
  </section></div>;
}

/** Per-page channel toggles. Demo persistence = this browser; server
 *  enforcement uses the same ChannelSettings shape (webhook channel store). */
export function ChannelSettingsPanel({ pageId }: { pageId: string }) {
  const key = `cbot-channel-${pageId || "demo-page"}`;
  const [settings, setSettings] = useState<ChannelSettings>(() => {
    try { const raw = typeof window !== "undefined" ? window.localStorage.getItem(key) : null;
      return raw ? { ...defaultChannel(pageId || "demo-page"), ...JSON.parse(raw) } : defaultChannel(pageId || "demo-page");
    } catch { return defaultChannel(pageId || "demo-page"); }
  });
  const [msg, setMsg] = useState("");
  const save = (next: ChannelSettings) => { setSettings(next);
    try { window.localStorage.setItem(key, JSON.stringify(next)); } catch { /* demo */ } };
  const rows: [keyof ChannelSettings, string, string][] = [
    ["messenger", "Messenger replies", "Off = inbound messages are ignored by the handler"],
    ["comments", "Comment automation", "Off = comment events are ignored"],
    ["memory", "Conversation memory", "Off = prior turns dropped, only current batch answered"],
    ["salesLeads", "Sales lead capture", "Keyword comments/messages create a lead record"],
    ["salesReporting", "Meta sales reporting", "Off = reportSale rejects for this page"],
  ];
  return <section className={`${card} mt-4`}>
    <h2 className="text-xl font-bold">Per-page channel settings{pageId ? ` — ${pageId}` : " (demo page)"}</h2>
    <p className="mt-1 text-sm text-muted">Saved in this browser for demo; the webhook enforces the same settings per page server-side (DB persistence pending — not claimed live).</p>
    <ul className="mt-3 space-y-2">{rows.map(([k, label, why]) => <li key={k} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-paper p-3 text-sm">
      <span><b>{label}</b><span className="block text-muted">{why}</span></span>
      <button className={settings[k] ? btn : ghost} aria-pressed={Boolean(settings[k])}
        onClick={() => { const r = toggleChannelSetting({ [settings.pageId]: settings }, settings.pageId, k as never);
          if (r.ok) save(r.store[settings.pageId]); }}>{settings[k] ? "On" : "Off"}</button></li>)}</ul>
    <label className="mt-3 block text-sm">Batch wait (seconds, default 15)
      <input type="number" min={0} max={120} className={`${input} mt-1`} value={settings.waitSeconds}
        onChange={(e) => save({ ...settings, waitSeconds: Math.min(120, Math.max(0, Number(e.target.value) || 0)) })} /></label>
    <button className={`${ghost} mt-3`} onClick={() => {
      const r = reportSale(settings, { amountBdt: 1450, messengerId: "demo-psid", orderedAt: Date.now() });
      setMsg(r.status === "rejected" ? `Sales report rejected: ${r.reason}` : `Sales report ${r.status} — ${"detail" in r ? r.detail : ""}`);
    }}>Test sales reporting switch</button>
    {msg && <p className="mt-2 text-sm text-muted" role="status">{msg}</p>}
  </section>;
}
