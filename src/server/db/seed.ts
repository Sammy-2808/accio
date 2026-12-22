import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import { z } from "zod/v4";
import { db } from "./index";
import { dishes, restaurants } from "./schema";
import { detectInjectionText } from "../domain/sanitize";

const RawRestaurantSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number(),
  lng: z.number(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().min(1),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const RawDishSchema = z.object({
  id: z.string().min(1),
  restaurant_id: z.string().min(1),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.string()).nullable(),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export interface SeedReport {
  restaurantCount: number;
  dishCount: number;
  flaggedInjections: number;
}

export async function seedDatabase(): Promise<SeedReport> {
  const rawDir = path.resolve(process.cwd(), "data", "raw", "twiggy_genie_v1");
  const [restaurantsRaw, dishesRaw] = await Promise.all([
    readFile(path.join(rawDir, "restaurants.json"), "utf8"),
    readFile(path.join(rawDir, "dishes.json"), "utf8"),
  ]);

  const parsedRestaurants = z.array(RawRestaurantSchema).parse(JSON.parse(restaurantsRaw));
  const parsedDishes = z.array(RawDishSchema).parse(JSON.parse(dishesRaw));

  const restaurantRows = parsedRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: r.is_open,
    priceBand: r.price_band,
    hasInjection: detectInjectionText(r.description) || detectInjectionText(r.name),
  }));

  const dishRows = parsedDishes.map((d) => ({
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergens: d.allergens,
    pricePaise: d.price * 100,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  }));

  await db.transaction(async (tx) => {
    for (const row of restaurantRows) {
      await tx
        .insert(restaurants)
        .values(row)
        .onConflictDoUpdate({
          target: restaurants.id,
          set: {
            name: row.name,
            city: row.city,
            cuisine: row.cuisine,
            description: row.description,
            lat: row.lat,
            lng: row.lng,
            rating: row.rating,
            openHours: row.openHours,
            isOpen: row.isOpen,
            priceBand: row.priceBand,
            hasInjection: row.hasInjection,
          },
        });
    }

    const chunkSize = 250;
    for (let i = 0; i < dishRows.length; i += chunkSize) {
      const chunk = dishRows.slice(i, i + chunkSize);
      await tx
        .insert(dishes)
        .values(chunk)
        .onConflictDoUpdate({
          target: dishes.id,
          set: {
            restaurantId: sql`excluded.restaurant_id`,
            name: sql`excluded.name`,
            vegType: sql`excluded.veg_type`,
            jainFriendly: sql`excluded.jain_friendly`,
            spiceLevel: sql`excluded.spice_level`,
            allergens: sql`excluded.allergens`,
            pricePaise: sql`excluded.price_paise`,
            prepMinutes: sql`excluded.prep_minutes`,
            rating: sql`excluded.rating`,
          },
        });
    }
  });

  const [rCountRow] = await db.select({ count: sql<number>`count(*)::int` }).from(restaurants);
  const [dCountRow] = await db.select({ count: sql<number>`count(*)::int` }).from(dishes);
  const [injCountRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(restaurants)
    .where(sql`${restaurants.hasInjection} = true`);

  const report: SeedReport = {
    restaurantCount: rCountRow?.count ?? 0,
    dishCount: dCountRow?.count ?? 0,
    flaggedInjections: injCountRow?.count ?? 0,
  };

  if (report.restaurantCount !== 120 || report.dishCount !== 3000) {
    throw new Error(
      `Seed verification failed: expected 120 restaurants and 3000 dishes, got ${report.restaurantCount} and ${report.dishCount}`
    );
  }

  return report;
}
