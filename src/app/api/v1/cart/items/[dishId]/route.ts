import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { updateCartItem } from "@/server/services/cart-service";

const UpdateCartItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ dishId: string }> }
) {
  try {
    const authCtx = await requireRequestAuth(request);
    const { dishId } = await context.params;
    const body = UpdateCartItemSchema.parse(await request.json());
    const clock = resolveClock(request.headers.get("x-clock-override"));

    const cart = await updateCartItem(authCtx.userId, dishId, body.quantity, clock);
    return NextResponse.json({ cart });
  } catch (err) {
    return jsonError(err);
  }
}
