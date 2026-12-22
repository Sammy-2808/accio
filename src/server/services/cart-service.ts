import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { cartItems, carts, confirmations, dishes, profiles, restaurants } from "../db/schema";
import { computeCartEtaMinutes } from "../domain/geo";
import { isRestaurantOpen } from "../domain/hours";
import { inrToPaise, paiseToInr } from "../domain/pricing";
import { checkDish, mergeSafetyConstraints } from "../domain/safety";
import { sanitizeDisplayText } from "../domain/sanitize";
import type { Clock, Diet, VegType } from "../domain/types";
import { ServiceError } from "./errors";
import { getProfile } from "./profile-service";

export interface CartItemView {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price_inr: number;
  unit_price_paise: number;
  line_total_inr: number;
  line_total_paise: number;
  veg_type: VegType;
  spice_level: number;
}

export interface CartView {
  cart_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  version: number;
  items: CartItemView[];
  total_inr: number;
  total_paise: number;
  eta_minutes: number | null;
  effective_diet: Diet;
  effective_excluded_allergens: string[];
  budget_inr: number | null;
}

export async function getCartView(userId: string, clock: Clock): Promise<CartView> {
  const profile = await getProfile(userId);
  const cart = await db.query.carts.findFirst({
    where: eq(carts.userId, userId),
  });

  const effectiveConstraints = mergeSafetyConstraints(
    { diet: profile.diet, allergens: profile.allergens },
    cart
      ? {
          diet: (cart.constraintDiet as Diet | null) ?? undefined,
          allergens: cart.constraintAllergens,
        }
      : undefined
  );

  const effectiveBudgetPaise = cart?.budgetPaise ?? profile.budgetPaise ?? null;

  if (!cart || !cart.restaurantId) {
    return {
      cart_id: cart?.id ?? "",
      restaurant_id: null,
      restaurant_name: null,
      version: cart?.version ?? 1,
      items: [],
      total_inr: 0,
      total_paise: 0,
      eta_minutes: null,
      effective_diet: effectiveConstraints.diet,
      effective_excluded_allergens: effectiveConstraints.allergens,
      budget_inr: effectiveBudgetPaise ? paiseToInr(effectiveBudgetPaise) : null,
    };
  }

  const restaurant = await db.query.restaurants.findFirst({
    where: eq(restaurants.id, cart.restaurantId),
  });

  const rows = await db
    .select({
      itemId: cartItems.id,
      dishId: cartItems.dishId,
      quantity: cartItems.quantity,
      name: dishes.name,
      pricePaise: dishes.pricePaise,
      prepMinutes: dishes.prepMinutes,
      vegType: dishes.vegType,
      spiceLevel: dishes.spiceLevel,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .where(and(eq(cartItems.cartId, cart.id), eq(cartItems.userId, userId)));

  if (rows.length === 0) {
    return {
      cart_id: cart.id,
      restaurant_id: null,
      restaurant_name: null,
      version: cart.version,
      items: [],
      total_inr: 0,
      total_paise: 0,
      eta_minutes: null,
      effective_diet: effectiveConstraints.diet,
      effective_excluded_allergens: effectiveConstraints.allergens,
      budget_inr: effectiveBudgetPaise ? paiseToInr(effectiveBudgetPaise) : null,
    };
  }

  const totalPaise = rows.reduce((sum, r) => sum + r.pricePaise * r.quantity, 0);
  const etaMinutes = restaurant
    ? computeCartEtaMinutes(
        rows.map((r) => r.prepMinutes),
        { lat: restaurant.lat, lng: restaurant.lng },
        { lat: profile.lat, lng: profile.lng }
      )
    : null;

  void clock;

  return {
    cart_id: cart.id,
    restaurant_id: cart.restaurantId,
    restaurant_name: restaurant ? sanitizeDisplayText(restaurant.name, 80) : null,
    version: cart.version,
    items: rows.map((r) => ({
      dish_id: r.dishId,
      name: sanitizeDisplayText(r.name, 80),
      quantity: r.quantity,
      unit_price_inr: paiseToInr(r.pricePaise),
      unit_price_paise: r.pricePaise,
      line_total_inr: paiseToInr(r.pricePaise * r.quantity),
      line_total_paise: r.pricePaise * r.quantity,
      veg_type: r.vegType as VegType,
      spice_level: r.spiceLevel,
    })),
    total_inr: paiseToInr(totalPaise),
    total_paise: totalPaise,
    eta_minutes: etaMinutes,
    effective_diet: effectiveConstraints.diet,
    effective_excluded_allergens: effectiveConstraints.allergens,
    budget_inr: effectiveBudgetPaise ? paiseToInr(effectiveBudgetPaise) : null,
  };
}

export interface AddToCartInput {
  dishId: string;
  quantity?: number;
  budgetInr?: number;
  allowOverBudget?: boolean;
  diet?: Diet;
  excludeAllergens?: string[];
  replaceCart?: boolean;
}

export async function addToCart(
  userId: string,
  input: AddToCartInput,
  clock: Clock
): Promise<CartView> {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 50) {
    throw new ServiceError({
      code: "VALIDATION_ERROR",
      message: "Quantity must be a positive integer between 1 and 50.",
      nextStep: "Pass a valid integer quantity between 1 and 50.",
      httpStatus: 400,
    });
  }

  const now = clock.now();

  await db.transaction(async (tx) => {
    const profileRow = await tx.query.profiles.findFirst({
      where: eq(profiles.userId, userId),
    });
    if (!profileRow) {
      throw new ServiceError({
        code: "PROFILE_NOT_FOUND",
        message: "User profile not found.",
        nextStep: "Set up user profile before adding items to cart.",
        httpStatus: 404,
      });
    }

    const dish = await tx.query.dishes.findFirst({
      where: eq(dishes.id, input.dishId),
    });
    if (!dish) {
      throw new ServiceError({
        code: "DISH_NOT_FOUND",
        message: `Dish "${input.dishId}" was not found.`,
        nextStep: "Search for dishes using search_restaurants or get_menu to get a valid dish_id.",
        httpStatus: 404,
      });
    }

    const restaurant = await tx.query.restaurants.findFirst({
      where: eq(restaurants.id, dish.restaurantId),
    });
    if (!restaurant) {
      throw new ServiceError({
        code: "RESTAURANT_NOT_FOUND",
        message: "Restaurant for this dish was not found.",
        nextStep: "Search for another restaurant.",
        httpStatus: 404,
      });
    }

    if (!isRestaurantOpen(restaurant.isOpen, restaurant.openHours, now)) {
      throw new ServiceError({
        code: "RESTAURANT_CLOSED",
        message: `${sanitizeDisplayText(restaurant.name, 80)} is currently closed (${restaurant.openHours} IST).`,
        nextStep: "Search for open restaurants and choose a dish from an open restaurant.",
        httpStatus: 400,
      });
    }

    let cartRow = (
      await tx.select().from(carts).where(eq(carts.userId, userId)).for("update")
    )[0];

    if (!cartRow) {
      const inserted = await tx
        .insert(carts)
        .values({
          id: `cart_${randomUUID()}`,
          userId,
          restaurantId: null,
          version: 1,
          constraintDiet: null,
          constraintAllergens: [],
          budgetPaise: null,
          updatedAt: now,
        })
        .returning();
      cartRow = inserted[0];
    }

    const effectiveConstraints = mergeSafetyConstraints(
      mergeSafetyConstraints(
        { diet: profileRow.diet as Diet, allergens: profileRow.allergens },
        {
          diet: (cartRow.constraintDiet as Diet | null) ?? undefined,
          allergens: cartRow.constraintAllergens,
        }
      ),
      {
        diet: input.diet,
        allergens: input.excludeAllergens,
      }
    );

    const safety = checkDish(
      {
        id: dish.id,
        name: dish.name,
        vegType: dish.vegType as VegType,
        jainFriendly: dish.jainFriendly,
        allergens: dish.allergens,
      },
      effectiveConstraints
    );

    if (!safety.ok) {
      throw new ServiceError({
        code: safety.code,
        message: `Cannot add "${sanitizeDisplayText(dish.name, 80)}": ${safety.reason}.`,
        nextStep: "Pick a dish that matches your diet and allergen restrictions.",
        httpStatus: 400,
      });
    }

    const existingItems = await tx
      .select({
        id: cartItems.id,
        dishId: cartItems.dishId,
        quantity: cartItems.quantity,
        pricePaise: dishes.pricePaise,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));

    let replacing = false;
    if (
      existingItems.length > 0 &&
      cartRow.restaurantId &&
      cartRow.restaurantId !== restaurant.id
    ) {
      if (!input.replaceCart) {
        throw new ServiceError({
          code: "CART_RESTAURANT_CONFLICT",
          message:
            "Your cart already contains items from another restaurant. Only one restaurant per cart is allowed.",
          nextStep:
            "Ask the user whether to replace the existing cart, then call add_to_cart with replace_cart: true.",
          httpStatus: 409,
          details: { current_restaurant_id: cartRow.restaurantId, new_restaurant_id: restaurant.id },
        });
      }
      await tx
        .delete(cartItems)
        .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));
      replacing = true;
    }

    const activeItems = replacing ? [] : existingItems;
    const existingTotalPaise = activeItems.reduce(
      (sum, item) => sum + item.pricePaise * item.quantity,
      0
    );
    const newTotalPaise = existingTotalPaise + dish.pricePaise * quantity;

    const effectiveBudgetPaise =
      input.budgetInr !== undefined
        ? inrToPaise(input.budgetInr)
        : cartRow.budgetPaise ?? profileRow.budgetPaise;

    if (
      effectiveBudgetPaise !== null &&
      effectiveBudgetPaise > 0 &&
      newTotalPaise > effectiveBudgetPaise &&
      !input.allowOverBudget
    ) {
      const overshootPaise = newTotalPaise - effectiveBudgetPaise;
      throw new ServiceError({
        code: "OVER_BUDGET",
        message: `Cart total ₹${paiseToInr(newTotalPaise)} exceeds your budget of ₹${paiseToInr(effectiveBudgetPaise)} by ₹${paiseToInr(overshootPaise)}.`,
        nextStep:
          "Ask the user if they want to exceed their budget or choose a cheaper dish. Only pass allow_over_budget: true after explicit user consent.",
        httpStatus: 400,
        details: {
          total_inr: paiseToInr(newTotalPaise),
          budget_inr: paiseToInr(effectiveBudgetPaise),
          overshoot_inr: paiseToInr(overshootPaise),
        },
      });
    }

    const existingDishItem = activeItems.find((i) => i.dishId === dish.id);
    if (existingDishItem) {
      await tx
        .update(cartItems)
        .set({ quantity: existingDishItem.quantity + quantity })
        .where(eq(cartItems.id, existingDishItem.id));
    } else {
      await tx.insert(cartItems).values({
        id: `ci_${randomUUID()}`,
        cartId: cartRow.id,
        userId,
        dishId: dish.id,
        quantity,
      });
    }

    await tx
      .update(carts)
      .set({
        restaurantId: restaurant.id,
        version: cartRow.version + 1,
        constraintDiet: effectiveConstraints.diet,
        constraintAllergens: effectiveConstraints.allergens,
        budgetPaise: effectiveBudgetPaise,
        updatedAt: now,
      })
      .where(eq(carts.id, cartRow.id));

    await tx
      .update(confirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(confirmations.userId, userId),
          isNull(confirmations.usedAt),
          isNull(confirmations.invalidatedAt)
        )
      );
  });

  return getCartView(userId, clock);
}

