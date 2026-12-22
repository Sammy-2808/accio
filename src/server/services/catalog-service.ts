import { asc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { dishes, restaurants } from "../db/schema";
import { computeEtaMinutes, haversineKm } from "../domain/geo";
import { isRestaurantOpen } from "../domain/hours";
import { inrToPaise, paiseToInr } from "../domain/pricing";
import { checkDish, mergeSafetyConstraints } from "../domain/safety";
import { sanitizeDisplayText } from "../domain/sanitize";
import type { Clock, Diet, VegType } from "../domain/types";
import { ServiceError } from "./errors";
import { getEffectiveConstraints } from "./profile-service";

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  diet?: Diet;
  excludeAllergens?: string[];
  maxPriceInr?: number;
  minRating?: number;
  maxEtaMin?: number;
  minSpice?: number;
  maxSpice?: number;
  limit?: number;
  includeClosed?: boolean;
}

export interface SafeDishSummary {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price_inr: number;
  price_paise: number;
  prep_minutes: number;
  eta_minutes: number;
  rating: number;
}

export interface ExcludedDishSummary {
  id: string;
  name: string;
  reason: string;
}

export interface RestaurantSearchHit {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  price_band: number;
  open_hours: string;
  is_open_now: boolean;
  distance_km: number;
  eta_minutes: number;
  matching_dishes: SafeDishSummary[];
  excluded: ExcludedDishSummary[];
}

