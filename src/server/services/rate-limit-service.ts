import { sql } from "drizzle-orm";
import { db } from "../db";
import { rateLimits } from "../db/schema";
import { ServiceError } from "./errors";

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  resetAt: Date;
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + windowSeconds * 1000);

  const [row] = await db
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      windowStart: now,
      expiresAt,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN ${now} ELSE ${rateLimits.windowStart} END`,
        expiresAt: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN ${expiresAt} ELSE ${rateLimits.expiresAt} END`,
      },
    })
    .returning();

  const currentCount = row?.count ?? 1;
  const resetAt = row?.expiresAt ?? expiresAt;
  return {
    allowed: currentCount <= maxRequests,
    count: currentCount,
    resetAt,
  };
}

export async function enforceRateLimit(
  key: string,
  maxRequests: number,
  windowSeconds: number
): Promise<void> {
  const result = await checkRateLimit(key, maxRequests, windowSeconds);
  if (!result.allowed) {
    throw new ServiceError({
      code: "RATE_LIMITED",
      message: "Too many requests. Please slow down and try again shortly.",
      nextStep: `Retry after ${result.resetAt.toISOString()}.`,
      httpStatus: 429,
      details: { reset_at: result.resetAt.toISOString() },
    });
  }
}
