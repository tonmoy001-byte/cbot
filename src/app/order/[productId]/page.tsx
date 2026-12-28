import { ProductOrderPage } from "@/components/OrderPages";
export default async function Page({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <ProductOrderPage productId={productId} />;
}