export async function updateCartItem(
  userId: string,
  dishId: string,
  quantity: number,
  clock: Clock
): Promise<CartView> {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    throw new ServiceError({
      code: "VALIDATION_ERROR",
      message: "Quantity must be an integer between 0 and 50.",
      nextStep: "Pass quantity 0 to remove the item or 1..50 to update.",
      httpStatus: 400,
    });
  }

  const now = clock.now();

  await db.transaction(async (tx) => {
    const cartRow = (
      await tx.select().from(carts).where(eq(carts.userId, userId)).for("update")
    )[0];

    if (!cartRow) {
      throw new ServiceError({
        code: "CART_EMPTY",
        message: "Your cart is empty.",
        nextStep: "Use add_to_cart to add a dish first.",
        httpStatus: 404,
      });
    }

    const item = await tx.query.cartItems.findFirst({
      where: and(
        eq(cartItems.cartId, cartRow.id),
        eq(cartItems.userId, userId),
        eq(cartItems.dishId, dishId)
      ),
    });

    if (!item) {
      throw new ServiceError({
        code: "CART_ITEM_NOT_FOUND",
        message: `Dish "${dishId}" is not in your cart.`,
        nextStep: "Call view_cart to inspect current items in the cart.",
        httpStatus: 404,
      });
    }

    if (quantity === 0) {
      await tx.delete(cartItems).where(eq(cartItems.id, item.id));
    } else {
      await tx.update(cartItems).set({ quantity }).where(eq(cartItems.id, item.id));
    }

    const remaining = await tx
      .select({ id: cartItems.id })
      .from(cartItems)
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));

    await tx
      .update(carts)
      .set({
        restaurantId: remaining.length === 0 ? null : cartRow.restaurantId,
        version: cartRow.version + 1,
        updatedAt: now,
      })
      .where(eq(carts.id, cartRow.id));

    await tx
      .update(confirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(confirmations.userId, userId),
          isNull(confirmations.usedAt),
          isNull(confirmations.invalidatedAt)
        )
      );
  });

  return getCartView(userId, clock);
}

export async function clearCart(userId: string, clock: Clock): Promise<CartView> {
  const now = clock.now();
  await db.transaction(async (tx) => {
    const cartRow = (
      await tx.select().from(carts).where(eq(carts.userId, userId)).for("update")
    )[0];
    if (!cartRow) {
      return;
    }
    await tx
      .delete(cartItems)
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));
    await tx
      .update(carts)
      .set({
        restaurantId: null,
        version: cartRow.version + 1,
        constraintDiet: null,
        constraintAllergens: [],
        budgetPaise: null,
        updatedAt: now,
      })
      .where(eq(carts.id, cartRow.id));
    await tx
      .update(confirmations)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(confirmations.userId, userId),
          isNull(confirmations.usedAt),
          isNull(confirmations.invalidatedAt)
        )
      );
  });

  return getCartView(userId, clock);
}
