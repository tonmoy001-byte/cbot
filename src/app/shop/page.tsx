import type { Metadata } from "next";
import { ShopPage } from "@/components/SurfacesPages";
import { getBrain } from "@/lib/brain-store";

export const dynamic = "force-dynamic";
export function generateMetadata(): Metadata {
  const brain = getBrain();
  const name = brain.shop?.name ?? "Demo Gadget House";
  return { title: `${name} — shop`, description: `${name} products, Cash on Delivery. Demo catalog.`,
    openGraph: { title: `${name} — shop`, description: "Products + COD checkout (demo).", type: "website" } };
}
export default function Page() { return <ShopPage initialBrain={getBrain()} />; }
