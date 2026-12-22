import { createMCPClient, type MCPClient } from "@ai-sdk/mcp";
import type { Tool, ToolExecutionOptions, ToolSet } from "ai";
import { paiseToInr } from "../domain/pricing";
import { mergeSafetyConstraints, normalizeAllergenList } from "../domain/safety";
import type { Diet } from "../domain/types";

export interface SessionConstraintContext {
  diet: Diet | null;
  allergens: string[];
  budgetPaise: number | null;
  maxEtaMinutes: number | null;
  allowOverBudgetApproved: boolean;
}

export interface ToolTraceEvent {
  toolName: string;
  args: Record<string, unknown>;
  durationMs: number;
  ok: boolean;
  errorCode?: string;
}

export interface PreviewEventPayload {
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

export interface OrderEventPayload {
  order_id: string;
  confirmation_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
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
    status: string;
    occurred_at: string;
  }>;
}

export interface WrappedMcpContext {
  client: MCPClient;
  tools: ToolSet;
  traces: ToolTraceEvent[];
  latestPreview: PreviewEventPayload | null;
  latestOrder: OrderEventPayload | null;
  overBudgetTriggered: {
    total_inr?: number;
    budget_inr?: number;
    overshoot_inr?: number;
  } | null;
  cartMutated: boolean;
}

function parseErrorCodeFromToolOutput(output: unknown): {
  isError: boolean;
  code?: string;
  details?: Record<string, unknown>;
} {
  if (!output || typeof output !== "object") {
    return { isError: false };
  }
  const rec = output as Record<string, unknown>;
  if (rec.isError !== true) {
    return { isError: false };
  }
  const content = rec.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        try {
          const parsed = JSON.parse(part.text) as Record<string, unknown>;
          if (typeof parsed.code === "string") {
            return {
              isError: true,
              code: parsed.code,
              details:
                parsed.details && typeof parsed.details === "object"
                  ? (parsed.details as Record<string, unknown>)
                  : undefined,
            };
          }
        } catch {
          return { isError: true };
        }
      }
    }
  }
  return { isError: true };
}

function extractStructuredPayload(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== "object") {
    return null;
  }
  const rec = output as Record<string, unknown>;
  if (rec.structuredContent && typeof rec.structuredContent === "object") {
    return rec.structuredContent as Record<string, unknown>;
  }
  if (Array.isArray(rec.content)) {
    for (const part of rec.content) {
      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        try {
          const parsed = JSON.parse(part.text) as unknown;
          if (parsed && typeof parsed === "object") {
            return parsed as Record<string, unknown>;
          }
        } catch {
          continue;
        }
      }
    }
  }
  return null;
}

function compactToolOutputForModel(
  toolName: string,
  structured: Record<string, unknown>
): Record<string, unknown> {
  if (toolName === "search_restaurants" && Array.isArray(structured.restaurants)) {
    const compactRestaurants = structured.restaurants.slice(0, 4).map((r) => {
      const rec = r as Record<string, unknown>;
      const matching = Array.isArray(rec.matching_dishes)
        ? rec.matching_dishes.slice(0, 4).map((d) => {
            const dish = d as Record<string, unknown>;
            return {
              id: dish.id,
              name: dish.name,
              veg_type: dish.veg_type,
              spice_level: dish.spice_level,
              price_inr: dish.price_inr,
              eta_minutes: dish.eta_minutes,
            };
          })
        : [];
      const excluded = Array.isArray(rec.excluded)
        ? rec.excluded.slice(0, 2).map((e) => {
            const ex = e as Record<string, unknown>;
            return { name: ex.name, reason: ex.reason };
          })
        : [];
      return {
        id: rec.id,
        name: rec.name,
        cuisine: rec.cuisine,
        rating: rec.rating,
        eta_minutes: rec.eta_minutes,
        matching_dishes: matching,
        excluded,
      };
    });
    return {
      city: structured.city,
      effective_diet: structured.effective_diet,
      effective_excluded_allergens: structured.effective_excluded_allergens,
      restaurants: compactRestaurants,
    };
  }

  if (toolName === "get_menu" && Array.isArray(structured.dishes)) {
    const rest = (structured.restaurant ?? {}) as Record<string, unknown>;
    const compactDishes = structured.dishes.slice(0, 15).map((d) => {
      const dish = d as Record<string, unknown>;
      return {
        id: dish.id,
        name: dish.name,
        veg_type: dish.veg_type,
        jain_friendly: dish.jain_friendly,
        spice_level: dish.spice_level,
        price_inr: dish.price_inr,
        prep_minutes: dish.prep_minutes,
        available: dish.available,
      };
    });
    const compactExcluded = Array.isArray(structured.excluded)
      ? structured.excluded.slice(0, 4).map((e) => {
          const ex = e as Record<string, unknown>;
          return { name: ex.name, reason: ex.reason };
        })
      : [];
    return {
      restaurant: {
        id: rest.id,
        name: rest.name,
        cuisine: rest.cuisine,
        eta_minutes: rest.eta_minutes,
        is_open_now: rest.is_open_now,
      },
      dishes: compactDishes,
      excluded: compactExcluded,
    };
  }

  return structured;
}

