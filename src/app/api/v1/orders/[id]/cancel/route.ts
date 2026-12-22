import { NextResponse } from "next/server";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { cancelOrder } from "@/server/services/order-service";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCtx = await requireRequestAuth(request);
    const { id } = await context.params;
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const order = await cancelOrder(authCtx.userId, id, clock);
    return NextResponse.json({ order });
  } catch (err) {
    return jsonError(err);
  }
}
