import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { previewOrder } from "@/server/services/order-service";

const PreviewSchema = z.object({
  allow_over_budget: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const body = PreviewSchema.parse(await request.json().catch(() => ({})));
    const clock = resolveClock(request.headers.get("x-clock-override"));
    const preview = await previewOrder(authCtx.userId, clock, {
      allowOverBudget: body.allow_over_budget,
    });
    return NextResponse.json({ preview });
  } catch (err) {
    return jsonError(err);
  }
}
