// Completion layer vs AiPraktor report: pure logic + gated adapters.
// No external send/pay/call ever happens here; adapters return not_configured
// until credentials exist. Money totals computed in code, capped.
const clean=(v?:string)=>(v??"").trim();
// Pure SHA-256 (client-safe: this module is imported by Shell/OpsPage).
export function sha256Bytes(bytes:Uint8Array):Uint8Array{
 const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
 const H=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
 const bitLen=bytes.length*8;
 const padded=new Uint8Array(Math.ceil((bytes.length+9)/64)*64);padded.set(bytes);padded[bytes.length]=0x80;
 const dv=new DataView(padded.buffer);dv.setUint32(padded.length-4,bitLen>>>0);dv.setUint32(padded.length-8,Math.floor(bitLen/2**32));
 const rr=(x:number,n:number)=>(x>>>n)|(x<<(32-n));
 for(let off=0;off<padded.length;off+=64){const w=new Uint32Array(64);
  for(let i=0;i<16;i++)w[i]=dv.getUint32(off+i*4);
  for(let i=16;i<64;i++){const s0=rr(w[i-15],7)^rr(w[i-15],18)^(w[i-15]>>>3);const s1=rr(w[i-2],17)^rr(w[i-2],19)^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)>>>0;}
  let[a,b,c,d,e,f,g,h]=H;
  for(let i=0;i<64;i++){const S1=rr(e,6)^rr(e,11)^rr(e,25);const ch=(e&f)^(~e&g);const t1=(h+S1+ch+K[i]+w[i])>>>0;
   const S0=rr(a,2)^rr(a,13)^rr(a,22);const maj=(a&b)^(a&c)^(b&c);const t2=(S0+maj)>>>0;
   h=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}
  [a,b,c,d,e,f,g,h].forEach((v,i)=>H[i]=(H[i]+v)>>>0);}
 const out=new Uint8Array(32);H.forEach((x,i)=>new DataView(out.buffer).setUint32(i*4,x));return out;}
export const sha256=(s:string)=>[...sha256Bytes(new TextEncoder().encode(s))].map(x=>x.toString(16).padStart(2,"0")).join("");
export function hmacSha256(secret:string,msg:string):string{
 let key:Uint8Array=new TextEncoder().encode(secret);if(key.length>64)key=sha256Bytes(key);
 const pad=new Uint8Array(64);pad.set(key);
 const inner=new Uint8Array(64+new TextEncoder().encode(msg).length);
 inner.set(pad.map(x=>x^0x36));inner.set(new TextEncoder().encode(msg),64);
 const outer=new Uint8Array(96);outer.set(pad.map(x=>x^0x5c));outer.set(sha256Bytes(inner),64);
 return[...sha256Bytes(outer)].map(x=>x.toString(16).padStart(2,"0")).join("");}
const randomHex=(n:number)=>{const a=new Uint8Array(n);globalThis.crypto.getRandomValues(a);return[...a].map(x=>x.toString(16).padStart(2,"0")).join("");};

