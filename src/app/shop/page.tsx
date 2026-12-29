import type { Metadata } from "next";
import { ShopPage } from "@/components/SurfacesPages";
import { loadPrimaryBrain } from "@/lib/brain-db";
import { publicBrain } from "@/lib/brain-store";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { brain } = await loadPrimaryBrain();
  const name = brain.shop?.name || "Shop";
  return { title: `${name} — shop`, description: `${name} products, Cash on Delivery.`,
    openGraph: { title: `${name} — shop`, description: "Products + COD checkout.", type: "website" } };
}
export default async function Page() {
  const { brain } = await loadPrimaryBrain();
  return <ShopPage initialBrain={publicBrain(brain)} />;
}