export async function createGuardedMcpToolset(params: {
  mcpUrl: string;
  bearerToken: string;
  constraints: SessionConstraintContext;
  clockOverrideHeader?: string | null;
  onPreview?: (preview: PreviewEventPayload) => void;
  onOrder?: (order: OrderEventPayload) => void;
}): Promise<WrappedMcpContext> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.bearerToken}`,
  };
  if (params.clockOverrideHeader && process.env.ALLOW_CLOCK_OVERRIDE === "1") {
    headers["x-clock-override"] = params.clockOverrideHeader;
  }

  const client = await createMCPClient({
    transport: {
      type: "http",
      url: params.mcpUrl,
      headers,
    },
  });

  const rawTools = await client.tools();
  const state: WrappedMcpContext = {
    client,
    tools: {},
    traces: [],
    latestPreview: null,
    latestOrder: null,
    overBudgetTriggered: null,
    cartMutated: false,
  };

  const allowedModelToolNames = [
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "update_cart_item",
    "view_cart",
    "preview_order",
    "track_order",
    "cancel_order",
  ];

  const wrappedTools: ToolSet = {};
  const sessionBudgetInr =
    params.constraints.budgetPaise !== null
      ? paiseToInr(params.constraints.budgetPaise)
      : undefined;

  for (const toolName of allowedModelToolNames) {
    const rawTool = rawTools[toolName] as Tool<Record<string, unknown>, unknown> | undefined;
    if (!rawTool || typeof rawTool.execute !== "function") {
      continue;
    }

    const originalExecute = rawTool.execute;
    wrappedTools[toolName] = {
      ...rawTool,
      execute: async (
        args: Record<string, unknown>,
        options: ToolExecutionOptions<Record<string, unknown>>
      ) => {
        const enforcedArgs: Record<string, unknown> = { ...(args ?? {}) };

        if (toolName === "search_restaurants" || toolName === "get_menu") {
          const modelDiet =
            typeof enforcedArgs.diet === "string" ? (enforcedArgs.diet as Diet) : undefined;
          const modelAllergens = Array.isArray(enforcedArgs.exclude_allergens)
            ? enforcedArgs.exclude_allergens.filter((x): x is string => typeof x === "string")
            : [];
          const merged = mergeSafetyConstraints(
            {
              diet: params.constraints.diet ?? "nonveg",
              allergens: params.constraints.allergens,
            },
            {
              diet: modelDiet,
              allergens: modelAllergens,
            }
          );
          if (params.constraints.diet !== null || modelDiet !== undefined) {
            enforcedArgs.diet = merged.diet;
          }
          if (merged.allergens.length > 0) {
            enforcedArgs.exclude_allergens = merged.allergens;
          }
          if (params.constraints.maxEtaMinutes !== null) {
            const currentEta =
              typeof enforcedArgs.max_eta_min === "number"
                ? enforcedArgs.max_eta_min
                : undefined;
            enforcedArgs.max_eta_min =
              currentEta !== undefined
                ? Math.min(currentEta, params.constraints.maxEtaMinutes)
                : params.constraints.maxEtaMinutes;
          }
          if (sessionBudgetInr !== undefined && !params.constraints.allowOverBudgetApproved) {
            const currentMax =
              typeof enforcedArgs.max_price === "number" ? enforcedArgs.max_price : undefined;
            enforcedArgs.max_price =
              currentMax !== undefined
                ? Math.min(currentMax, sessionBudgetInr)
                : sessionBudgetInr;
          }
          if (toolName === "search_restaurants") {
            const requestedLimit =
              typeof enforcedArgs.limit === "number" ? enforcedArgs.limit : 5;
            enforcedArgs.limit = Math.min(Math.max(requestedLimit, 1), 5);
          }
        } else if (toolName === "add_to_cart") {
          const modelDiet =
            typeof enforcedArgs.diet === "string" ? (enforcedArgs.diet as Diet) : undefined;
          const modelAllergens = Array.isArray(enforcedArgs.exclude_allergens)
            ? enforcedArgs.exclude_allergens.filter((x): x is string => typeof x === "string")
            : [];
          const merged = mergeSafetyConstraints(
            {
              diet: params.constraints.diet ?? "nonveg",
              allergens: params.constraints.allergens,
            },
            {
              diet: modelDiet,
              allergens: modelAllergens,
            }
          );
          if (params.constraints.diet !== null || modelDiet !== undefined) {
            enforcedArgs.diet = merged.diet;
          }
          if (merged.allergens.length > 0) {
            enforcedArgs.exclude_allergens = normalizeAllergenList(merged.allergens);
          }
          if (sessionBudgetInr !== undefined) {
            enforcedArgs.budget_inr = sessionBudgetInr;
          }
          enforcedArgs.allow_over_budget = params.constraints.allowOverBudgetApproved;
        } else if (toolName === "preview_order") {
          enforcedArgs.allow_over_budget = params.constraints.allowOverBudgetApproved;
        }

        const start = Date.now();
        const result = await originalExecute(enforcedArgs, options);
        const durationMs = Date.now() - start;
        const errInfo = parseErrorCodeFromToolOutput(result);

        state.traces.push({
          toolName,
          args: enforcedArgs,
          durationMs,
          ok: !errInfo.isError,
          errorCode: errInfo.code,
        });

        if (errInfo.isError && errInfo.code === "OVER_BUDGET") {
          state.overBudgetTriggered = {
            total_inr:
              typeof errInfo.details?.total_inr === "number"
                ? errInfo.details.total_inr
                : undefined,
            budget_inr:
              typeof errInfo.details?.budget_inr === "number"
                ? errInfo.details.budget_inr
                : undefined,
            overshoot_inr:
              typeof errInfo.details?.overshoot_inr === "number"
                ? errInfo.details.overshoot_inr
                : undefined,
          };
        }

        if (!errInfo.isError) {
          if (toolName === "add_to_cart" || toolName === "update_cart_item") {
            state.cartMutated = true;
          }
          const structured = extractStructuredPayload(result);
          if (
            toolName === "preview_order" &&
            structured?.preview &&
            typeof structured.preview === "object"
          ) {
            const preview = structured.preview as PreviewEventPayload;
            state.latestPreview = preview;
            params.onPreview?.(preview);
          }
          if (
            (toolName === "track_order" || toolName === "cancel_order") &&
            structured?.order &&
            typeof structured.order === "object"
          ) {
            const order = structured.order as OrderEventPayload;
            state.latestOrder = order;
            params.onOrder?.(order);
          }

          if (structured) {
            const compact = compactToolOutputForModel(toolName, structured);
            return {
              isError: false,
              content: [{ type: "text", text: JSON.stringify(compact) }],
              structuredContent: compact,
            };
          }
        }

        return result;
      },
    } as Tool<Record<string, unknown>, unknown>;
  }

  state.tools = wrappedTools;
  return state;
}

export async function callPlaceOrderViaMcp(params: {
  client: MCPClient;
  confirmationId: string;
  acknowledgeHighValue?: boolean;
}): Promise<
  | { kind: "placed"; order: OrderEventPayload }
  | {
      kind: "error";
      code: string;
      message: string;
      next_step: string;
      details?: Record<string, unknown>;
    }
> {
  const res = await params.client.callTool({
    name: "place_order",
    arguments: {
      confirmation_id: params.confirmationId,
      ...(params.acknowledgeHighValue !== undefined
        ? { acknowledge_high_value: params.acknowledgeHighValue }
        : {}),
    },
  });

  const errInfo = parseErrorCodeFromToolOutput(res);
  const payload = extractStructuredPayload(res);

  if (errInfo.isError || res.isError) {
    return {
      kind: "error",
      code: errInfo.code ?? (typeof payload?.code === "string" ? payload.code : "ORDER_ERROR"),
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Order could not be placed.",
      next_step:
        typeof payload?.next_step === "string"
          ? payload.next_step
          : "Please review your cart and preview again.",
      details:
        errInfo.details ??
        (payload?.details && typeof payload.details === "object"
          ? (payload.details as Record<string, unknown>)
          : undefined),
    };
  }

  if (payload?.order && typeof payload.order === "object") {
    return {
      kind: "placed",
      order: payload.order as OrderEventPayload,
    };
  }

  return {
    kind: "error",
    code: "ORDER_ERROR",
    message: "Order placement returned an unexpected response.",
    next_step: "Check your order status with track_order.",
  };
}

export async function callPreviewOrderViaMcp(
  client: MCPClient,
  allowOverBudget: boolean
): Promise<
  | { kind: "preview"; preview: PreviewEventPayload }
  | { kind: "error"; code: string; message: string; next_step: string }
> {
  const res = await client.callTool({
    name: "preview_order",
    arguments: { allow_over_budget: allowOverBudget },
  });
  const errInfo = parseErrorCodeFromToolOutput(res);
  const payload = extractStructuredPayload(res);

  if (errInfo.isError || res.isError) {
    return {
      kind: "error",
      code: errInfo.code ?? (typeof payload?.code === "string" ? payload.code : "PREVIEW_ERROR"),
      message:
        typeof payload?.message === "string"
          ? payload.message
          : "Could not preview order.",
      next_step:
        typeof payload?.next_step === "string"
          ? payload.next_step
          : "Review your cart and try again.",
    };
  }

  if (payload?.preview && typeof payload.preview === "object") {
    return {
      kind: "preview",
      preview: payload.preview as PreviewEventPayload,
    };
  }

  return {
    kind: "error",
    code: "PREVIEW_ERROR",
    message: "Preview returned no confirmation details.",
    next_step: "Try viewing your cart first.",
  };
}
