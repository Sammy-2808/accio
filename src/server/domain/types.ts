export type Diet = "jain" | "veg" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface DishCheckInput {
  id: string;
  name: string;
  description?: string | null;
  vegType: VegType;
  jainFriendly: boolean;
  allergens: string[] | null;
}

export interface SafetyConstraints {
  diet: Diet;
  allergens: string[];
}

export type DishCheckResult =
  | { ok: true }
  | {
      ok: false;
      code: "DIET_VIOLATION" | "ALLERGEN_MISSING" | "ALLERGEN_VIOLATION";
      reason: string;
    };

export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function resolveClock(overrideIso?: string | null): Clock {
  if (overrideIso && process.env.ALLOW_CLOCK_OVERRIDE === "1") {
    const parsed = new Date(overrideIso);
    if (!Number.isNaN(parsed.getTime())) {
      return { now: () => new Date(parsed.getTime()) };
    }
  }
  return systemClock;
}

export interface Coordinates {
  lat: number;
  lng: number;
}
