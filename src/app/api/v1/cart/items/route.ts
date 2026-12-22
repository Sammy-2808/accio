import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { addToCart } from "@/server/services/cart-service";

const AddCartItemSchema = z.object({
  dish_id: z.string().min(1),
  quantity: z.number().int().min(1).max(50).default(1),
  budget_inr: z.number().positive().optional(),
  allow_over_budget: z.boolean().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  exclude_allergens: z.array(z.string()).optional(),
  replace_cart: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const body = AddCartItemSchema.parse(await request.json());
    const clock = resolveClock(request.headers.get("x-clock-override"));

    const cart = await addToCart(
      authCtx.userId,
      {
        dishId: body.dish_id,
        quantity: body.quantity,
        budgetInr: body.budget_inr,
        allowOverBudget: body.allow_over_budget,
        diet: body.diet,
        excludeAllergens: body.exclude_allergens,
        replaceCart: body.replace_cart,
      },
      clock
    );

    return NextResponse.json({ cart }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
