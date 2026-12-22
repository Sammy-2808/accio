import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { searchRestaurants } from "@/server/services/catalog-service";

const SearchQuerySchema = z.object({
  query: z.string().optional(),
  cuisine: z.string().optional(),
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  exclude_allergens: z.string().optional(),
  max_price: z.coerce.number().positive().optional(),
  min_rating: z.coerce.number().min(0).max(5).optional(),
  max_eta_min: z.coerce.number().int().positive().optional(),
  min_spice: z.coerce.number().int().min(0).max(5).optional(),
  max_spice: z.coerce.number().int().min(0).max(5).optional(),
  limit: z.coerce.number().int().min(1).max(25).optional(),
  include_closed: z
    .enum(["true", "false"])
    .transform((v) => v === "true")
    .optional(),
});

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const url = new URL(request.url);
    const rawParams = Object.fromEntries(url.searchParams.entries());
    const parsed = SearchQuerySchema.parse(rawParams);
    const clock = resolveClock(request.headers.get("x-clock-override"));

    const result = await searchRestaurants(
      authCtx.userId,
      {
        query: parsed.query,
        cuisine: parsed.cuisine,
        diet: parsed.diet,
        excludeAllergens: parsed.exclude_allergens
          ? parsed.exclude_allergens.split(",").map((s) => s.trim()).filter(Boolean)
          : undefined,
        maxPriceInr: parsed.max_price,
        minRating: parsed.min_rating,
        maxEtaMin: parsed.max_eta_min,
        minSpice: parsed.min_spice,
        maxSpice: parsed.max_spice,
        limit: parsed.limit,
        includeClosed: parsed.include_closed,
      },
      clock
    );

    return NextResponse.json(result);
  } catch (err) {
    return jsonError(err);
  }
}