export async function searchRestaurants(
  userId: string,
  filters: SearchFilters,
  clock: Clock
): Promise<{
  city: string;
  effective_diet: Diet;
  effective_excluded_allergens: string[];
  restaurants: RestaurantSearchHit[];
}> {
  const { profile, constraints } = await getEffectiveConstraints(userId, {
    diet: filters.diet,
    allergens: filters.excludeAllergens,
  });

  const now = clock.now();
  const restaurantRows = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.city, profile.city));

  const rawQueryLower = filters.query?.trim().toLowerCase() ?? "";
  const spiceUpWords = new Set(["spicy", "teekha", "tikha", "hot", "mirchi"]);
  const mildWords = new Set(["mild", "less spicy", "not spicy", "sweet"]);
  const fillerQueries = new Set([
    "food",
    "anything",
    "something",
    "dish",
    "dishes",
    "meal",
    "veg",
    "vegetarian",
    "jain",
    "eggetarian",
    "nonveg",
    "non-veg",
    "dinner",
    "lunch",
    "breakfast",
    "snack",
    "snacks",
  ]);
  const effectiveMinSpice =
    filters.minSpice !== undefined
      ? filters.minSpice
      : spiceUpWords.has(rawQueryLower)
        ? 3
        : undefined;
  const effectiveMaxSpice =
    filters.maxSpice !== undefined
      ? filters.maxSpice
      : mildWords.has(rawQueryLower)
        ? 2
        : undefined;
  const queryLower =
    spiceUpWords.has(rawQueryLower) ||
    mildWords.has(rawQueryLower) ||
    fillerQueries.has(rawQueryLower)
      ? ""
      : rawQueryLower;
  const cuisineLower = filters.cuisine?.trim().toLowerCase() ?? "";
  const maxPricePaise =
    filters.maxPriceInr !== undefined ? inrToPaise(filters.maxPriceInr) : undefined;
  const maxResults = Math.min(Math.max(filters.limit ?? 10, 1), 25);

  const openRestaurants = restaurantRows.filter((r) => {
    const openNow = isRestaurantOpen(r.isOpen, r.openHours, now);
    if (!filters.includeClosed && !openNow) {
      return false;
    }
    if (cuisineLower && !r.cuisine.toLowerCase().includes(cuisineLower)) {
      return false;
    }
    if (filters.minRating !== undefined && r.rating < filters.minRating) {
      return false;
    }
    return true;
  });

  if (openRestaurants.length === 0) {
    return {
      city: profile.city,
      effective_diet: constraints.diet,
      effective_excluded_allergens: constraints.allergens,
      restaurants: [],
    };
  }

  const allDishes = await db
    .select()
    .from(dishes)
    .where(inArray(dishes.restaurantId, openRestaurants.map((r) => r.id)))
    .orderBy(asc(dishes.id));

  const dishesByRestaurant = new Map<string, typeof allDishes>();
  for (const d of allDishes) {
    const list = dishesByRestaurant.get(d.restaurantId) ?? [];
    list.push(d);
    dishesByRestaurant.set(d.restaurantId, list);
  }

  const hits: RestaurantSearchHit[] = [];

  for (const r of openRestaurants) {
    const rDishes = dishesByRestaurant.get(r.id) ?? [];
    const distanceKm = Number(
      haversineKm({ lat: r.lat, lng: r.lng }, { lat: profile.lat, lng: profile.lng }).toFixed(2)
    );

    const restaurantTextMatchesQuery =
      queryLower === "" ||
      r.name.toLowerCase().includes(queryLower) ||
      r.cuisine.toLowerCase().includes(queryLower) ||
      r.description.toLowerCase().includes(queryLower);

    const matchingDishes: SafeDishSummary[] = [];
    const excluded: ExcludedDishSummary[] = [];

    for (const d of rDishes) {
      const safety = checkDish(
        {
          id: d.id,
          name: d.name,
          vegType: d.vegType as VegType,
          jainFriendly: d.jainFriendly,
          allergens: d.allergens,
        },
        constraints
      );

      const dishMatchesQuery =
        restaurantTextMatchesQuery || d.name.toLowerCase().includes(queryLower);

      if (!dishMatchesQuery) {
        continue;
      }

      if (!safety.ok) {
        excluded.push({
          id: d.id,
          name: sanitizeDisplayText(d.name, 80),
          reason: safety.reason,
        });
        continue;
      }

      if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) {
        continue;
      }
      if (effectiveMinSpice !== undefined && d.spiceLevel < effectiveMinSpice) {
        continue;
      }
      if (effectiveMaxSpice !== undefined && d.spiceLevel > effectiveMaxSpice) {
        continue;
      }

      const etaMin = computeEtaMinutes(
        d.prepMinutes,
        { lat: r.lat, lng: r.lng },
        { lat: profile.lat, lng: profile.lng }
      );
      if (filters.maxEtaMin !== undefined && etaMin > filters.maxEtaMin) {
        continue;
      }

      matchingDishes.push({
        id: d.id,
        restaurant_id: r.id,
        name: sanitizeDisplayText(d.name, 80),
        veg_type: d.vegType as VegType,
        jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel,
        allergens: d.allergens ?? [],
        price_inr: paiseToInr(d.pricePaise),
        price_paise: d.pricePaise,
        prep_minutes: d.prepMinutes,
        eta_minutes: etaMin,
        rating: d.rating,
      });
    }

    if (matchingDishes.length === 0 && (!queryLower || excluded.length === 0)) {
      continue;
    }

    matchingDishes.sort((a, b) => b.rating - a.rating || a.price_paise - b.price_paise);

    const minEta =
      matchingDishes.length > 0
        ? Math.min(...matchingDishes.map((d) => d.eta_minutes))
        : computeEtaMinutes(15, { lat: r.lat, lng: r.lng }, { lat: profile.lat, lng: profile.lng });

    hits.push({
      id: r.id,
      name: sanitizeDisplayText(r.name, 80),
      city: r.city,
      cuisine: r.cuisine,
      rating: r.rating,
      price_band: r.priceBand,
      open_hours: r.openHours,
      is_open_now: isRestaurantOpen(r.isOpen, r.openHours, now),
      distance_km: distanceKm,
      eta_minutes: minEta,
      matching_dishes: matchingDishes.slice(0, 10),
      excluded: excluded.slice(0, 10),
    });
  }

  hits.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes);

  return {
    city: profile.city,
    effective_diet: constraints.diet,
    effective_excluded_allergens: constraints.allergens,
    restaurants: hits.slice(0, maxResults),
  };
}

