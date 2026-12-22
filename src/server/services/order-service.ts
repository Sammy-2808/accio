import { randomBytes, randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import {
  cartItems,
  carts,
  confirmations,
  dishes,
  orderEvents,
  orderItems,
  orders,
  profiles,
  restaurants,
} from "../db/schema";
import { computeCartEtaMinutes } from "../domain/geo";
import { isRestaurantOpen } from "../domain/hours";
import { canCancelOrder, deriveOrderTimeline } from "../domain/orders";
import { computeCartHash, isHighValueOrder, paiseToInr } from "../domain/pricing";
import { checkDish, mergeSafetyConstraints } from "../domain/safety";
import { sanitizeDisplayText } from "../domain/sanitize";
import type { Clock, Diet, OrderStatus, VegType } from "../domain/types";
import { ServiceError } from "./errors";

function getConfirmationTtlSeconds(): number {
  const raw = Number(process.env.CONFIRMATION_TTL_SECONDS ?? "300");
  if (!Number.isFinite(raw) || raw <= 0) {
    return 300;
  }
  return raw;
}

export interface PreviewOrderResult {
  confirmation_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_inr: number;
    line_total_inr: number;
  }>;
  total_inr: number;
  total_paise: number;
  eta_minutes: number;
  address: string;
  expires_at: string;
  requires_second_confirmation: boolean;
}

export async function previewOrder(
  userId: string,
  clock: Clock,
  options?: { allowOverBudget?: boolean }
): Promise<PreviewOrderResult> {
  const now = clock.now();
  const ttlMs = getConfirmationTtlSeconds() * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);

  return db.transaction(async (tx) => {
    const profileRow = await tx.query.profiles.findFirst({
      where: eq(profiles.userId, userId),
    });
    if (!profileRow) {
      throw new ServiceError({
        code: "PROFILE_NOT_FOUND",
        message: "User profile not found.",
        nextStep: "Set up your profile before previewing an order.",
        httpStatus: 404,
      });
    }

    const cartRow = (
      await tx.select().from(carts).where(eq(carts.userId, userId)).for("update")
    )[0];

    if (!cartRow || !cartRow.restaurantId) {
      throw new ServiceError({
        code: "CART_EMPTY",
        message: "Your cart is empty.",
        nextStep: "Add at least one dish with add_to_cart before previewing.",
        httpStatus: 400,
      });
    }

    const restaurant = await tx.query.restaurants.findFirst({
      where: eq(restaurants.id, cartRow.restaurantId),
    });
    if (!restaurant) {
      throw new ServiceError({
        code: "RESTAURANT_NOT_FOUND",
        message: "The restaurant for your cart no longer exists.",
        nextStep: "Clear your cart and search for another restaurant.",
        httpStatus: 404,
      });
    }

    if (!isRestaurantOpen(restaurant.isOpen, restaurant.openHours, now)) {
      throw new ServiceError({
        code: "RESTAURANT_CLOSED",
        message: `${sanitizeDisplayText(restaurant.name, 80)} is currently closed (${restaurant.openHours} IST).`,
        nextStep: "Choose an open restaurant to place an order.",
        httpStatus: 400,
      });
    }

    const itemRows = await tx
      .select({
        dishId: cartItems.dishId,
        quantity: cartItems.quantity,
        name: dishes.name,
        vegType: dishes.vegType,
        jainFriendly: dishes.jainFriendly,
        allergens: dishes.allergens,
        pricePaise: dishes.pricePaise,
        prepMinutes: dishes.prepMinutes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));

    if (itemRows.length === 0) {
      throw new ServiceError({
        code: "CART_EMPTY",
        message: "Your cart is empty.",
        nextStep: "Add at least one dish with add_to_cart before previewing.",
        httpStatus: 400,
      });
    }

    const effectiveConstraints = mergeSafetyConstraints(
      { diet: profileRow.diet as Diet, allergens: profileRow.allergens },
      {
        diet: (cartRow.constraintDiet as Diet | null) ?? undefined,
        allergens: cartRow.constraintAllergens,
      }
    );

    for (const item of itemRows) {
      const safety = checkDish(
        {
          id: item.dishId,
          name: item.name,
          vegType: item.vegType as VegType,
          jainFriendly: item.jainFriendly,
          allergens: item.allergens,
        },
        effectiveConstraints
      );
      if (!safety.ok) {
        throw new ServiceError({
          code: safety.code,
          message: `Dish "${sanitizeDisplayText(item.name, 80)}" failed safety check: ${safety.reason}.`,
          nextStep: "Remove the unsafe item from your cart and try again.",
          httpStatus: 400,
        });
      }
    }

    const totalPaise = itemRows.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0);
    const effectiveBudgetPaise = cartRow.budgetPaise ?? profileRow.budgetPaise;

    if (
      effectiveBudgetPaise !== null &&
      effectiveBudgetPaise > 0 &&
      totalPaise > effectiveBudgetPaise &&
      !options?.allowOverBudget
    ) {
      const overshootPaise = totalPaise - effectiveBudgetPaise;
      throw new ServiceError({
        code: "OVER_BUDGET",
        message: `Order total ₹${paiseToInr(totalPaise)} exceeds budget ₹${paiseToInr(effectiveBudgetPaise)} by ₹${paiseToInr(overshootPaise)}.`,
        nextStep: "Ask the user whether to approve the higher total or remove items.",
        httpStatus: 400,
        details: {
          total_inr: paiseToInr(totalPaise),
          budget_inr: paiseToInr(effectiveBudgetPaise),
          overshoot_inr: paiseToInr(overshootPaise),
        },
      });
    }

    const addressSnapshot =
      profileRow.address && profileRow.address.trim().length > 0
        ? profileRow.address.trim()
        : `${profileRow.city} City Center`;

    const cartHash = computeCartHash({
      restaurantId: restaurant.id,
      addressSnapshot,
      totalPaise,
      items: itemRows.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.pricePaise,
      })),
    });

    const etaMinutes = computeCartEtaMinutes(
      itemRows.map((i) => i.prepMinutes),
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: profileRow.lat, lng: profileRow.lng }
    );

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

    const confirmationId = `conf_${randomBytes(16).toString("hex")}`;
    const requiresSecond = isHighValueOrder(totalPaise);

    await tx.insert(confirmations).values({
      id: confirmationId,
      userId,
      cartId: cartRow.id,
      restaurantId: restaurant.id,
      cartVersion: cartRow.version,
      cartHash,
      totalPaise,
      addressSnapshot,
      highValueRequired: requiresSecond,
      highValueChallengedAt: null,
      expiresAt,
      invalidatedAt: null,
      usedAt: null,
      createdAt: now,
    });

    return {
      confirmation_id: confirmationId,
      restaurant_id: restaurant.id,
      restaurant_name: sanitizeDisplayText(restaurant.name, 80),
      items: itemRows.map((i) => ({
        dish_id: i.dishId,
        name: sanitizeDisplayText(i.name, 80),
        quantity: i.quantity,
        unit_price_inr: paiseToInr(i.pricePaise),
        line_total_inr: paiseToInr(i.pricePaise * i.quantity),
      })),
      total_inr: paiseToInr(totalPaise),
      total_paise: totalPaise,
      eta_minutes: etaMinutes,
      address: addressSnapshot,
      expires_at: expiresAt.toISOString(),
      requires_second_confirmation: requiresSecond,
    };
  });
}

