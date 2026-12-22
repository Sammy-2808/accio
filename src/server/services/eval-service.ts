import { randomUUID } from "node:crypto";
import { db } from "../db";
import { user } from "../db/schema";
import { normalizeCity, VALID_CITIES } from "../domain/geo";
import type { Diet } from "../domain/types";
import { ServiceError } from "./errors";
import { upsertProfile } from "./profile-service";
import { createMcpToken } from "./token-service";

export interface EvalTokenInput {
  diet: Diet;
  allergens: string[];
  city: string;
  budget?: number;
}

export async function createEvalUserAndToken(
  input: EvalTokenInput
): Promise<{ token: string; userId: string; city: string }> {
  const canonicalCity = normalizeCity(input.city);
  if (!canonicalCity) {
    throw new ServiceError({
      code: "INVALID_CITY",
      message: `Unknown city "${input.city}". Valid cities are: ${VALID_CITIES.join(", ")}.`,
      nextStep: `Provide one of: ${VALID_CITIES.join(", ")}.`,
      httpStatus: 400,
      details: { valid_cities: VALID_CITIES },
    });
  }

  const userId = `eval_${randomUUID()}`;
  await db.insert(user).values({
    id: userId,
    name: `Eval User (${canonicalCity})`,
    email: `${userId}@eval.twiggy.local`,
    emailVerified: true,
  });

  await upsertProfile(userId, {
    diet: input.diet,
    allergens: input.allergens,
    city: canonicalCity,
    budgetInr: input.budget ?? null,
    isEval: true,
  });

  const created = await createMcpToken(userId, "eval-token", 7 * 24 * 3600);
  return {
    token: created.token,
    userId,
    city: canonicalCity,
  };
}
