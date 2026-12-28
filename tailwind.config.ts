import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: { extend: { colors: { paper: "var(--paper)", ink: "var(--ink)", moss: "var(--moss)", signal: "var(--signal)", line: "var(--line)", card: "var(--card)", muted: "var(--muted)" }, fontFamily: { sans: ["var(--font-sans)"] } } },
  plugins: [],
} satisfies Config;