// ---- credential plugs / adapters ----
export type Plug={id:string;label:string;env:string[];configured:boolean;unlocks:string};
export function credentialPlugs(env:Record<string,string|undefined>=process.env):Plug[]{
 const has=(...ks:string[])=>ks.every(k=>!!env[k]?.trim());
 return [
  {id:"db",label:"PostgreSQL (Supabase)",env:["DATABASE_URL"],configured:has("DATABASE_URL"),unlocks:"persistence, auth, orders, ledger"},
  {id:"model",label:"AI model provider",env:["MODEL_PROVIDER","MODEL_NAME","MODEL_PROVIDER_API_KEY"],configured:has("MODEL_PROVIDER","MODEL_NAME","MODEL_PROVIDER_API_KEY"),unlocks:"real replies, rewrite, copilot, voice"},
  {id:"meta",label:"Meta Page",env:["META_PAGE_ID","PAGE_ACCESS_TOKEN","META_APP_SECRET","META_WEBHOOK_VERIFY_TOKEN"],configured:has("META_PAGE_ID","PAGE_ACCESS_TOKEN","META_APP_SECRET","META_WEBHOOK_VERIFY_TOKEN"),unlocks:"Messenger/comments send, sales reporting"},
  {id:"whatsapp",label:"WhatsApp Cloud API",env:["WHATSAPP_PHONE_NUMBER_ID","WHATSAPP_ACCESS_TOKEN"],configured:has("WHATSAPP_PHONE_NUMBER_ID","WHATSAPP_ACCESS_TOKEN"),unlocks:"WhatsApp send/templates"},
  {id:"bkash",label:"bKash merchant API",env:["BKASH_APP_KEY","BKASH_APP_SECRET","BKASH_MERCHANT_USERNAME","BKASH_MERCHANT_PASSWORD"],configured:has("BKASH_APP_KEY","BKASH_APP_SECRET","BKASH_MERCHANT_USERNAME","BKASH_MERCHANT_PASSWORD"),unlocks:"top-up/payment-link settlement"},
  {id:"courier",label:"Courier (Steadfast/Pathao)",env:["STEADFAST_API_KEY","STEADFAST_SECRET_KEY"],configured:has("STEADFAST_API_KEY","STEADFAST_SECRET_KEY"),unlocks:"parcel booking/tracking"},
  {id:"telephony",label:"Telephony / Call Desk",env:["CALL_PROVIDER_NAME","CALL_PROVIDER_API_KEY","CALL_FROM_NUMBER"],configured:has("CALL_PROVIDER_NAME","CALL_PROVIDER_API_KEY","CALL_FROM_NUMBER"),unlocks:"outbound calls, recordings, transcripts"},
  {id:"sms",label:"SMS provider",env:["SMS_API_KEY","SMS_SENDER_ID"],configured:has("SMS_API_KEY","SMS_SENDER_ID"),unlocks:"OTP/reminders"},
  {id:"email",label:"Email (SMTP)",env:["SMTP_HOST","SMTP_USER","SMTP_PASS"],configured:has("SMTP_HOST","SMTP_USER","SMTP_PASS"),unlocks:"invites, low-balance, receipts"},
  {id:"storage",label:"Object storage",env:["STORAGE_BUCKET","STORAGE_ACCESS_KEY_ID","STORAGE_SECRET_ACCESS_KEY"],configured:has("STORAGE_BUCKET","STORAGE_ACCESS_KEY_ID","STORAGE_SECRET_ACCESS_KEY"),unlocks:"photos, voice, screenshots, recordings"},
  {id:"pixel",label:"Meta Pixel + Conversions API",env:["META_PIXEL_ID","META_CAPI_TOKEN"],configured:has("META_PIXEL_ID","META_CAPI_TOKEN"),unlocks:"shop ad tracking (paid plan)"},
  {id:"domain",label:"Custom shop domain",env:["SHOP_CUSTOM_DOMAIN"],configured:has("SHOP_CUSTOM_DOMAIN"),unlocks:"own-domain shop (paid plan)"},
 ];}
export type AdapterResult={status:"not_configured"|"queued";plug:string;detail:string;sent:false};
export const gatedAdapter=(plug:string,env:Record<string,string|undefined>=process.env):AdapterResult=>{
 const p=credentialPlugs(env).find(x=>x.id===plug);
 return p?.configured?{status:"queued",plug,detail:`${p.label} configured; live call happens in provider worker, not demo.`,sent:false}
 :{status:"not_configured",plug,detail:`Set ${p?.env.join(", ")} to unlock ${p?.unlocks}. Nothing sent.`,sent:false};};

// ---- channel settings / Meta sales reporting ----
export type ChannelSettings={pageId:string;messenger:boolean;comments:boolean;memory:boolean;salesLeads:boolean;waitSeconds:number;salesReporting:boolean};
export const defaultChannel=(pageId:string):ChannelSettings=>({pageId,messenger:true,comments:true,memory:true,salesLeads:false,waitSeconds:15,salesReporting:true});
export function validateChannel(c:ChannelSettings){const e:string[]=[];if(!clean(c.pageId))e.push("pageId required");
 if(c.waitSeconds<0||c.waitSeconds>120)e.push("waitSeconds 0-120");return{ok:!e.length,errors:e};}
/** Meta sales reporting: amount + Messenger ID only, reject >7 days. */
export function salesReport(input:{amountBdt:number;messengerId:string;orderedAt:number},now=Date.now(),env:Record<string,string|undefined>=process.env){
 if(input.orderedAt>now+5*60_000)return{status:"rejected" as const,reason:"orderedAt is in the future"};
 if(now-input.orderedAt>7*86400_000)return{status:"rejected" as const,reason:"older than 7 days"};
 if(!(input.amountBdt>0)||!clean(input.messengerId))return{status:"rejected" as const,reason:"amount + messengerId required"};
 return{...gatedAdapter("meta",env),payload:{amountBdt:Math.round(input.amountBdt),messengerId:clean(input.messengerId)}};}
export const whatsappMode=(mode:"official"|"qr")=>mode==="official"
 ?{risk:"low",cost:"Meta per-message; 1000 free/mo, promo ~৳10; plus ৳1000/mo/number service",banRisk:false}
 :{risk:"high",cost:"unofficial linked-device; number can be banned",banRisk:true};

