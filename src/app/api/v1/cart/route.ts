import { NextResponse } from "next/server";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { clearCart, getCartView } from "@/server/services/cart-service";

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const cart = await getCartView(authCtx.userId, clock);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const cart = await clearCart(authCtx.userId, clock);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}
