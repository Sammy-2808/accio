import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)]
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)]
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)]
);

export const profiles = pgTable(
  "profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    diet: text("diet").notNull().default("veg"),
    allergens: text("allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    city: text("city").notNull(),
    address: text("address").notNull().default(""),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    budgetPaise: integer("budget_paise"),
    isEval: boolean("is_eval").notNull().default(false),
    isGuest: boolean("is_guest").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      "profiles_diet_check",
      sql`${table.diet} IN ('veg', 'jain', 'eggetarian', 'nonveg')`
    ),
    check(
      "profiles_budget_paise_check",
      sql`${table.budgetPaise} IS NULL OR ${table.budgetPaise} > 0`
    ),
  ]
);

export const mcpTokens = pgTable(
  "mcp_tokens",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    tokenPrefix: text("token_prefix").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("mcp_tokens_user_id_idx").on(table.userId),
    index("mcp_tokens_expires_at_idx").on(table.expiresAt),
  ]
);

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull(),
    cuisine: text("cuisine").notNull(),
    description: text("description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: doublePrecision("rating").notNull(),
    openHours: text("open_hours").notNull(),
    isOpen: boolean("is_open").notNull(),
    priceBand: integer("price_band").notNull(),
    hasInjection: boolean("has_injection").notNull().default(false),
  },
  (table) => [
    index("restaurants_city_idx").on(table.city),
    index("restaurants_cuisine_idx").on(table.cuisine),
    index("restaurants_rating_idx").on(table.rating),
    index("restaurants_is_open_idx").on(table.isOpen),
    index("restaurants_price_band_idx").on(table.priceBand),
    check("restaurants_rating_check", sql`${table.rating} >= 0 AND ${table.rating} <= 5`),
    check(
      "restaurants_price_band_check",
      sql`${table.priceBand} >= 1 AND ${table.priceBand} <= 4`
    ),
  ]
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    vegType: text("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: integer("spice_level").notNull(),
    allergens: text("allergens").array(),
    pricePaise: integer("price_paise").notNull(),
    prepMinutes: integer("prep_minutes").notNull(),
    rating: doublePrecision("rating").notNull(),
  },
  (table) => [
    index("dishes_restaurant_id_idx").on(table.restaurantId),
    index("dishes_veg_type_idx").on(table.vegType),
    index("dishes_jain_friendly_idx").on(table.jainFriendly),
    index("dishes_spice_level_idx").on(table.spiceLevel),
    index("dishes_price_paise_idx").on(table.pricePaise),
    index("dishes_rating_idx").on(table.rating),
    check("dishes_veg_type_check", sql`${table.vegType} IN ('veg', 'egg', 'nonveg')`),
    check("dishes_spice_level_check", sql`${table.spiceLevel} >= 0 AND ${table.spiceLevel} <= 5`),
    check("dishes_price_paise_check", sql`${table.pricePaise} > 0`),
    check("dishes_prep_minutes_check", sql`${table.prepMinutes} > 0`),
    check("dishes_rating_check", sql`${table.rating} >= 0 AND ${table.rating} <= 5`),
  ]
);

export const carts = pgTable(
  "carts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").references(() => restaurants.id, {
      onDelete: "set null",
    }),
    version: integer("version").notNull().default(1),
    constraintDiet: text("constraint_diet"),
    constraintAllergens: text("constraint_allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    budgetPaise: integer("budget_paise"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check("carts_version_check", sql`${table.version} >= 1`),
    check(
      "carts_constraint_diet_check",
      sql`${table.constraintDiet} IS NULL OR ${table.constraintDiet} IN ('veg', 'jain', 'eggetarian', 'nonveg')`
    ),
    check(
      "carts_budget_paise_check",
      sql`${table.budgetPaise} IS NULL OR ${table.budgetPaise} > 0`
    ),
  ]
);

export const cartItems = pgTable(
  "cart_items",
  {
    id: text("id").primaryKey(),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    uniqueIndex("cart_items_cart_dish_uidx").on(table.cartId, table.dishId),
    index("cart_items_user_id_idx").on(table.userId),
    check("cart_items_quantity_check", sql`${table.quantity} > 0`),
  ]
);

