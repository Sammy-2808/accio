import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { getClientIp } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { createEvalUserAndToken } from "@/server/services/eval-service";
import { enforceRateLimit } from "@/server/services/rate-limit-service";

const EvalTokenRequestSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().positive().optional(),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    await enforceRateLimit(`eval_token:${ip}`, 300, 60);

    const body = EvalTokenRequestSchema.parse(await request.json());
    const result = await createEvalUserAndToken({
      diet: body.diet,
      allergens: body.allergens,
      city: body.city,
      budget: body.budget,
    });

    return NextResponse.json({ token: result.token }, { status: 200 });
  } catch (err) {
    return jsonError(err);
  }
}
