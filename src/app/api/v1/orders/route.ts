import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { listOrders, placeOrder } from "@/server/services/order-service";

const PlaceOrderSchema = z.object({
  confirmation_id: z.string().min(1),
  acknowledge_high_value: z.boolean().optional(),
});

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const orders = await listOrders(authCtx.userId, clock);
    return NextResponse.json({ orders });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const body = PlaceOrderSchema.parse(await request.json());
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const order = await placeOrder(
      authCtx.userId,
      body.confirmation_id,
      body.acknowledge_high_value,
      clock
    );
    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
