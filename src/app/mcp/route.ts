import {
  localhostAllowedOrigins,
  OAuthError,
  OAuthErrorCode,
  originValidationResponse,
  requireBearerAuth,
  type AuthInfo,
} from "@modelcontextprotocol/server";
import { mcpHandler } from "@/server/mcp/server";
import { verifyMcpBearerToken } from "@/server/services/token-service";

export const dynamic = "force-dynamic";

function getAllowedOriginHostnames(request: Request): string[] {
  const hosts = new Set<string>(localhostAllowedOrigins());

  const candidateUrls = [
    process.env.APP_URL,
    process.env.BETTER_AUTH_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
    ...(process.env.ALLOWED_ORIGINS?.split(",") ?? []),
  ];

  for (const raw of candidateUrls) {
    const trimmed = raw?.trim();
    if (!trimmed) {
      continue;
    }
    try {
      const url = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
      hosts.add(url.hostname);
    } catch {
      hosts.add(trimmed);
    }
  }

  const hostHeader = request.headers.get("host");
  if (hostHeader) {
    hosts.add(hostHeader.split(":")[0] ?? hostHeader);
  }

  return Array.from(hosts);
}

const bearerGate = requireBearerAuth({
  verifier: {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      const verified = await verifyMcpBearerToken(token);
      if (!verified) {
        throw new OAuthError(
          OAuthErrorCode.InvalidToken,
          "Invalid, expired, or revoked bearer token."
        );
      }
      return {
        token,
        clientId: verified.userId,
        scopes: ["mcp"],
        expiresAt: Math.floor(verified.expiresAt.getTime() / 1000),
        extra: { userId: verified.userId, tokenId: verified.tokenId },
      };
    },
  },
});

async function handleMcpRequest(request: Request): Promise<Response> {
  const originRejected = originValidationResponse(
    request,
    getAllowedOriginHostnames(request)
  );
  if (originRejected) {
    return originRejected;
  }

  const authResult = await bearerGate(request);
  if (authResult instanceof Response) {
    return authResult;
  }

  return mcpHandler.fetch(request, { authInfo: authResult });
}

export async function POST(request: Request): Promise<Response> {
  return handleMcpRequest(request);
}

export async function GET(request: Request): Promise<Response> {
  return handleMcpRequest(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleMcpRequest(request);
}
