import { OrderStatusPage } from "@/components/OrderPages";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderStatusPage id={id} />;
}