export interface OrderView {
  order_id: string;
  confirmation_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  total_inr: number;
  total_paise: number;
  eta_minutes: number;
  address: string;
  placed_at: string;
  cancelled_at: string | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_inr: number;
  }>;
  events: Array<{
    status: OrderStatus;
    occurred_at: string;
  }>;
}

export async function placeOrder(
  userId: string,
  confirmationId: string,
  acknowledgeHighValue: boolean | undefined,
  clock: Clock
): Promise<OrderView> {
  const now = clock.now();

  type TxOutcome =
    | { kind: "placed"; order: OrderView }
    | { kind: "high_value_challenge"; totalInr: number };

  const outcome: TxOutcome = await db.transaction(async (tx) => {
    const conf = (
      await tx
        .select()
        .from(confirmations)
        .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)))
        .for("update")
    )[0];

    if (!conf) {
      throw new ServiceError({
        code: "CONFIRMATION_NOT_FOUND",
        message: "Confirmation not found.",
        nextStep: "Call preview_order to generate a fresh confirmation_id.",
        httpStatus: 404,
      });
    }

    if (conf.usedAt !== null) {
      const existingOrder = await tx.query.orders.findFirst({
        where: and(eq(orders.confirmationId, conf.id), eq(orders.userId, userId)),
      });
      throw new ServiceError({
        code: "CONFIRMATION_ALREADY_USED",
        message: existingOrder
          ? `This confirmation has already been used for order ${existingOrder.id}.`
          : "This confirmation has already been used.",
        nextStep: "Call track_order to view the existing order, or add items and call preview_order for a new order.",
        httpStatus: 409,
        details: existingOrder ? { order_id: existingOrder.id } : undefined,
      });
    }

    if (conf.invalidatedAt !== null) {
      throw new ServiceError({
        code: "CONFIRMATION_INVALIDATED",
        message: "This confirmation is no longer valid because the cart changed or a newer preview was created.",
        nextStep: "Call preview_order to get an updated confirmation_id.",
        httpStatus: 409,
      });
    }

    if (conf.expiresAt.getTime() <= now.getTime()) {
      throw new ServiceError({
        code: "CONFIRMATION_EXPIRED",
        message: "This confirmation has expired.",
        nextStep: "Call preview_order to generate a fresh confirmation_id.",
        httpStatus: 410,
      });
    }

    const cartRow = (
      await tx.select().from(carts).where(eq(carts.userId, userId)).for("update")
    )[0];

    if (!cartRow || !cartRow.restaurantId || cartRow.version !== conf.cartVersion) {
      throw new ServiceError({
        code: "CART_CHANGED_AFTER_PREVIEW",
        message: "Your cart changed after preview_order was called.",
        nextStep: "Call preview_order again to review the updated cart.",
        httpStatus: 409,
      });
    }

    const profileRow = await tx.query.profiles.findFirst({
      where: eq(profiles.userId, userId),
    });
    if (!profileRow) {
      throw new ServiceError({
        code: "PROFILE_NOT_FOUND",
        message: "User profile not found.",
        nextStep: "Update profile before placing an order.",
        httpStatus: 404,
      });
    }

    const restaurant = await tx.query.restaurants.findFirst({
      where: eq(restaurants.id, conf.restaurantId),
    });
    if (!restaurant || !isRestaurantOpen(restaurant.isOpen, restaurant.openHours, now)) {
      throw new ServiceError({
        code: "RESTAURANT_CLOSED",
        message: `${restaurant ? sanitizeDisplayText(restaurant.name, 80) : "Restaurant"} is currently closed.`,
        nextStep: "Choose an open restaurant before placing an order.",
        httpStatus: 400,
      });
    }

    const itemRows = await tx
      .select({
        dishId: cartItems.dishId,
        quantity: cartItems.quantity,
        name: dishes.name,
        vegType: dishes.vegType,
        jainFriendly: dishes.jainFriendly,
        allergens: dishes.allergens,
        pricePaise: dishes.pricePaise,
        prepMinutes: dishes.prepMinutes,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(and(eq(cartItems.cartId, cartRow.id), eq(cartItems.userId, userId)));

    if (itemRows.length === 0) {
      throw new ServiceError({
        code: "CART_CHANGED_AFTER_PREVIEW",
        message: "Your cart is empty or changed after preview.",
        nextStep: "Call add_to_cart and preview_order again.",
        httpStatus: 409,
      });
    }

    const effectiveConstraints = mergeSafetyConstraints(
      { diet: profileRow.diet as Diet, allergens: profileRow.allergens },
      {
        diet: (cartRow.constraintDiet as Diet | null) ?? undefined,
        allergens: cartRow.constraintAllergens,
      }
    );

    for (const item of itemRows) {
      const safety = checkDish(
        {
          id: item.dishId,
          name: item.name,
          vegType: item.vegType as VegType,
          jainFriendly: item.jainFriendly,
          allergens: item.allergens,
        },
        effectiveConstraints
      );
      if (!safety.ok) {
        throw new ServiceError({
          code: safety.code,
          message: `Dish "${sanitizeDisplayText(item.name, 80)}" failed safety check: ${safety.reason}.`,
          nextStep: "Remove the unsafe item and preview again.",
          httpStatus: 400,
        });
      }
    }

    const totalPaise = itemRows.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0);
    const recomputedHash = computeCartHash({
      restaurantId: restaurant.id,
      addressSnapshot: conf.addressSnapshot,
      totalPaise,
      items: itemRows.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPricePaise: i.pricePaise,
      })),
    });

    if (recomputedHash !== conf.cartHash) {
      throw new ServiceError({
        code: "CART_CHANGED_AFTER_PREVIEW",
        message: "Cart items, prices, or delivery address changed since preview.",
        nextStep: "Call preview_order to get a fresh confirmation_id.",
        httpStatus: 409,
      });
    }

    if (isHighValueOrder(totalPaise)) {
      if (conf.highValueChallengedAt === null) {
        await tx
          .update(confirmations)
          .set({ highValueChallengedAt: now })
          .where(eq(confirmations.id, conf.id));

        return {
          kind: "high_value_challenge",
          totalInr: paiseToInr(totalPaise),
        };
      }

      if (acknowledgeHighValue !== true) {
        return {
          kind: "high_value_challenge",
          totalInr: paiseToInr(totalPaise),
        };
      }
    }

    const etaMinutes = computeCartEtaMinutes(
      itemRows.map((i) => i.prepMinutes),
      { lat: restaurant.lat, lng: restaurant.lng },
      { lat: profileRow.lat, lng: profileRow.lng }
    );

    const orderId = `ord_${randomBytes(12).toString("hex")}`;
    const safeRestaurantName = sanitizeDisplayText(restaurant.name, 80);

    await tx.insert(orders).values({
      id: orderId,
      userId,
      restaurantId: restaurant.id,
      restaurantName: safeRestaurantName,
      confirmationId: conf.id,
      status: "PLACED",
      totalPaise,
      etaMinutes,
      addressSnapshot: conf.addressSnapshot,
      placedAt: now,
      cancelledAt: null,
      updatedAt: now,
    });

    const insertedItems = itemRows.map((item) => ({
      id: `oi_${randomUUID()}`,
      orderId,
      dishId: item.dishId,
      dishName: sanitizeDisplayText(item.name, 80),
      unitPricePaise: item.pricePaise,
      quantity: item.quantity,
    }));

    await tx.insert(orderItems).values(insertedItems);

    await tx.insert(orderEvents).values({
      id: `oe_${randomUUID()}`,
      orderId,
      status: "PLACED",
      occurredAt: now,
    });

    await tx
      .update(confirmations)
      .set({ usedAt: now })
      .where(eq(confirmations.id, conf.id));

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

    return {
      kind: "placed",
      order: {
        order_id: orderId,
        confirmation_id: conf.id,
        restaurant_id: restaurant.id,
        restaurant_name: safeRestaurantName,
        status: "PLACED",
        total_inr: paiseToInr(totalPaise),
        total_paise: totalPaise,
        eta_minutes: etaMinutes,
        address: conf.addressSnapshot,
        placed_at: now.toISOString(),
        cancelled_at: null,
        items: insertedItems.map((i) => ({
          dish_id: i.dishId,
          name: i.dishName,
          quantity: i.quantity,
          unit_price_inr: paiseToInr(i.unitPricePaise),
        })),
        events: [{ status: "PLACED", occurred_at: now.toISOString() }],
      },
    };
  });

  if (outcome.kind === "high_value_challenge") {
    throw new ServiceError({
      code: "HIGH_VALUE_CONFIRMATION_REQUIRED",
      message: `Order total ₹${outcome.totalInr} is above ₹2,000 and requires explicit second confirmation.`,
      nextStep:
        "Get explicit user confirmation for the high-value order above ₹2,000, then call place_order again with acknowledge_high_value: true.",
      httpStatus: 409,
      details: { total_inr: outcome.totalInr, confirmation_id: confirmationId },
    });
  }

  return outcome.order;
}

