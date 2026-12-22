import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { getRestaurantMenu } from "@/server/services/catalog-service";

const MenuQuerySchema = z.object({
  query: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  exclude_allergens: z.string().optional(),
  max_price: z.coerce.number().positive().optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta_min: z.coerce.number().int().positive().optional(),
  min_spice: z.coerce.number().int().min(0).max(5).optional(),
  max_spice: z.coerce.number().int().min(0).max(5).optional(),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCtx = await requireRequestAuth(request);
    const { id } = await context.params;
    const url = new URL(request.url);
    const parsed = MenuQuerySchema.parse(Object.fromEntries(url.searchParams.entries()));
    const clock = resolveClock(request.headers.get("x-clock-override"));

    const result = await getRestaurantMenu(
      authCtx.userId,
      id,
      {
        query: parsed.query,
        diet: parsed.diet,
        excludeAllergens: parsed.exclude_allergens
          ? parsed.exclude_allergens.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
        maxPriceInr: parsed.max_price,
        minRating: parsed.min_rating,
        maxEtaMin: parsed.max_eta_min,
        minSpice: parsed.min_spice,
        maxSpice: parsed.max_spice,
      },
      clock
    );

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
