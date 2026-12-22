import { auth } from "../auth";
import { ServiceError } from "../services/errors";
import { verifyMcpBearerToken } from "../services/token-service";

export interface RequestAuthContext {
  userId: string;
  authType: "bearer" | "session";
  bearerToken?: string;
}

export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

export async function requireRequestAuth(
  request: Request
): Promise<RequestAuthContext> {
  const authHeader = request.headers.get("authorization");
  if (authHeader !== null) {
    const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (!match?.[1]) {
      throw new ServiceError({
        code: "UNAUTHORIZED",
        message: "Invalid Authorization header format.",
        nextStep: "Send Authorization: Bearer <token>.",
        httpStatus: 401,
      });
    }
    const rawToken = match[1].trim();
    const verified = await verifyMcpBearerToken(rawToken);
    if (!verified) {
      throw new ServiceError({
        code: "UNAUTHORIZED",
        message: "Invalid, expired, or revoked bearer token.",
        nextStep: "Generate a valid MCP token from your profile or /api/eval/token.",
        httpStatus: 401,
      });
    }
    return {
      userId: verified.userId,
      authType: "bearer",
      bearerToken: rawToken,
    };
  }

  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user?.id) {
    throw new ServiceError({
      code: "UNAUTHORIZED",
      message: "Authentication required.",
      nextStep: "Sign in or provide an Authorization: Bearer <token> header.",
      httpStatus: 401,
    });
  }

  return {
    userId: session.user.id,
    authType: "session",
  };
}
