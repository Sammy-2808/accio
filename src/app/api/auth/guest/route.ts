import { randomBytes, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { auth } from "@/server/auth";
import { getClientIp } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { upsertProfile } from "@/server/services/profile-service";
import { enforceRateLimit } from "@/server/services/rate-limit-service";

const GuestSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1).default("Bengaluru"),
  address: z.string().optional(),
  budget_inr: z.number().positive().nullable().optional(),
});

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    await enforceRateLimit(`guest:${ip}`, 30, 60);

    const rawBody = await request.json().catch(() => ({}));
    const input = GuestSchema.parse(rawBody);

    const guestId = randomUUID().slice(0, 8);
    const email = `guest_${guestId}_${Date.now()}@guest.twiggy.local`;
    const password = randomBytes(18).toString("base64url");

    const signUpResponse = await auth.api.signUpEmail({
      body: {
        name: `Guest (${input.city})`,
        email,
        password,
      },
      headers: request.headers,
      asResponse: true,
    });

    if (!signUpResponse.ok) {
      return NextResponse.json(
        { error: { code: "GUEST_CREATE_FAILED", message: "Could not create guest session." } },
        { status: 500 }
      );
    }

    const payload = (await signUpResponse.json()) as { user?: { id: string } };
    const userId = payload.user?.id;
    if (!userId) {
      return NextResponse.json(
        { error: { code: "GUEST_CREATE_FAILED", message: "Guest user missing from auth response." } },
        { status: 500 }
      );
    }

    const profile = await upsertProfile(userId, {
      diet: input.diet,
      allergens: input.allergens,
      city: input.city,
      address: input.address,
      budgetInr: input.budget_inr ?? null,
      isGuest: true,
    });

    const response = NextResponse.json({ user: payload.user, profile }, { status: 201 });
    const setCookies =
      typeof signUpResponse.headers.getSetCookie === "function"
        ? signUpResponse.headers.getSetCookie()
        : [];
    for (const cookie of setCookies) {
      response.headers.append("set-cookie", cookie);
    }
    const singleCookie = signUpResponse.headers.get("set-cookie");
    if (setCookies.length === 0 && singleCookie) {
      response.headers.set("set-cookie", singleCookie);
    }

    return response;
  } catch (err) {
    return jsonError(err);
  }
}
