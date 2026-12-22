import { createHash, randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import { db } from "../db";
import { mcpTokens } from "../db/schema";

export function hashMcpToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export interface CreatedMcpToken {
  id: string;
  name: string;
  token: string;
  token_prefix: string;
  expires_at: string;
}

export interface McpTokenSummary {
  id: string;
  name: string;
  token_prefix: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export async function createMcpToken(
  userId: string,
  name: string,
  ttlSeconds = 30 * 24 * 3600
): Promise<CreatedMcpToken> {
  const rawToken = `twg_${randomBytes(32).toString("base64url")}`;
  const tokenHash = hashMcpToken(rawToken);
  const tokenPrefix = `${rawToken.slice(0, 12)}...`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
  const id = `tok_${randomUUID()}`;

  await db.insert(mcpTokens).values({
    id,
    userId,
    name: name.trim().slice(0, 80) || "Assistant token",
    tokenHash,
    tokenPrefix,
    expiresAt,
    revokedAt: null,
    lastUsedAt: null,
    createdAt: now,
  });

  return {
    id,
    name: name.trim().slice(0, 80) || "Assistant token",
    token: rawToken,
    token_prefix: tokenPrefix,
    expires_at: expiresAt.toISOString(),
  };
}

export interface VerifiedMcpToken {
  userId: string;
  tokenId: string;
  expiresAt: Date;
}

export async function verifyMcpBearerToken(
  rawToken: string
): Promise<VerifiedMcpToken | null> {
  if (!rawToken.startsWith("twg_") || rawToken.length < 20) {
    return null;
  }
  const tokenHash = hashMcpToken(rawToken);
  const now = new Date();

  const [row] = await db
    .update(mcpTokens)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(mcpTokens.tokenHash, tokenHash),
        isNull(mcpTokens.revokedAt),
        gt(mcpTokens.expiresAt, now)
      )
    )
    .returning({
      userId: mcpTokens.userId,
      tokenId: mcpTokens.id,
      expiresAt: mcpTokens.expiresAt,
    });

  if (!row) {
    return null;
  }

  return {
    userId: row.userId,
    tokenId: row.tokenId,
    expiresAt: row.expiresAt,
  };
}

export async function listMcpTokens(userId: string): Promise<McpTokenSummary[]> {
  const rows = await db
    .select({
      id: mcpTokens.id,
      name: mcpTokens.name,
      tokenPrefix: mcpTokens.tokenPrefix,
      expiresAt: mcpTokens.expiresAt,
      revokedAt: mcpTokens.revokedAt,
      lastUsedAt: mcpTokens.lastUsedAt,
      createdAt: mcpTokens.createdAt,
    })
    .from(mcpTokens)
    .where(eq(mcpTokens.userId, userId))
    .orderBy(desc(mcpTokens.createdAt));

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    token_prefix: r.tokenPrefix,
    expires_at: r.expiresAt.toISOString(),
    revoked_at: r.revokedAt ? r.revokedAt.toISOString() : null,
    last_used_at: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    created_at: r.createdAt.toISOString(),
  }));
}

export async function revokeMcpToken(
  userId: string,
  tokenId: string
): Promise<boolean> {
  const now = new Date();
  const updated = await db
    .update(mcpTokens)
    .set({ revokedAt: now })
    .where(
      and(
        eq(mcpTokens.id, tokenId),
        eq(mcpTokens.userId, userId),
        isNull(mcpTokens.revokedAt)
      )
    )
    .returning({ id: mcpTokens.id });

  return updated.length > 0;
}