// ---- inbox claim / auto-return / labels / filters ----
export type InboxThread={id:string;status:"waiting"|"unread"|"open"|"done"|"later";mode:"ai"|"human";assigneeId?:string;claimedAt?:number;lastCustomerAt:number;lastActivityAt?:number;labels:string[]};
/** Claim guard: another agent's live claim (<1h silence) cannot be stolen. */
export function claimGuard(t:InboxThread,agentId:string,now=Date.now()){
 if(!clean(agentId))return{ok:false,error:"agentId required",thread:t};
 if(t.mode==="human"&&t.assigneeId&&t.assigneeId!==agentId&&!autoReturn(t,now).returned)
  return{ok:false,error:`already claimed by ${t.assigneeId}`,thread:t};
 return{ok:true,thread:{...t,mode:"human" as const,assigneeId:agentId,claimedAt:now,lastActivityAt:now,status:"open" as const}};}
export const claimThread=(t:InboxThread,agentId:string,now=Date.now()):InboxThread=>claimGuard(t,agentId,now).thread;
export const backToAi=(t:InboxThread):InboxThread=>({...t,mode:"ai",assigneeId:undefined,claimedAt:undefined});
/** 1h silence auto-return to AI; assign also silences AI 1h. */
export function autoReturn(t:InboxThread,now=Date.now(),silenceMs=3600_000){
 const last=Math.max(t.claimedAt??0,t.lastCustomerAt??0,t.lastActivityAt??0);
 const returned=t.mode==="human"&&t.claimedAt!=null&&now-last>=silenceMs;
 return returned?{thread:backToAi(t),returned:true,activity:activityEntry({actor:"system",action:"inbox.auto_return",target:t.id,detail:"1h silence — returned to AI",at:now})}
  :{thread:t,returned:false,activity:undefined};}
export const inboxFilter=(ts:InboxThread[],f:InboxThread["status"]|"all")=>f==="all"?ts:ts.filter(t=>t.status===f);
export const setLabels=(t:InboxThread,labels:string[]):InboxThread=>({...t,labels:[...new Set(labels.map(clean).filter(Boolean))].slice(0,10)});

// ---- debounce / batching ----
export function debounceBatch<T extends{at:number}>(msgs:T[],waitMs=15000,now=Date.now()){
 const due=msgs.length&&now-msgs[msgs.length-1].at>=waitMs;
 return{due:!!due,waitRemainingMs:msgs.length?Math.max(0,waitMs-(now-msgs[msgs.length-1].at)):0,batch:due?msgs:[]};}

// ---- shop: config, coupons, popup, pages, reviews, carts, stock, results, plan ----
export type Coupon={code:string;kind:"percent"|"flat"|"free-delivery";value:number;active:boolean;expiresAt?:number;minSubtotalBdt?:number};
export function applyCoupon(subtotal:number,delivery:number,c?:Coupon,now=Date.now()){
 if(!c||!c.active||(c.expiresAt&&c.expiresAt<now)||subtotal<(c.minSubtotalBdt??0))return{discount:0,delivery,total:subtotal+delivery,applied:false};
 const discount=c.kind==="percent"?Math.min(subtotal,Math.round(subtotal*Math.min(100,Math.max(0,c.value))/100))
  :c.kind==="flat"?Math.min(subtotal,Math.max(0,c.value)):0;
 const del=c.kind==="free-delivery"?0:delivery;
 return{discount,delivery:del,total:Math.max(0,subtotal-discount+del),applied:true};}
