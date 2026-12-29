import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bdt, isLive, productSlug } from "@/lib/catalog";
import { loadPrimaryBrain } from "@/lib/brain-db";
import type { Brain } from "@/lib/catalog";
import { OtherProducts, ProductPhoto } from "@/components/OrderPages";

export const dynamic = "force-dynamic";
const find = (brain: Brain, id: string) => brain.products.find((x) => isLive(x) &&
  (x.id === id || x.sku.toLowerCase() === id.toLowerCase() || productSlug(x) === id.toLowerCase()));

export async function generateMetadata({ params }: { params: Promise<{ productId: string }> }): Promise<Metadata> {
  const { productId } = await params;
  const { brain } = await loadPrimaryBrain();
  const p = find(brain, productId);
  if (!p) return { title: "Product not found" };
  const desc = p.description ?? `${p.name} — ${bdt(p.priceBdt)}, ${p.stock > 0 ? `stock ${p.stock}` : "stock out"}. Cash on Delivery.`;
  return { title: `${p.name} — ${bdt(p.priceBdt)}`, description: desc,
    alternates: { canonical: `/landing/${productSlug(p)}` },
    openGraph: { title: p.name, description: desc, type: "website",
      ...(p.imageUrl?.startsWith("https://") ? { images: [{ url: p.imageUrl }] } : {}) } };
}

// Product details page (card "Details" target, slug/id/SKU): catalog facts only, draft hidden.
export default async function Page({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  const { brain } = await loadPrimaryBrain();
  const p = find(brain, productId);
  if (!p) notFound();
  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-5 py-10">
      <p className="text-sm text-muted">{brain.shop?.name || "Shop"} · product details · /landing/{productSlug(p)}</p>
      <div className="mt-3"><ProductPhoto product={p} large /></div>
      <h1 className="mt-3 break-words text-4xl font-black">{p.name}</h1>
      {p.description && <p className="mt-2 text-muted">{p.description}</p>}
      <p className="mt-3 text-lg">{bdt(p.priceBdt)}{p.compareAtBdt ? <span className="text-muted"> <s>{bdt(p.compareAtBdt)}</s></span> : null} · {p.stock > 0 ? `Stock ${p.stock}` : "Stock out"} · Code {p.sku}</p>
      {p.variants.length > 0 && <p className="mt-2 text-muted">
        Size/option: {p.variants.map((v) => `${v.label} (${v.stock > 0 ? v.stock : "out"})`).join(" · ")}</p>}
      <ul className="mt-4 space-y-1 text-muted">
        {brain.delivery.map((d) => <li key={d.id}>
          Delivery {d.zone}: {bdt(d.chargeBdt)}{d.freeAboveBdt ? ` (free above ${bdt(d.freeAboveBdt)})` : ""} · ETA {d.eta}</li>)}
      </ul>
      <p className="mt-3 text-muted">Cash on Delivery. Buy Now te size choose kore name/mobile/address dilei order — messaging lagbe na.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className="rounded-full bg-moss px-5 py-3 font-bold text-white" href={`/order/${p.id}`}>Buy Now</Link>
        <Link className="rounded-full border border-line bg-card px-5 py-3 font-bold" href="/shop">See all</Link>
      </div>
      <OtherProducts excludeId={p.id} brain={brain} />
    </main>
  );
}
