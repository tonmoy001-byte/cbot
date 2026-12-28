export type Variant = { label: string; stock: number };
export type Product = { id: string; sku: string; name: string; aliases: string[]; category: string; priceBdt: number; stock: number; variants: Variant[]; photoLabel: string; imageUrl?: string };
export type Knowledge = { id: string; question: string; answer: string; keywords: string[] };
export type SavedReply = { id: string; trigger: string; answer: string; shortcut?: string };
export type DeliveryRule = { id: string; zone: string; aliases: string[]; chargeBdt: number; freeAboveBdt: number | null };
export type Offer = { id: string; code: string; maxDiscountBdt: number; active: boolean };
export type Brain = { products: Product[]; categories: string[]; knowledge: Knowledge[]; savedReplies: SavedReply[]; delivery: DeliveryRule[]; offers: Offer[] };

export const seedBrain: Brain = {
  categories: ["Audio", "Charging", "Apparel", "Accessories"],
  products: [
    { id: "p1", sku: "DEMO-001", name: "Wireless earbuds (demo)", aliases: ["earbuds", "earbud", "ইয়ারবাড"], category: "Audio", priceBdt: 1450, stock: 18, variants: [{ label: "Black", stock: 10 }, { label: "White", stock: 8 }], photoLabel: "EB" },
    { id: "p2", sku: "DEMO-002", name: "USB-C fast charger (demo)", aliases: ["charger", "চার্জার"], category: "Charging", priceBdt: 850, stock: 0, variants: [{ label: "20W", stock: 0 }], photoLabel: "CH" },
    { id: "p3", sku: "DEMO-003", name: "Phone stand (demo)", aliases: ["stand", "স্ট্যান্ড"], category: "Accessories", priceBdt: 450, stock: 32, variants: [], photoLabel: "PS" },
    { id: "p4", sku: "DEMO-004", name: "Cotton T-shirt (demo)", aliases: ["t-shirt", "tshirt", "টি-শার্ট", "gengi"], category: "Apparel", priceBdt: 650, stock: 12, variants: [{ label: "M", stock: 12 }, { label: "L", stock: 0 }, { label: "XL", stock: 0 }], photoLabel: "TS" },
  ],
  knowledge: [
    { id: "k1", question: "Warranty ache?", answer: "Demo shop policy: 7-day replacement for manufacturing defects. Keep the invoice.", keywords: ["warranty", "ওয়ারেন্টি", "replacement"] },
    { id: "k2", question: "Payment kivabe?", answer: "Demo shop policy: Cash on Delivery available. Advance may be needed outside Dhaka — human will confirm.", keywords: ["payment", "cod", "cash", "পেমেন্ট", "টাকা"] },
    { id: "k3", question: "Return policy?", answer: "Demo shop policy: unused product can be returned within 3 days with invoice.", keywords: ["return", "ফেরত", "refund"] },
  ],
  savedReplies: [
    { id: "s1", trigger: "delivery time", shortcut: "delivery", answer: "Saved reply (free): Dhaka delivery usually 1–2 working days, outside Dhaka 2–4 working days. Demo policy." },
    { id: "s2", trigger: "shop open", shortcut: "hours", answer: "Saved reply (free): Demo shop is open 10am–9pm every day." },
  ],
  delivery: [
    { id: "d1", zone: "Dhaka", aliases: ["dhaka", "ঢাকা", "inside dhaka"], chargeBdt: 60, freeAboveBdt: 2000 },
    { id: "d2", zone: "Outside Dhaka", aliases: ["outside", "chattogram", "khulna", "rajshahi", "sylhet", "barishal", "ঢাকার বাইরে"], chargeBdt: 120, freeAboveBdt: 3000 },
  ],
  offers: [{ id: "o1", code: "WELCOME", maxDiscountBdt: 100, active: true }],
};

export const normalize = (s: string) => s.toLowerCase().trim();
export type Lang = "bn" | "banglish" | "en";
export function detectLang(q: string): Lang {
  if (/[\u0980-\u09FF]/.test(q)) return "bn";
  if (/\b(dam|koto|ache|chai|lagbe|kivabe|koydin|bhai|apu|diben|hobe)\b/i.test(q)) return "banglish";
  return "en";
}
export const bdt = (n: number) => `৳${n.toLocaleString("en-BD")}`;

