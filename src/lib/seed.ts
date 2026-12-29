export type Role = "owner" | "admin" | "agent" | "viewer";
export const permissions: Record<Role, string[]> = {
  owner: ["workspace:manage", "billing:manage", "catalog:write", "inbox:reply", "settings:write"],
  admin: ["catalog:write", "inbox:reply", "settings:write"],
  agent: ["inbox:reply"],
  viewer: [],
};
export function can(role: Role, permission: string) { return permissions[role].includes(permission); }

/** Setup checklist definitions only — done state is computed from real DB rows. */
export const setupSteps = [
  { id: "account", label: "Create account", labelBn: "অ্যাকাউন্ট তৈরি" },
  { id: "workspace", label: "Create workspace", labelBn: "ওয়ার্কস্পেস তৈরি" },
  { id: "business", label: "Business profile", labelBn: "ব্যবসার তথ্য" },
  { id: "catalog", label: "Add products", labelBn: "পণ্য যোগ করুন" },
  { id: "knowledge", label: "Knowledge and saved replies", labelBn: "তথ্য ও সেভড রিপ্লাই" },
  { id: "delivery", label: "Delivery rules", labelBn: "ডেলিভারি নিয়ম" },
  { id: "offers", label: "Offers and discount cap", labelBn: "অফার ও ছাড়ের সীমা" },
  { id: "agent", label: "Agent instructions", labelBn: "এজেন্ট নির্দেশনা" },
  { id: "test", label: "Test conversation", labelBn: "টেস্ট কথোপকথন" },
  { id: "channel", label: "Connect Messenger Page", labelBn: "Messenger Page যুক্ত করুন" },
  { id: "credits", label: "Add credits", labelBn: "ক্রেডিট যোগ করুন" },
  { id: "live", label: "Go live", labelBn: "লাইভ করুন" },
];

export const navGroups = [
  { title: "Work", items: [["Overview", "/dashboard", ""], ["Inbox", "/dashboard/inbox", ""], ["Notifications", "/dashboard/operations#queue", ""], ["Comments", "/dashboard/channels#comments", ""], ["Orders", "/dashboard/orders", ""], ["Analytics", "/dashboard/analytics", ""], ["Operations", "/dashboard/operations", ""]] },
  { title: "Grow", items: [["Products", "/dashboard/products", ""], ["Knowledge", "/dashboard/knowledge", ""], ["Saved replies", "/dashboard/knowledge", ""], ["Delivery", "/dashboard/delivery", ""], ["Offers", "/dashboard/delivery", ""], ["Agent Desk", "/dashboard/agent-desk", ""], ["Welcome sequence", "/dashboard/welcome", ""], ["Photo + voice", "/dashboard/media", ""], ["Follow-ups", "/dashboard/growth#followups", ""], ["Broadcasts", "/dashboard/growth#broadcasts", ""], ["Leads + bookings", "/dashboard/growth#leads", ""], ["Courier + SMS", "/dashboard/growth#courier", ""], ["Website widget + shop", "/dashboard/website", ""], ["Social scheduler", "/dashboard/social", ""]] },
  { title: "Set up", items: [["Business profile", "/dashboard/business", ""], ["Setup checklist", "/dashboard/setup", ""], ["Channels", "/dashboard/channels", ""], ["Credits + usage", "/dashboard/credits", ""], ["Billing", "/dashboard/billing", ""], ["Team + calls", "/dashboard/developers#team", ""], ["Developers", "/dashboard/developers", ""], ["Inventory", "/dashboard/inventory", ""]] },
  { title: "Help", items: [["Help", "#", ""], ["Feedback", "/dashboard/operations", ""]] },
] as const;
