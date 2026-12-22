import { NextResponse } from "next/server";
import { z } from "zod/v4";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { enforceRateLimit } from "@/server/services/rate-limit-service";
import { createMcpToken, listMcpTokens } from "@/server/services/token-service";

const CreateTokenSchema = z.object({
  name: z.string().min(1).max(80).default("Assistant token"),
  ttl_days: z.number().int().min(1).max(365).default(30),
});

export async function GET(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const tokens = await listMcpTokens(authCtx.userId);
    return NextResponse.json({ tokens });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    await enforceRateLimit(`mcp_token:${authCtx.userId}`, 20, 60);
    const body = CreateTokenSchema.parse(await request.json().catch(() => ({})));
    const created = await createMcpToken(
      authCtx.userId,
      body.name,
      body.ttl_days * 24 * 3600
    );
    return NextResponse.json({ token: created }, { status: 201 });
  } catch (err) {
    return jsonError(err);
  }
}