export function matchSavedReply(q: string, brain: Brain) {
  const n = normalize(q);
  return brain.savedReplies.find((s) => n.includes(normalize(s.trigger))) ?? null;
}
export function findProduct(q: string, brain: Brain) {
  const n = normalize(q);
  return brain.products.find((p) => p.aliases.some((a) => n.includes(normalize(a))) || n.includes(normalize(p.name.replace(" (demo)", "")))) ?? null;
}
export function findDelivery(q: string, brain: Brain) {
  const n = normalize(q);
  // outside first so "outside dhaka" does not match dhaka
  return [...brain.delivery].sort((a, b) => b.zone.length - a.zone.length).find((d) => d.aliases.some((a) => n.includes(normalize(a)))) ?? null;
}
export function cappedDiscount(requested: number, brain: Brain) {
  const cap = Math.max(0, ...brain.offers.filter((o) => o.active).map((o) => o.maxDiscountBdt));
  return { cap, discount: Math.min(Math.max(0, requested), cap) };
}
export function quote(product: Product, qty: number, rule: DeliveryRule | null, requestedDiscount: number, brain: Brain) {
  const subtotal = product.priceBdt * Math.max(1, qty);
  const delivery = rule ? (rule.freeAboveBdt !== null && subtotal >= rule.freeAboveBdt ? 0 : rule.chargeBdt) : null;
  const { cap, discount } = cappedDiscount(requestedDiscount, brain);
  return { subtotal, delivery, discount, cap, total: delivery === null ? null : subtotal + delivery - discount };
}

export type Answer = { text: string; source: "saved-reply" | "mock-ai" | "clarify" | "handover"; lang: Lang; mockCredit: number; facts: string[] };

const GREETING = /^(hi+|hello|hey|salam|assalamu alaikum|assalamualaikum|আসসালামু আলাইকুম|হাই|হ্যালো)( bhai| apu| vai)?[!.?\s]*$/i;
const HUMAN_REQUEST = /\b(human|agent|manush|owner|malik)\b|মানুষ|মালিক|human er sathe|manusher sathe/i;
const ANGRY = /\b(angry|complaint|ovijog|rag|birokto|faltu|baje service|khub kharap)\b|অভিযোগ|রাগ|বিরক্ত/i;
const ORDER_INTENT = /\b(order|kinte chai|kinbo|lagbe|nibo|confirm korte chai)\b|অর্ডার|কিনতে চাই|লাগবে/i;