export type ShopConfig={slug:string;open:boolean;look:"minimal"|"bold"|"warm";color:string;heroPhotos:string[];sections:string[];pages:{about:string;delivery:string;returns:string};popup?:{text:string;couponCode?:string;active:boolean};reviews:{name:string;text:string;approved:boolean}[]};
export function validateShop(s:ShopConfig){const e:string[]=[];
 if(!/^[a-z0-9-]{3,40}$/.test(s.slug))e.push("slug 3-40 lowercase/dash");
 if(s.heroPhotos.length>5)e.push("max 5 hero photos");
 if(s.heroPhotos.some(u=>!u.startsWith("https://")))e.push("hero photos must be https");
 if(!/^#[0-9a-f]{6}$/i.test(s.color))e.push("color #rrggbb");
 return{ok:!e.length,errors:e,address:`${s.slug}.cbot.shop`,closedMessage:s.open?null:"Shop will be back soon"};}
export const approvedReviews=(s:ShopConfig)=>s.reviews.filter(r=>r.approved);
export type AbandonedCart={id:string;phone:string;amountBdt:number;at:number;contacted?:boolean};
export const abandonedCarts=(c:AbandonedCart[],now=Date.now())=>c.filter(x=>!x.contacted&&now-x.at>3600_000).sort((a,b)=>b.amountBdt-a.amountBdt);
export type StockNotify={productId:string;phone:string;at:number;notified?:boolean};
export const stockNotifyDue=(n:StockNotify[],stock:Record<string,number>)=>n.filter(x=>!x.notified&&(stock[x.productId]??0)>0);
export function shopFunnel(e:{visitors:number;viewed:number;cart:number;ordering:number;ordered:number;ownVisits:number}){
 const v=Math.max(0,e.visitors-e.ownVisits);const pct=(n:number)=>v?Math.round(n/v*1000)/10:0;
 return{visitors:v,viewedPct:pct(e.viewed),cartPct:pct(e.cart),orderingPct:pct(e.ordering),orderedPct:pct(e.ordered)};}
export function shopPlan(input:{paidUntil?:number},now=Date.now()){
 const active=!!input.paidUntil&&input.paidUntil>now;const days=input.paidUntil?Math.ceil((input.paidUntil-now)/86400_000):0;
 return{plan:active?"paid":"free",priceBdt:1000,yearlyBdt:10000,domain:active,pixel:active,freeShopKeepsRunning:true,
  warn:days===7||days===2?`${days} days left`:null,expiryEffect:"tracking off + domain shop closes; free-address shop keeps running, nothing deleted"};}

// ---- product import / Woo sync gated ----
export function parseProductCsv(csv:string){
 const lines=csv.trim().split(/\r?\n/).filter(Boolean);if(lines.length<2)return{products:[],errors:["header + rows required"]};
 const head=lines[0].split(",").map(h=>h.trim().toLowerCase());const need=["sku","name","price"];
 const errors=need.filter(n=>!head.includes(n)).map(n=>`missing column ${n}`);if(errors.length)return{products:[],errors};
 const products=lines.slice(1,501).map((l,i)=>{const c=l.split(",").map(x=>x.trim());
  const get=(k:string)=>c[head.indexOf(k)]??"";const price=Number(get("price"));
  return{row:i+2,sku:get("sku"),name:get("name"),priceBdt:price,stock:Number(get("stock")||0),
   error:!get("sku")||!get("name")||!(price>0)?"sku/name/positive price required":undefined};});
 return{products,errors:products.filter(p=>p.error).map(p=>`row ${p.row}: ${p.error}`)};}
export const wooSync=(env:Record<string,string|undefined>=process.env)=>gatedAdapter("db",env).status==="queued"
 ?{status:"queued" as const,detail:"WooCommerce sync needs store URL + consumer key/secret in provider worker.",sent:false}
 :gatedAdapter("db",env);

// ---- setup service ----
export type SetupService={status:"requested"|"offered"|"paid"|"in-progress"|"done";feeBdt:number;needsPassword:false};
export const setupService=(status:SetupService["status"]="requested"):SetupService=>({status,feeBdt:3000,needsPassword:false});

// ---- WhatsApp billing / statement / ledger ----
export function whatsappBilling(numbers:number,months:number,renewalDay=1){
 const monthly=1000*Math.max(0,numbers);return{monthlyBdt:monthly,totalBdt:monthly*Math.max(0,months),
  separateFromCredit:true,freeCreditPays:false,renewalDay,reminderDaysBefore:3,proratedToOneRenewal:true};}
export type UsageLine={at:number;customerId:string;type:string;credits:number;teamAi?:boolean};
export function usageStatement(lines:UsageLine[],from:number,to:number){
 const rows=lines.filter(l=>l.at>=from&&l.at<=to);
 const byDay=new Map<string,{customers:Set<string>;replies:number;taka:number}>();
 for(const l of rows){const d=new Date(l.at).toISOString().slice(0,10);
  const r=byDay.get(d)??{customers:new Set(),replies:0,taka:0};r.customers.add(l.customerId);r.replies++;r.taka+=l.credits;byDay.set(d,r);}
 return{days:[...byDay].map(([date,r])=>({date,customers:r.customers.size,replies:r.replies,taka:r.taka})),
  totalTaka:rows.reduce((a,l)=>a+l.credits,0),teamAiTaka:rows.filter(l=>l.teamAi).reduce((a,l)=>a+l.credits,0),
  history:rows.map(l=>({at:l.at,customerId:l.customerId,type:l.type,taka:l.credits}))};}
export const creditStop=(balance:number)=>({agentReplies:balance>0,dashboard:true,inbox:true,orders:true,shop:true,teamManual:true});

// ---- analytics detail ----
export function analyticsDetail(m:{messages:number;agentReplies:number;teamReplies:number;resolvedAlone:number;chats:number;firstReplySecs:number[];hours:number[]}){
 const peak=m.hours.some(h=>h>0)?m.hours.indexOf(Math.max(...m.hours)):null;
 return{definition:"Resolution = chats resolved by AI alone ÷ all chats. First reply = mean seconds to first reply. Peak = busiest hour (0-23).",
  resolutionPct:m.chats?Math.round(m.resolvedAlone/m.chats*100):0,
  avgFirstReplySec:m.firstReplySecs.length?Math.round(m.firstReplySecs.reduce((a,b)=>a+b,0)/m.firstReplySecs.length):0,
  peakHour:peak,agentSharePct:(m.agentReplies+m.teamReplies)?Math.round(m.agentReplies/(m.agentReplies+m.teamReplies)*100):0};}

// ---- agent desk health / instruction rollback ----
export function answerHealth(checks:{grounded:boolean;priceCorrect:boolean;disclosed:boolean;handoverWorks:boolean}[]){
 const score=checks.length?Math.round(checks.reduce((a,c)=>a+Object.values(c).filter(Boolean).length,0)/(checks.length*4)*100):0;
 return{score,healthy:score>=80,blockers:score>=80?[]:["review failing checks before publish"]};}
export function rollbackInstruction<T extends{version:number;status:string}>(versions:T[],toVersion:number){
 const target=versions.find(v=>v.version===toVersion);if(!target)return{ok:false,error:"version not found",versions};
 return{ok:true,versions:versions.map(v=>({...v,status:v.version===toVersion?"published":"archived"}))};}

// ---- call recording/transcript gated, outcomes ----
export const callOutcome=(o:"answered"|"no-answer"|"busy"|"callback"|"order-confirmed",env:Record<string,string|undefined>=process.env)=>({
 outcome:o,recording:gatedAdapter("telephony",env),transcript:gatedAdapter("model",env),
 note:"own-phone calls are not recorded; recordings need telephony provider + consent"} as const);

// ---- inventory COGS/profit ----
export function profitReport(sales:{qty:number;priceBdt:number;unitCostBdt:number}[],expensesBdt:number,deliveryCollected=0,deliveryCost=0){
 const revenue=sales.reduce((a,s)=>a+s.qty*s.priceBdt,0),cogs=sales.reduce((a,s)=>a+s.qty*s.unitCostBdt,0);
 return{revenueBdt:revenue,cogsBdt:cogs,grossBdt:revenue-cogs,netBdt:revenue-cogs-expensesBdt+deliveryCollected-deliveryCost};}

// ---- broadcast cards, leads export, booking search/print ----
export type BroadcastCard={kind:"text"|"product"|"discount";text:string;productId?:string;offerCode?:string};
export const broadcastOfferHonored=(card:BroadcastCard,agentReply:string)=>
 card.kind!=="discount"||!card.offerCode||agentReply.toUpperCase().includes(card.offerCode.toUpperCase());
export function leadsExport<T extends{phone?:string;createdAt:number;stage:string;source?:string}>(leads:T[],o:{from:number;to:number;stage?:string;phoneOnly?:boolean}){
 const rows=leads.filter(l=>l.createdAt>=o.from&&l.createdAt<=o.to&&(!o.stage||l.stage===o.stage));
 return{count:rows.length,rows:o.phoneOnly?rows.map(r=>({phone:r.phone??""})):rows,
  csvSafePhone:(p:string)=>`"${p}"`};} // quoted so Excel keeps leading 0
export const bookingSearch=<T extends{name:string;phone:string;code:string}>(b:T[],q:string)=>
 b.filter(x=>[x.name,x.phone,x.code].some(v=>v.toLowerCase().includes(q.toLowerCase())));

// ---- knowledge file validation ----
export function knowledgeFile(name:string,sizeBytes:number){
 const okType=/\.(txt|md|csv|pdf|docx)$/i.test(name);
 return{ok:okType&&sizeBytes>0&&sizeBytes<=10*1024*1024,error:!okType?"txt/md/csv/pdf/docx only":sizeBytes>10*1024*1024?"max 10MB":undefined,
  indexingBillable:true};}

// ---- team invite (token hashed, email gated) ----
export function teamInvite(email:string,group:string,env:Record<string,string|undefined>=process.env){
 const token=randomHex(24);
 return{email:clean(email).toLowerCase(),group,token,tokenHash:sha256(token),expiresAt:Date.now()+7*86400_000,
  delivery:gatedAdapter("email",env),note:"member sets own password via link; token shown once to server caller only"};}
export const verifyInvite=(token:string,hash:string,expiresAt:number,now=Date.now())=>now<expiresAt&&sha256(token)===hash;

// ---- announcements unread / feedback attachments ----
export const unreadAnnouncements=<T extends{id:string;active:boolean}>(a:T[],readIds:string[])=>a.filter(x=>x.active&&!readIds.includes(x.id));
export function feedbackAttachment(kind:"voice"|"screenshot",sizeBytes:number,mime:string){
 const ok=kind==="voice"?/^audio\//.test(mime)&&sizeBytes<=10*1024*1024:/^image\//.test(mime)&&sizeBytes<=5*1024*1024;
 return{ok,storage:gatedAdapter("storage")};}

// ---- website chat embed domain allowlist ----
export function widgetDomainAllowed(origin:string,allowed:string[]){
 try{const h=new URL(origin).hostname;return allowed.some(a=>h===a||h.endsWith("."+a));}catch{return false;}}

// ---- Scope C: channel store, sales caller, activity, team, announcements,
// feedback, setup machine, inbox extras, notifications, inventory helpers ----

/** Per-page channel settings store (in-memory/demo until DB; same shape as
 *  Prisma Channel fields). Keyed by pageId — one page never leaks to another. */
export type ChannelStore = Record<string, ChannelSettings>;
export const createChannelStore = (pages: ChannelSettings[] = []): ChannelStore =>
  Object.fromEntries(pages.map((c) => [c.pageId, { ...c }]));
export const getChannelSettings = (store: ChannelStore, pageId: string): ChannelSettings =>
  store[pageId] ? { ...store[pageId] } : defaultChannel(pageId);
export function setChannelSettings(store: ChannelStore, next: ChannelSettings) {
  const v = validateChannel(next);
  if (!v.ok) return { ok: false, errors: v.errors, store };
  return { ok: true, errors: [] as string[], store: { ...store, [next.pageId]: { ...next } } };
}
export function toggleChannelSetting(store: ChannelStore, pageId: string,
  key: "messenger" | "comments" | "memory" | "salesLeads" | "salesReporting", value?: boolean) {
  const cur = getChannelSettings(store, pageId);
  return setChannelSettings(store, { ...cur, [key]: value ?? !cur[key] });
}
/** Caller helper: respects the per-page sales-reporting switch. */
export function reportSale(channel: ChannelSettings,
  input: { amountBdt: number; messengerId: string; orderedAt: number },
  now = Date.now(), env: Record<string, string | undefined> = process.env) {
  if (!channel.salesReporting)
    return { status: "rejected" as const, reason: `sales reporting is OFF for page ${channel.pageId}` };
  return salesReport(input, now, env);
}

// Structured activity entries (actor/action/target/detail), capped list.
export type ActivityEntry = { id: string; at: number; actor: string; action: string; target: string; detail: string };
let actSeq = 0;
export function activityEntry(input: { actor: string; action: string; target: string; detail: string; at?: number }): ActivityEntry {
  return { id: `act-${++actSeq}`, at: input.at ?? Date.now(),
    actor: clean(input.actor) || "system", action: clean(input.action), target: clean(input.target),
    detail: clean(input.detail).slice(0, 300) };
}
export const appendActivity = (list: ActivityEntry[], e: ActivityEntry, cap = 200) => [e, ...list].slice(0, cap);
export const formatActivity = (e: ActivityEntry) => `${e.actor} · ${e.action} · ${e.target} — ${e.detail}`;

// Inbox extras: later, labels, counts.
export const setLater = (t: InboxThread): InboxThread => ({ ...t, status: "later" });
export const reopenThread = (t: InboxThread): InboxThread => ({ ...t, status: "open" });
export const addLabel = (t: InboxThread, label: string) => setLabels(t, [...t.labels, label]);
export const removeLabel = (t: InboxThread, label: string) => setLabels(t, t.labels.filter((l) => l !== label));
export const inboxCounts = (ts: InboxThread[]) => ({
  waiting: ts.filter((t) => t.status === "waiting").length,
  unread: ts.filter((t) => t.status === "unread").length,
  open: ts.filter((t) => t.status === "open").length,
  later: ts.filter((t) => t.status === "later").length,
  done: ts.filter((t) => t.status === "done").length,
  human: ts.filter((t) => t.mode === "human").length,
});

// Notification item creation helpers (shape matches ops2 createNotification).
export const handoverNotification = (i: { customerId: string; name: string; phone?: string; reason: string; conversationId?: string }) => ({
  customerId: i.customerId, name: i.name, phone: i.phone, why: "human-requested" as const,
  whyDetail: `Handover: ${clean(i.reason) || "human requested"}`, conversationId: i.conversationId, priority: "high" as const,
});
export const bookingNotification = (i: { customerId: string; name: string; phone?: string; service: string; bookingId?: string }) => ({
  customerId: i.customerId, name: i.name, phone: i.phone, why: "booking" as const,
  whyDetail: `Booking needs confirmation: ${clean(i.service)}`, refId: i.bookingId, priority: "normal" as const,
});
export const openNotificationCount = (items: { status: string }[]) => items.filter((n) => n.status === "open").length;

// Team presets: one taxonomy incl. billing; Ops table + nav filter derive from it.
export const TEAM_MODULES = ["inbox", "orders", "notifications", "calls", "inventory", "analytics", "announcements", "billing", "settings"] as const;
export type TeamModule = typeof TEAM_MODULES[number];
export type ModulePermission = "act" | "view" | "none";
const mp = (act: TeamModule[], view: TeamModule[] = []): Record<TeamModule, ModulePermission> =>
  Object.fromEntries(TEAM_MODULES.map((m) => [m, act.includes(m) ? "act" : view.includes(m) ? "view" : "none"])) as Record<TeamModule, ModulePermission>;
export const TEAM_PRESET_PERMISSIONS = {
  owner: mp([...TEAM_MODULES]),
  admin: mp(TEAM_MODULES.filter((m) => m !== "billing"), ["billing"]),
  manager: mp(["inbox", "orders", "notifications", "calls", "inventory", "analytics", "announcements"], ["billing"]),
  sales: mp(["inbox", "orders", "notifications", "calls"], ["analytics", "inventory"]),
  support: mp(["inbox", "notifications"], ["orders", "analytics"]),
  caller: mp(["calls", "notifications"], ["inbox", "orders"]),
  viewer: mp([], TEAM_MODULES.filter((m) => m !== "billing" && m !== "settings")),
} as const;
export type TeamPresetName = keyof typeof TEAM_PRESET_PERMISSIONS;
export const teamPresetTable = () => (Object.keys(TEAM_PRESET_PERMISSIONS) as TeamPresetName[]).map((preset) => ({
  preset, permissions: TEAM_PRESET_PERMISSIONS[preset],
  cells: TEAM_MODULES.map((m) => TEAM_PRESET_PERMISSIONS[preset][m] === "none" ? "—" : TEAM_PRESET_PERMISSIONS[preset][m]),
}));
export const canModule = (preset: TeamPresetName, m: TeamModule, need: "view" | "act" = "view") => {
  const p = TEAM_PRESET_PERMISSIONS[preset][m];
  return need === "act" ? p === "act" : p !== "none";
};
const NAV_MODULE: Record<string, TeamModule> = {
  Inbox: "inbox", Comments: "inbox", Orders: "orders", Notifications: "notifications",
  Operations: "notifications", Analytics: "analytics", Inventory: "inventory",
  Billing: "billing", "Credits + usage": "billing", "Team + calls": "calls",
  Channels: "settings", Developers: "settings", "Business profile": "settings", "Setup checklist": "settings",
};
/** Filter nav groups to what a preset may view. Unknown labels stay visible. */
export function navForPreset(groups: readonly { title: string; items: readonly (readonly string[])[] }[], preset: TeamPresetName) {
  return groups.map((g) => ({ title: g.title, items: g.items.filter(([label]) => {
    const m = NAV_MODULE[label]; return !m || canModule(preset, m, "view");
  }) })).filter((g) => g.items.length > 0);
}

// Invite registry: token shown once at creation, only hash kept; accept once.
export type InviteRecord = { email: string; group: string; tokenHash: string; expiresAt: number; acceptedAt?: number };
export type InviteStore = InviteRecord[];
export function registerInvite(store: InviteStore, email: string, group: string,
  env: Record<string, string | undefined> = process.env) {
  const inv = teamInvite(email, group, env);
  const record: InviteRecord = { email: inv.email, group, tokenHash: inv.tokenHash, expiresAt: inv.expiresAt };
  return { store: [...store, record], token: inv.token, record, delivery: inv.delivery,
    note: "Token returned once to the caller; only its hash is stored." };
}
export function acceptInvite(store: InviteStore, token: string, now = Date.now()) {
  const rec = store.find((r) => verifyInvite(token, r.tokenHash, r.expiresAt, now));
  if (!rec) return { ok: false, error: "invalid_or_expired_token", store };
  if (rec.acceptedAt) return { ok: false, error: "already_accepted", store };
  const next = store.map((r) => r === rec ? { ...r, acceptedAt: now } : r);
  return { ok: true, email: rec.email, group: rec.group, store: next };
}

// Announcements: banner / popup / list views + read state.
export type AnnouncementItem = { id: string; title: string; body: string;
  kind: "banner" | "popup" | "list"; active: boolean; startsAt?: number; endsAt?: number };
export function announcementViews(items: AnnouncementItem[], readIds: string[], now = Date.now()) {
  const live = items.filter((a) => a.active && (a.startsAt ?? 0) <= now && (a.endsAt === undefined || now < a.endsAt));
  const unread = live.filter((a) => !readIds.includes(a.id));
  return { banner: unread.find((a) => a.kind === "banner") ?? null,
    popup: unread.find((a) => a.kind === "popup") ?? null,
    list: live, unreadCount: unread.length };
}
export const markAnnouncementRead = (readIds: string[], id: string) => [...new Set([...readIds, id])];

// Feedback form validation: category + body + optional voice/screenshot.
export const FEEDBACK_CATEGORIES = ["bug", "feature", "billing", "channel", "other"] as const;
export function validateFeedback(input: { category: string; body: string;
  voice?: { sizeBytes: number; mime: string }; screenshot?: { sizeBytes: number; mime: string } },
  env: Record<string, string | undefined> = process.env) {
  const errors: string[] = [];
  if (!(FEEDBACK_CATEGORIES as readonly string[]).includes(input.category)) errors.push(`category must be ${FEEDBACK_CATEGORIES.join("/")}`);
  if (!clean(input.body)) errors.push("body required");
  if (input.voice && !feedbackAttachment("voice", input.voice.sizeBytes, input.voice.mime).ok) errors.push("voice must be audio ≤10MB");
  if (input.screenshot && !feedbackAttachment("screenshot", input.screenshot.sizeBytes, input.screenshot.mime).ok) errors.push("screenshot must be image ≤5MB");
  return { ok: !errors.length, errors,
    record: errors.length ? null : { category: input.category, body: clean(input.body).slice(0, 2000),
      hasVoice: !!input.voice, hasScreenshot: !!input.screenshot, storage: gatedAdapter("storage", env) } };
}

// Setup service state machine + tick-box checklist.
export const SETUP_FLOW: Record<SetupService["status"] | "cancelled", string[]> = {
  requested: ["offered", "cancelled"], offered: ["paid", "cancelled"],
  paid: ["in-progress", "cancelled"], "in-progress": ["done"], done: [], cancelled: [],
};
export function advanceSetup(s: SetupService & { status: SetupService["status"] | "cancelled" }, to: string) {
  if (!SETUP_FLOW[s.status].includes(to))
    return { ok: false, error: `cannot go ${s.status} → ${to}`, service: s };
  return { ok: true, service: { ...s, status: to as SetupService["status"] } };
}
export type SetupTick = { id: string; label: string; done: boolean };
export const defaultSetupTicks = (): SetupTick[] => [
  { id: "page", label: "Facebook Page access shared (no password)", done: false },
  { id: "catalog", label: "Products + prices confirmed", done: false },
  { id: "delivery", label: "Delivery zones + charges confirmed", done: false },
  { id: "test", label: "Test conversation approved by owner", done: false },
];
export const toggleSetupTick = (ticks: SetupTick[], id: string) =>
  ticks.map((t) => t.id === id ? { ...t, done: !t.done } : t);
export const setupTicksDone = (ticks: SetupTick[]) => ticks.length > 0 && ticks.every((t) => t.done);

// Inventory: stock value at cost + COGS + stock-notify capture.
export function stockValueAtCost(levels: { productId: string; qty: number }[], unitCostByProduct: Record<string, number | undefined>) {
  let valueBdt = 0, costedQty = 0, uncostedQty = 0;
  for (const l of levels) { const c = unitCostByProduct[l.productId];
    if (c === undefined) uncostedQty += l.qty; else { valueBdt += l.qty * c; costedQty += l.qty; } }
  return { valueBdt, costedQty, uncostedQty };
}
export function cogsBdt(sales: { productId: string; qty: number }[], unitCostByProduct: Record<string, number | undefined>) {
  let cogs = 0, uncostedQty = 0;
  for (const s of sales) { const c = unitCostByProduct[s.productId];
    if (c === undefined) uncostedQty += s.qty; else cogs += s.qty * c; }
  return { cogsBdt: cogs, uncostedQty, complete: uncostedQty === 0 };
}
export function captureStockNotify(list: StockNotify[], input: { productId: string; phone: string }, now = Date.now()) {
  const phone = clean(input.phone).replace(/[\s-]/g, "");
  if (!clean(input.productId) || !/^01[3-9]\d{8}$/.test(phone))
    return { ok: false, error: "productId + valid BD mobile required", list };
  if (list.some((n) => n.productId === input.productId && n.phone === phone && !n.notified))
    return { ok: true, deduped: true, list };
  return { ok: true, deduped: false, list: [{ productId: input.productId, phone, at: now }, ...list] };
}
