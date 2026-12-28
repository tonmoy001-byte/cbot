import type { Metadata } from "next";
import { Inter, Hind_Siliguri } from "next/font/google";
import "./globals.css";
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bengali = Hind_Siliguri({ subsets: ["bengali", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-bengali", display: "swap" });
export const metadata: Metadata = { title: "cbot — AI sales assistant for Bangladeshi shops", description: "Catalog-grounded Messenger sales automation for Bangladeshi shops. Demo workspace." };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${inter.variable} ${bengali.variable}`}><body>{children}</body></html>;
}
