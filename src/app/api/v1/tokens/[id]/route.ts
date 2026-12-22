import { NextResponse } from "next/server";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { revokeMcpToken } from "@/server/services/token-service";

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCtx = await requireRequestAuth(request);
    const { id } = await context.params;
    const revoked = await revokeMcpToken(authCtx.userId, id);
    if (!revoked) {
      return NextResponse.json(
        { error: { code: "TOKEN_NOT_FOUND", message: "Token not found or already revoked." } },
        { status: 404 }
      );
    }
    return NextResponse.json({ revoked: true, id });
  } catch (err) {
    return jsonError(err);
  }
}
