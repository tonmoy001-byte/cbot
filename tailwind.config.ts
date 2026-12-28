import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: { extend: {
    colors: { paper: "var(--paper)", ink: "var(--ink)", moss: "var(--moss)", "moss-deep": "var(--moss-deep)", signal: "var(--signal)", lime: "var(--lime)", line: "var(--line)", card: "var(--card)", muted: "var(--muted)", sidebar: "var(--sidebar)", "sidebar-soft": "var(--sidebar-soft)", "sidebar-text": "var(--sidebar-text)", tint: "var(--tint)", "tint-warm": "var(--tint-warm)", danger: "var(--danger)" },
    fontFamily: { sans: ["var(--font-sans)"] },
    boxShadow: { card: "var(--shadow-card)", pop: "var(--shadow-pop)" },
  } },
  plugins: [],
} satisfies Config;
