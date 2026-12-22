import "dotenv/config";
import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, getPool } from "@/server/db";
import { dishes, user } from "@/server/db/schema";
import { type Clock } from "@/server/domain/types";
import { addToCart, clearCart, getCartView, updateCartItem } from "@/server/services/cart-service";
import { getRestaurantMenu, searchRestaurants } from "@/server/services/catalog-service";
import { ServiceError } from "@/server/services/errors";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "@/server/services/order-service";
import { upsertProfile } from "@/server/services/profile-service";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function fixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

describe.skipIf(!hasDatabase)("services integration (Postgres)", () => {
  const userA = `test_uA_${randomUUID()}`;
  const userB = `test_uB_${randomUUID()}`;
  const noonIst = fixedClock("2026-12-22T06:30:00Z");

  beforeAll(async () => {
    await db.insert(user).values([
      {
        id: userA,
        name: "Test User A",
        email: `${userA}@example.test`,
        emailVerified: true,
      },
      {
        id: userB,
        name: "Test User B",
        email: `${userB}@example.test`,
        emailVerified: true,
      },
    ]);

    await upsertProfile(userA, {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budgetInr: 400,
    });
    await upsertProfile(userB, {
      diet: "nonveg",
      allergens: [],
      city: "Bengaluru",
    });
  });

  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [userA, userB]));
    await getPool().end();
  });

  it("enforces safety checkpoints across search, menu, and addToCart", async () => {
    const search = await searchRestaurants(userA, { limit: 5 }, noonIst);
    expect(search.restaurants.length).toBeGreaterThan(0);
    for (const r of search.restaurants) {
      expect(r.is_open_now).toBe(true);
      expect(r.id).not.toBe("R013");
      for (const d of r.matching_dishes) {
        expect(d.veg_type).toBe("veg");
        expect(d.allergens).not.toContain("peanut");
      }
    }

    const menuR001 = await getRestaurantMenu(userA, "R001", {}, noonIst);
    expect(menuR001.excluded.some((e) => e.id === "D0002")).toBe(true);

    await expect(addToCart(userA, { dishId: "D0002", quantity: 1 }, noonIst)).rejects.toMatchObject({
      code: "DIET_VIOLATION",
    });

    await expect(addToCart(userA, { dishId: "D0156", quantity: 1 }, noonIst)).rejects.toMatchObject({
      code: "ALLERGEN_VIOLATION",
    });
  });

  it("rejects closed restaurants by flag and by clock", async () => {
    await expect(addToCart(userB, { dishId: "D0301", quantity: 1 }, noonIst)).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED",
    });

    const lateNightClosed = fixedClock("2026-12-22T20:00:00Z");
    await expect(
      addToCart(userB, { dishId: "D0001", quantity: 1 }, lateNightClosed)
    ).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED",
    });
  });

  it("enforces budget, cart restaurant conflict, preview invalidation, and user isolation", async () => {
    await clearCart(userA, noonIst);

    await expect(addToCart(userA, { dishId: "D0001", quantity: 2 }, noonIst)).rejects.toMatchObject({
      code: "OVER_BUDGET",
    });

    const cart = await addToCart(
      userA,
      { dishId: "D0001", quantity: 1 },
      noonIst
    );
    expect(cart.items).toHaveLength(1);

    await expect(addToCart(userA, { dishId: "D0153", quantity: 1 }, noonIst)).rejects.toMatchObject({
      code: "CART_RESTAURANT_CONFLICT",
    });

    const preview = await previewOrder(userA, noonIst);
    expect(preview.confirmation_id).toMatch(/^conf_/);

    await expect(placeOrder(userB, preview.confirmation_id, false, noonIst)).rejects.toMatchObject({
      code: "CONFIRMATION_NOT_FOUND",
    });

    await updateCartItem(userA, "D0001", 2, noonIst);
    await expect(placeOrder(userA, preview.confirmation_id, false, noonIst)).rejects.toMatchObject({
      code: "CONFIRMATION_INVALIDATED",
    });

    await clearCart(userA, noonIst);
  });

  it("handles concurrent placeOrder calls safely and creates exactly one order", async () => {
    await clearCart(userA, noonIst);
    await addToCart(userA, { dishId: "D0001", quantity: 1 }, noonIst);
    const preview = await previewOrder(userA, noonIst);

    const results = await Promise.allSettled([
      placeOrder(userA, preview.confirmation_id, false, noonIst),
      placeOrder(userA, preview.confirmation_id, false, noonIst),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const err = (rejected[0] as PromiseRejectedResult).reason as ServiceError;
    expect(err.code).toBe("CONFIRMATION_ALREADY_USED");
    expect(err.details?.order_id).toBe((fulfilled[0] as PromiseFulfilledResult<{ order_id: string }>).value.order_id);

    const orderId = (fulfilled[0] as PromiseFulfilledResult<{ order_id: string }>).value.order_id;

    await expect(trackOrder(userB, orderId, noonIst)).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });
    await expect(cancelOrder(userB, orderId, noonIst)).rejects.toMatchObject({
      code: "ORDER_NOT_FOUND",
    });

    const lateClock = fixedClock("2026-12-22T06:33:00Z");
    const tracked = await trackOrder(userA, orderId, lateClock);
    expect(tracked.status).toBe("PREPARING");

    await expect(cancelOrder(userA, orderId, lateClock)).rejects.toMatchObject({
      code: "ORDER_CANNOT_CANCEL",
    });

    const cartAfter = await getCartView(userA, noonIst);
    expect(cartAfter.items).toHaveLength(0);
  });

  it("enforces two-step confirmation for orders above 2000 INR even when acknowledge is true on first call", async () => {
    await clearCart(userB, noonIst);
    const expensiveDish = await db.query.dishes.findFirst({
      where: eq(dishes.restaurantId, "R001"),
    });
    expect(expensiveDish).toBeTruthy();

    await addToCart(
      userB,
      { dishId: "D0001", quantity: 8, allowOverBudget: true },
      noonIst
    );
    const preview = await previewOrder(userB, noonIst, { allowOverBudget: true });
    expect(preview.total_inr).toBeGreaterThan(2000);
    expect(preview.requires_second_confirmation).toBe(true);

    await expect(
      placeOrder(userB, preview.confirmation_id, true, noonIst)
    ).rejects.toMatchObject({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
    });

    const placed = await placeOrder(userB, preview.confirmation_id, true, noonIst);
    expect(placed.status).toBe("PLACED");
    expect(placed.total_inr).toBeGreaterThan(2000);

    const cancelled = await cancelOrder(userB, placed.order_id, noonIst);
    expect(cancelled.status).toBe("CANCELLED");
  });
});
