import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { paiseToInr } from "@/server/domain/pricing";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { getProfile, upsertProfile } from "@/server/services/profile-service";

const UpdateProfileSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  address: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  budget_inr: z.number().positive().nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const profile = await getProfile(authCtx.userId);
    return NextResponse.json({
      profile: {
        ...profile,
        budget_inr: profile.budgetPaise ? paiseToInr(profile.budgetPaise) : null,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PUT(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const body = UpdateProfileSchema.parse(await request.json());
    const profile = await upsertProfile(authCtx.userId, {
      diet: body.diet,
      allergens: body.allergens,
      city: body.city,
      address: body.address,
      lat: body.lat,
      lng: body.lng,
      budgetInr: body.budget_inr ?? null,
    });
    return NextResponse.json({
      profile: {
        ...profile,
        budget_inr: profile.budgetPaise ? paiseToInr(profile.budgetPaise) : null,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