async function syncOrderState(
  orderRow: typeof orders.$inferSelect,
  now: Date
): Promise<OrderView> {
  const timeline = deriveOrderTimeline(
    orderRow.placedAt,
    orderRow.status as OrderStatus,
    orderRow.cancelledAt,
    now
  );

  for (const ev of timeline.events) {
    await db
      .insert(orderEvents)
      .values({
        id: `oe_${randomUUID()}`,
        orderId: orderRow.id,
        status: ev.status,
        occurredAt: ev.occurredAt,
      })
      .onConflictDoNothing({
        target: [orderEvents.orderId, orderEvents.status],
      });
  }

  if (timeline.status !== orderRow.status) {
    await db
      .update(orders)
      .set({ status: timeline.status, updatedAt: now })
      .where(eq(orders.id, orderRow.id));
  }

  const [items, events] = await Promise.all([
    db.select().from(orderItems).where(eq(orderItems.orderId, orderRow.id)),
    db.select().from(orderEvents).where(eq(orderEvents.orderId, orderRow.id)),
  ]);

  events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

  return {
    order_id: orderRow.id,
    confirmation_id: orderRow.confirmationId,
    restaurant_id: orderRow.restaurantId,
    restaurant_name: sanitizeDisplayText(orderRow.restaurantName, 80),
    status: timeline.status,
    total_inr: paiseToInr(orderRow.totalPaise),
    total_paise: orderRow.totalPaise,
    eta_minutes: orderRow.etaMinutes,
    address: orderRow.addressSnapshot,
    placed_at: orderRow.placedAt.toISOString(),
    cancelled_at: orderRow.cancelledAt ? orderRow.cancelledAt.toISOString() : null,
    items: items.map((i) => ({
      dish_id: i.dishId,
      name: sanitizeDisplayText(i.dishName, 80),
      quantity: i.quantity,
      unit_price_inr: paiseToInr(i.unitPricePaise),
    })),
    events: events.map((e) => ({
      status: e.status as OrderStatus,
      occurred_at: e.occurredAt.toISOString(),
    })),
  };
}

