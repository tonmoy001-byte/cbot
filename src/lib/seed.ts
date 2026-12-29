export type Role = "owner" | "admin" | "agent" | "viewer";
export const permissions: Record<Role, string[]> = {
  owner: ["workspace:manage", "billing:manage", "catalog:write", "inbox:reply", "settings:write"],
  admin: ["catalog:write", "inbox:reply", "settings:write"],
  agent: ["inbox:reply"],
  viewer: [],
};
export function can(role: Role, permission: string) { return permissions[role].includes(permission); }

export const demoShop = {
  name: "Demo Gadget House",
  owner: "Demo Owner",
  role: "owner" as Role,
  credits: 50,
  trialDaysLeft: 7,
  assistantState: "demo — not connected",
  products: [
    { sku: "DEMO-001", name: "Wireless earbuds (demo)", priceBdt: 1450, stock: 18 },
    { sku: "DEMO-002", name: "USB-C fast charger (demo)", priceBdt: 850, stock: 0 },
    { sku: "DEMO-003", name: "Phone stand (demo)", priceBdt: 450, stock: 32 },
  ],
};

export const setupSteps = [
  { id: "account", label: "Create account", labelBn: "অ্যাকাউন্ট তৈরি", done: true, phase: "Phase 0 demo" },
  { id: "workspace", label: "Create workspace", labelBn: "ওয়ার্কস্পেস তৈরি", done: true, phase: "Phase 0 demo" },
  { id: "business", label: "Business profile", labelBn: "ব্যবসার তথ্য", done: false, phase: "Phase 0 form" },
  { id: "catalog", label: "Add products", labelBn: "পণ্য যোগ করুন", done: false, phase: "Phase 1" },
  { id: "knowledge", label: "Knowledge and saved replies", labelBn: "তথ্য ও সেভড রিপ্লাই", done: false, phase: "Phase 1" },
  { id: "delivery", label: "Delivery rules", labelBn: "ডেলিভারি নিয়ম", done: false, phase: "Phase 1" },
  { id: "offers", label: "Offers and discount cap", labelBn: "অফার ও ছাড়ের সীমা", done: false, phase: "Phase 1" },
  { id: "agent", label: "Agent instructions", labelBn: "এজেন্ট নির্দেশনা", done: false, phase: "Phase 1" },
  { id: "test", label: "Test conversation", labelBn: "টেস্ট কথোপকথন", done: false, phase: "Phase 2" },
  { id: "channel", label: "Connect Messenger Page", labelBn: "Messenger Page যুক্ত করুন", done: false, phase: "Phase 3" },
  { id: "credits", label: "Add credits", labelBn: "ক্রেডিট যোগ করুন", done: false, phase: "Phase 5" },
  { id: "live", label: "Go live", labelBn: "লাইভ করুন", done: false, phase: "After checks" },
];
export const setupProgress = () => setupSteps.filter((s) => s.done).length;

export const navGroups = [
  { title: "Work", items: [["Overview", "/dashboard", "Phase 0"], ["Inbox", "/dashboard/inbox", "Phase 2"], ["Notifications", "/dashboard/operations#queue", "Phase 2"], ["Comments", "/dashboard/channels#comments", "Phase 3"], ["Orders", "/dashboard/orders", "Phase 2"], ["Analytics", "/dashboard/analytics", "Phase 6"], ["Operations", "/dashboard/operations", "New"]] },
  { title: "Grow", items: [["Products", "/dashboard/products", "Phase 1"], ["Knowledge", "/dashboard/knowledge", "Phase 1"], ["Saved replies", "/dashboard/knowledge", "Phase 1"], ["Delivery", "/dashboard/delivery", "Phase 1"], ["Offers", "/dashboard/delivery", "Phase 1"], ["Agent Desk", "/dashboard/agent-desk", "Phase 1"], ["Welcome sequence", "/dashboard/welcome", "P0"], ["Photo + voice", "/dashboard/media", "Phase 4"], ["Follow-ups", "/dashboard/growth#followups", "Phase 6"], ["Broadcasts", "/dashboard/growth#broadcasts", "Phase 6"], ["Leads + bookings", "/dashboard/growth#leads", "Phase 6"], ["Courier + SMS", "/dashboard/growth#courier", "Phase 6"], ["Website widget + shop", "/dashboard/website", "Phase 7"], ["Social scheduler", "/dashboard/social", "Phase 7"]] },
  { title: "Set up", items: [["Business profile", "/dashboard/business", "Phase 0"], ["Setup checklist", "/dashboard/setup", "Phase 0"], ["Channels", "/dashboard/channels", "Phase 3"], ["Credits + usage", "/dashboard/credits", "Phase 2"], ["Billing", "/dashboard/billing", "Phase 5"], ["Team + calls", "/dashboard/developers#team", "Phase 8"], ["Developers", "/dashboard/developers", "Phase 8"], ["Inventory", "/dashboard/inventory", "Phase 8"]] },
  { title: "Help", items: [["Help", "#", "Later"], ["Feedback", "/dashboard/operations", "New"]] },
] as const;

/** Demo announcements (labelled demo in UI; real ones come from DB later). */
export const demoAnnouncements = [
  { id: "ann-1", title: "Eid delivery cutoff (demo)", body: "Orders after Friday 6 PM ship after Eid.", kind: "banner" as const, active: true },
  { id: "ann-2", title: "New: call desk queues (demo)", body: "Today / to-call / callbacks / old queues are in Operations.", kind: "popup" as const, active: true },
  { id: "ann-3", title: "Weekly tip (demo)", body: "Teach unknown questions from Operations so the AI stops guessing.", kind: "list" as const, active: true },
];