export const confirmations = pgTable(
  "confirmations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    cartId: text("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    cartVersion: integer("cart_version").notNull(),
    cartHash: text("cart_hash").notNull(),
    totalPaise: integer("total_paise").notNull(),
    addressSnapshot: text("address_snapshot").notNull(),
    highValueRequired: boolean("high_value_required").notNull().default(false),
    highValueChallengedAt: timestamp("high_value_challenged_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    invalidatedAt: timestamp("invalidated_at", { withTimezone: true }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("confirmations_user_id_idx").on(table.userId),
    index("confirmations_user_expires_idx").on(table.userId, table.expiresAt),
    check("confirmations_total_paise_check", sql`${table.totalPaise} > 0`),
  ]
);

export const orders = pgTable(
  "orders",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id")
      .notNull()
      .references(() => restaurants.id),
    restaurantName: text("restaurant_name").notNull(),
    confirmationId: text("confirmation_id")
      .notNull()
      .unique()
      .references(() => confirmations.id),
    status: text("status").notNull(),
    totalPaise: integer("total_paise").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    addressSnapshot: text("address_snapshot").notNull(),
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("orders_user_placed_idx").on(table.userId, table.placedAt),
    index("orders_status_idx").on(table.status),
    check(
      "orders_status_check",
      sql`${table.status} IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')`
    ),
    check("orders_total_paise_check", sql`${table.totalPaise} > 0`),
    check("orders_eta_minutes_check", sql`${table.etaMinutes} > 0`),
  ]
);

export const orderItems = pgTable(
  "order_items",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id")
      .notNull()
      .references(() => dishes.id),
    dishName: text("dish_name").notNull(),
    unitPricePaise: integer("unit_price_paise").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    index("order_items_order_id_idx").on(table.orderId),
    check("order_items_unit_price_check", sql`${table.unitPricePaise} > 0`),
    check("order_items_quantity_check", sql`${table.quantity} > 0`),
  ]
);

export const orderEvents = pgTable(
  "order_events",
  {
    id: text("id").primaryKey(),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    status: text("status").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("order_events_order_status_uidx").on(table.orderId, table.status),
    check(
      "order_events_status_check",
      sql`${table.status} IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')`
    ),
  ]
);

export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New chat"),
    parsedDiet: text("parsed_diet"),
    parsedAllergens: text("parsed_allergens")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    parsedBudgetPaise: integer("parsed_budget_paise"),
    parsedMaxEtaMinutes: integer("parsed_max_eta_minutes"),
    pendingOverBudget: boolean("pending_over_budget").notNull().default(false),
    pendingHighValueConfirmationId: text("pending_high_value_confirmation_id"),
    lastPreviewConfirmationId: text("last_preview_confirmation_id"),
    lastPreviewTurn: integer("last_preview_turn").notNull().default(0),
    turnCount: integer("turn_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("chat_sessions_user_updated_idx").on(table.userId, table.updatedAt),
    check(
      "chat_sessions_parsed_diet_check",
      sql`${table.parsedDiet} IS NULL OR ${table.parsedDiet} IN ('veg', 'jain', 'eggetarian', 'nonveg')`
    ),
    check(
      "chat_sessions_budget_check",
      sql`${table.parsedBudgetPaise} IS NULL OR ${table.parsedBudgetPaise} > 0`
    ),
    check(
      "chat_sessions_eta_check",
      sql`${table.parsedMaxEtaMinutes} IS NULL OR ${table.parsedMaxEtaMinutes} > 0`
    ),
  ]
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    partsJson: jsonb("parts_json").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("chat_messages_session_created_idx").on(table.sessionId, table.createdAt),
    index("chat_messages_user_id_idx").on(table.userId),
    check("chat_messages_role_check", sql`${table.role} IN ('user', 'assistant', 'system')`),
  ]
);

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    count: integer("count").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("rate_limits_expires_at_idx").on(table.expiresAt),
    check("rate_limits_count_check", sql`${table.count} >= 0`),
  ]
);