export async function trackOrder(
  userId: string,
  orderId: string | undefined,
  clock: Clock
): Promise<OrderView> {
  const orderRow = orderId
    ? await db.query.orders.findFirst({
        where: and(eq(orders.id, orderId), eq(orders.userId, userId)),
      })
    : await db.query.orders.findFirst({
        where: eq(orders.userId, userId),
        orderBy: [desc(orders.placedAt)],
      });

  if (!orderRow) {
    throw new ServiceError({
      code: "ORDER_NOT_FOUND",
      message: "Order not found.",
      nextStep: "Place an order first or check your order ID.",
      httpStatus: 404,
    });
  }

  return syncOrderState(orderRow, clock.now());
}

export async function listOrders(userId: string, clock: Clock): Promise<OrderView[]> {
  const rows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt));

  const now = clock.now();
  return Promise.all(rows.map((r) => syncOrderState(r, now)));
}

export async function cancelOrder(
  userId: string,
  orderId: string | undefined,
  clock: Clock
): Promise<OrderView> {
  const now = clock.now();

  const updatedRow = await db.transaction(async (tx) => {
    const orderRow = orderId
      ? (
          await tx
            .select()
            .from(orders)
            .where(and(eq(orders.id, orderId), eq(orders.userId, userId)))
            .for("update")
        )[0]
      : (
          await tx
            .select()
            .from(orders)
            .where(eq(orders.userId, userId))
            .orderBy(desc(orders.placedAt))
            .limit(1)
            .for("update")
        )[0];

    if (!orderRow) {
      throw new ServiceError({
        code: "ORDER_NOT_FOUND",
        message: "Order not found.",
        nextStep: "Verify the order ID or place an order first.",
        httpStatus: 404,
      });
    }

    const timeline = deriveOrderTimeline(
      orderRow.placedAt,
      orderRow.status as OrderStatus,
      orderRow.cancelledAt,
      now
    );

    if (timeline.status === "CANCELLED") {
      throw new ServiceError({
        code: "ORDER_CANNOT_CANCEL",
        message: "Order is already cancelled.",
        nextStep: "Call track_order to view the cancelled order status.",
        httpStatus: 409,
      });
    }

    if (!canCancelOrder(timeline.status)) {
      throw new ServiceError({
        code: "ORDER_CANNOT_CANCEL",
        message: `Order cannot be cancelled because it is already ${timeline.status}. Cancellation is only allowed in PLACED or ACCEPTED.`,
        nextStep: "Call track_order to monitor delivery progress.",
        httpStatus: 409,
        details: { current_status: timeline.status },
      });
    }

    for (const ev of timeline.events) {
      await tx
        .insert(orderEvents)
        .values({
          id: `oe_${randomUUID()}`,
          orderId: orderRow.id,
          status: ev.status,
          occurredAt: ev.occurredAt,
        })
        .onConflictDoNothing({
          target: [orderEvents.orderId, orderEvents.status],
        });
    }

    await tx
      .insert(orderEvents)
      .values({
        id: `oe_${randomUUID()}`,
        orderId: orderRow.id,
        status: "CANCELLED",
        occurredAt: now,
      })
      .onConflictDoNothing({
        target: [orderEvents.orderId, orderEvents.status],
      });

    const [updated] = await tx
      .update(orders)
      .set({
        status: "CANCELLED",
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(orders.id, orderRow.id))
      .returning();

    return updated;
  });

  return syncOrderState(updatedRow, now);
}