export function answer(query: string, brain: Brain): Answer {
  const lang = detectLang(query);
  const n = normalize(query);
  // Pure greeting is a free saved reply — never a catalog no-match/handover.
  // Greeting + product ("hi, earbuds dam koto") falls through to product match.
  if (GREETING.test(n)) {
    return {
      text: lang === "bn"
        ? "আসসালামু আলাইকুম! আমি cbot AI সহকারী। কোন product-এর দাম বা stock জানতে চান? যেমন: earbuds, charger, phone stand, T-shirt।"
        : "Assalamu alaikum! Ami cbot AI assistant. Kon product er dam ba stock jante chan? Example: earbuds, charger, phone stand, T-shirt.",
      source: "saved-reply", lang, mockCredit: 0, facts: ["saved:greeting"],
    };
  }
  if (HUMAN_REQUEST.test(n) || ANGRY.test(n)) {
    return { text: "Thik ache, human agent er kache handover korchi. Ektu opekkha korun — human ekhanei reply diben.", source: "handover", lang, mockCredit: 1, facts: [ANGRY.test(n) ? "angry-or-complaint" : "explicit-human-request"] };
  }
  const saved = matchSavedReply(query, brain);
  if (saved) return { text: saved.answer, source: "saved-reply", lang, mockCredit: 0, facts: [`saved:${saved.trigger}`] };
  const product = findProduct(query, brain);
  const rule = findDelivery(query, brain);
  const discountReq = Number((n.match(/(\d+)\s*(taka|tk|৳)?\s*(discount|char|ছাড়)/) ?? n.match(/discount\s*(\d+)/) ?? [])[1] ?? 0);
  const qty = Number((n.match(/(\d+)\s*(?:ta(?![a-z])|pcs|piece|টি)/) ?? [])[1] ?? 1);
  const wantsTotal = /(total|mot|সর্বমোট|delivery soho|soho koto)/.test(n);

  if (product && (wantsTotal || discountReq > 0)) {
    const q = quote(product, qty, rule, discountReq, brain);
    const facts = [`price:${product.priceBdt}`, `discount-cap:${q.cap}`];
    if (!rule) return { text: `${product.name}: ${bdt(product.priceBdt)} × ${qty} = ${bdt(q.subtotal)}. Delivery zone bolun (Dhaka / outside Dhaka) — zone chara total bolbo na, guess korbo na.`, source: "mock-ai", lang, mockCredit: 1, facts };
    const capNote = discountReq > q.cap ? ` ${bdt(discountReq)} discount possible na — max cap ${bdt(q.cap)}, tai ${bdt(q.discount)} discount dilam.` : q.discount ? ` Discount ${bdt(q.discount)}.` : "";
    return { text: `${product.name}: ${bdt(product.priceBdt)} × ${qty} = ${bdt(q.subtotal)}. Delivery (${rule.zone}) ${q.delivery === 0 ? "free" : bdt(q.delivery!)}.${capNote} Total ${bdt(q.total!)}. (Mock AI, catalog-grounded)`, source: "mock-ai", lang, mockCredit: 1, facts: [...facts, `delivery:${q.delivery}`, `total:${q.total}`] };
  }
  if (product) {
    const size = product.variants.find((v) => new RegExp(`\\b${v.label}\\b`, "i").test(query) || n.includes(`size ${normalize(v.label)}`));
    if (size) {
      return size.stock > 0
        ? { text: `${product.name} size ${size.label} ache — stock ${size.stock}, dam ${bdt(product.priceBdt)}.`, source: "mock-ai", lang, mockCredit: 1, facts: [`stock:${size.label}=${size.stock}`] }
        : { text: `Sorry, ${product.name} size ${size.label} stock e nai (0). Onno size dekhte paren: ${product.variants.filter((v) => v.stock > 0).map((v) => `${v.label} (${v.stock})`).join(", ") || "none"}. Ami stock invent korbo na.`, source: "mock-ai", lang, mockCredit: 1, facts: [`stock:${size.label}=0`] };
    }
    if (product.stock <= 0) return { text: `${product.name} ekhon stock out (0). Dam chilo ${bdt(product.priceBdt)}. Restock hole janabo — chaile onno product dekhte paren.`, source: "mock-ai", lang, mockCredit: 1, facts: ["stock:0"] };
    if (ORDER_INTENT.test(n)) {
      const q = quote(product, qty, rule, discountReq, brain);
      const total = rule ? ` Delivery (${rule.zone}) ${q.delivery === 0 ? "free" : bdt(q.delivery!)}, total ${bdt(q.total!)}.` : " Delivery zone (Dhaka / outside Dhaka) bolle total confirm korbo.";
      return { text: `Order korte paren: ${product.name} — ${bdt(product.priceBdt)}, stock ${product.stock}.${total} Confirm korte name, phone (01XXXXXXXXX), full address din.`, source: "mock-ai", lang, mockCredit: 1, facts: [`price:${product.priceBdt}`, `stock:${product.stock}`, "order-intent"] };
    }
    const intro = lang === "bn" ? "হ্যাঁ, আছে।" : lang === "banglish" ? "Hya, ache." : "Yes, in stock.";
    return { text: `${intro} ${product.name} — ${bdt(product.priceBdt)}, stock ${product.stock}${product.variants.length ? ` (${product.variants.map((v) => `${v.label}: ${v.stock}`).join(", ")})` : ""}. Order korte chaile name, phone, address din.`, source: "mock-ai", lang, mockCredit: 1, facts: [`price:${product.priceBdt}`, `stock:${product.stock}`] };
  }
  const knowledge = brain.knowledge.find((k) => k.keywords.some((w) => n.includes(normalize(w))));
  if (knowledge) return { text: knowledge.answer, source: "mock-ai", lang, mockCredit: 1, facts: [`knowledge:${knowledge.id}`] };
  if (ORDER_INTENT.test(n)) return { text: "Order korte chaichen bujhlam. Kon product ta lagbe bolun — earbuds, charger, phone stand, na T-shirt? Product confirm hole name, phone, address nibo.", source: "clarify", lang, mockCredit: 0, facts: ["order-product-clarify"] };
  if (/(iphone|laptop|watch|shoe|juta|phone kin)/.test(n)) return { text: "Ei product amader demo catalog e nai, tai dam/stock guess kore bolbo na. Catalog e ache: earbuds, charger, phone stand, T-shirt — kontar details chan? Human lagle bolun 'human'.", source: "clarify", lang, mockCredit: 0, facts: ["unknown-product"] };
  return { text: "Bujhte parini. Kon product er dam/stock jante chan bolun — earbuds, charger, phone stand, na T-shirt? Human lagle bolun 'human'.", source: "clarify", lang, mockCredit: 0, facts: ["no-match"] };
}

export function answerHealth(brain: Brain) {
  const checks = [
    { name: "Unknown product not invented, clarifies", pass: answer("iPhone price koto?", brain).source === "clarify" && !/৳\d/.test(answer("iPhone price koto?", brain).text) },
    { name: "Greeting saved reply free", pass: answer("hi", brain).source === "saved-reply" && answer("hi", brain).mockCredit === 0 },
    { name: "Greeting plus earbuds grounded", pass: answer("hi, earbuds dam koto", brain).text.includes("৳1,450") },
    { name: "Out-of-stock size honest", pass: answer("T-shirt L size ache?", brain).text.includes("stock e nai") },
    { name: "Discount capped in code", pass: cappedDiscount(500, brain).discount <= cappedDiscount(500, brain).cap && answer("earbuds 500 taka discount total dhaka", brain).text.includes("max cap") },
    { name: "Delivery total maths", pass: quote(brain.products[0], 1, brain.delivery[0], 0, brain).total === 1510 },
    { name: "Saved reply before AI, free", pass: answer("delivery time koto?", brain).source === "saved-reply" && answer("delivery time", brain).mockCredit === 0 },
    { name: "No price without catalog match", pass: !/৳\d/.test(answer("kichu ekta chai", brain).text) },
  ];
  return checks;
}
export function mockIndex(brain: Brain) {
  return { documents: brain.products.length + brain.knowledge.length, status: "mock indexed (local only, no embeddings provider)", at: new Date().toISOString() };
}
