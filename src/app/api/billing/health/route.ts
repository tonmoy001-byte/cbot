import { NextResponse } from "next/server";
import { getPaymentConfig, paymentHealth } from "@/lib/billing";
export async function GET() {
  return NextResponse.json(paymentHealth(getPaymentConfig()));
}
