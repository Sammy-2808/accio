import { eq } from "drizzle-orm";
import { db } from "../db";
import { profiles } from "../db/schema";
import { CITY_CENTROIDS, normalizeCity, VALID_CITIES } from "../domain/geo";
import { inrToPaise } from "../domain/pricing";
import { mergeSafetyConstraints, normalizeAllergenList } from "../domain/safety";
import type { Diet, SafetyConstraints } from "../domain/types";
import { ServiceError } from "./errors";

export interface ProfileRecord {
  userId: string;
  diet: Diet;
  allergens: string[];
  city: string;
  address: string;
  lat: number;
  lng: number;
  budgetPaise: number | null;
  isEval: boolean;
  isGuest: boolean;
}

export async function getProfile(userId: string): Promise<ProfileRecord> {
  const row = await db.query.profiles.findFirst({
    where: eq(profiles.userId, userId),
  });
  if (!row) {
    throw new ServiceError({
      code: "PROFILE_NOT_FOUND",
      message: "User profile not found.",
      nextStep: "Create or update your profile with city and dietary preferences first.",
      httpStatus: 404,
    });
  }
  return {
    userId: row.userId,
    diet: row.diet as Diet,
    allergens: row.allergens,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    budgetPaise: row.budgetPaise,
    isEval: row.isEval,
    isGuest: row.isGuest,
  };
}

export interface UpsertProfileInput {
  diet: Diet;
  allergens: string[];
  city: string;
  address?: string;
  lat?: number;
  lng?: number;
  budgetInr?: number | null;
  isEval?: boolean;
  isGuest?: boolean;
}

export async function upsertProfile(
  userId: string,
  input: UpsertProfileInput
): Promise<ProfileRecord> {
  const canonicalCity = normalizeCity(input.city);
  if (!canonicalCity) {
    throw new ServiceError({
      code: "INVALID_CITY",
      message: `Unknown city "${input.city}". Valid cities are: ${VALID_CITIES.join(", ")}.`,
      nextStep: `Provide one of the valid cities: ${VALID_CITIES.join(", ")}.`,
      httpStatus: 400,
      details: { valid_cities: VALID_CITIES },
    });
  }

  const centroid = CITY_CENTROIDS[canonicalCity];
  const lat = input.lat ?? centroid.lat;
  const lng = input.lng ?? centroid.lng;
  const address =
    input.address && input.address.trim().length > 0
      ? input.address.trim()
      : `${canonicalCity} City Center`;
  const normalizedAllergens = normalizeAllergenList(input.allergens);
  const budgetPaise =
    input.budgetInr !== undefined && input.budgetInr !== null && input.budgetInr > 0
      ? inrToPaise(input.budgetInr)
      : null;

  await db
    .insert(profiles)
    .values({
      userId,
      diet: input.diet,
      allergens: normalizedAllergens,
      city: canonicalCity,
      address,
      lat,
      lng,
      budgetPaise,
      isEval: input.isEval ?? false,
      isGuest: input.isGuest ?? false,
    })
    .onConflictDoUpdate({
      target: profiles.userId,
      set: {
        diet: input.diet,
        allergens: normalizedAllergens,
        city: canonicalCity,
        address,
        lat,
        lng,
        budgetPaise,
        updatedAt: new Date(),
      },
    });

  return getProfile(userId);
}

export async function getEffectiveConstraints(
  userId: string,
  override?: { diet?: Diet | null; allergens?: readonly string[] | null } | null
): Promise<{ profile: ProfileRecord; constraints: SafetyConstraints }> {
  const profile = await getProfile(userId);
  const constraints = mergeSafetyConstraints(
    { diet: profile.diet, allergens: profile.allergens },
    override
  );
  return { profile, constraints };
}
