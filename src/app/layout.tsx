import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "cbot — AI sales assistant for Bangladeshi shops", description: "Catalog-grounded Messenger sales automation. Phase 0 foundations demo." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