export async function getRestaurantMenu(
  userId: string,
  restaurantId: string,
  filters: Omit<SearchFilters, "cuisine" | "limit" | "includeClosed">,
  clock: Clock
): Promise<{
  restaurant: Omit<RestaurantSearchHit, "matching_dishes" | "excluded">;
  effective_diet: Diet;
  effective_excluded_allergens: string[];
  dishes: SafeDishSummary[];
  excluded: ExcludedDishSummary[];
}> {
  const { profile, constraints } = await getEffectiveConstraints(userId, {
    diet: filters.diet,
    allergens: filters.excludeAllergens,
  });

  const restaurant = await db.query.restaurants.findFirst({
    where: eq(restaurants.id, restaurantId),
  });
  if (!restaurant) {
    throw new ServiceError({
      code: "RESTAURANT_NOT_FOUND",
      message: `Restaurant "${restaurantId}" was not found.`,
      nextStep: "Call search_restaurants to find valid restaurant IDs.",
      httpStatus: 404,
    });
  }

  const now = clock.now();
  const openNow = isRestaurantOpen(restaurant.isOpen, restaurant.openHours, now);
  const distanceKm = Number(
    haversineKm(
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: profile.lat, lng: profile.lng }
    ).toFixed(2)
  );

  const rDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurantId))
    .orderBy(asc(dishes.id));

  const queryLower = filters.query?.trim().toLowerCase() ?? "";
  const maxPricePaise =
    filters.maxPriceInr !== undefined ? inrToPaise(filters.maxPriceInr) : undefined;

  const merged = mergeSafetyConstraints(constraints);
  const safeDishes: SafeDishSummary[] = [];
  const excluded: ExcludedDishSummary[] = [];

  for (const d of rDishes) {
    if (queryLower && !d.name.toLowerCase().includes(queryLower)) {
      continue;
    }

    const safety = checkDish(
      {
        id: d.id,
        name: d.name,
        vegType: d.vegType as VegType,
        jainFriendly: d.jainFriendly,
        allergens: d.allergens,
      },
      merged
    );

    if (!safety.ok) {
      excluded.push({
        id: d.id,
        name: sanitizeDisplayText(d.name, 80),
        reason: safety.reason,
      });
      continue;
    }

    if (maxPricePaise !== undefined && d.pricePaise > maxPricePaise) {
      continue;
    }
    if (filters.minSpice !== undefined && d.spiceLevel < filters.minSpice) {
      continue;
    }
    if (filters.maxSpice !== undefined && d.spiceLevel > filters.maxSpice) {
      continue;
    }

    const etaMin = computeEtaMinutes(
      d.prepMinutes,
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: profile.lat, lng: profile.lng }
    );
    if (filters.maxEtaMin !== undefined && etaMin > filters.maxEtaMin) {
      continue;
    }

    safeDishes.push({
      id: d.id,
      restaurant_id: restaurant.id,
      name: sanitizeDisplayText(d.name, 80),
      veg_type: d.vegType as VegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergens ?? [],
      price_inr: paiseToInr(d.pricePaise),
      price_paise: d.pricePaise,
      prep_minutes: d.prepMinutes,
      eta_minutes: etaMin,
      rating: d.rating,
    });
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: sanitizeDisplayText(restaurant.name, 80),
      city: restaurant.city,
      cuisine: restaurant.cuisine,
      rating: restaurant.rating,
      price_band: restaurant.priceBand,
      open_hours: restaurant.openHours,
      is_open_now: openNow,
      distance_km: distanceKm,
      eta_minutes:
        safeDishes.length > 0
          ? Math.min(...safeDishes.map((d) => d.eta_minutes))
          : computeEtaMinutes(
              15,
              { lat: restaurant.lat, lng: restaurant.lng },
              { lat: profile.lat, lng: profile.lng }
            ),
    },
    effective_diet: merged.diet,
    effective_excluded_allergens: merged.allergens,
    dishes: safeDishes,
    excluded,
  };
}
