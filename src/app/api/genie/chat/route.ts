import { createUIMessageStream, createUIMessageStreamResponse, type UIMessage } from "ai";
import { z } from "zod/v4";
import { paiseToInr } from "@/server/domain/pricing";
import { isAffirmativeOrderConfirmation, parseUserMessage } from "@/server/domain/parser";
import { mergeSafetyConstraints } from "@/server/domain/safety";
import {
  buildGenieInstructions,
  runGenieStreamWithFallback,
} from "@/server/genie/agent";
import {
  callPlaceOrderViaMcp,
  callPreviewOrderViaMcp,
  createGuardedMcpToolset,
  type OrderEventPayload,
  type PreviewEventPayload,
} from "@/server/genie/tools";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import {
  appendChatMessage,
  getOrCreateChatSession,
  updateChatSessionConstraints,
} from "@/server/services/chat-service";
import { createMcpToken } from "@/server/services/token-service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ChatRequestSchema = z.object({
  id: z.string().optional(),
  sessionId: z.string().optional(),
  messages: z.array(z.custom<UIMessage>()).min(1),
});

function extractTextFromUIMessage(msg: UIMessage | undefined): string {
  if (!msg) {
    return "";
  }
  const parts = Array.isArray(msg.parts) ? msg.parts : [];
  return parts
    .filter(
      (p): p is { type: "text"; text: string } =>
        typeof p === "object" && p !== null && p.type === "text" && typeof p.text === "string"
    )
    .map((p) => p.text)
    .join(" ")
    .trim();
}

function writeTextTurn(
  writer: Parameters<Parameters<typeof createUIMessageStream>[0]["execute"]>[0]["writer"],
  text: string
) {
  const id = `txt_${Date.now()}`;
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const rawBody = await request.json();
    const body = ChatRequestSchema.parse(rawBody);

    const reqOrigin = new URL(request.url).origin;
    const appBaseUrl = reqOrigin.replace(/\/+$/, "");
    const mcpUrl = `${appBaseUrl}/mcp`;
    const mcpToken =
      authCtx.authType === "bearer" && authCtx.bearerToken
        ? authCtx.bearerToken
        : (await createMcpToken(authCtx.userId, "genie-session", 900)).token;

    const sessionIdHint = body.sessionId || body.id;
    let session = await getOrCreateChatSession(authCtx.userId, sessionIdHint);

    const lastUserMessage = [...body.messages].reverse().find((m) => m.role === "user");
    const lastUserText = extractTextFromUIMessage(lastUserMessage);
    const parsed = parseUserMessage(lastUserText);

    const wasPendingOverBudget = session.pendingOverBudget;
    const isAffirmative = isAffirmativeOrderConfirmation(lastUserText);
    const allowOverBudgetApproved = wasPendingOverBudget && isAffirmative;

    session = await updateChatSessionConstraints(authCtx.userId, session.id, {
      parsedDiet: parsed.diet,
      parsedAllergens: parsed.allergens,
      budgetInr: parsed.budgetInr,
      maxEtaMinutes: parsed.maxEtaMinutes,
      incrementTurn: true,
      pendingOverBudget: allowOverBudgetApproved ? false : session.pendingOverBudget,
      title:
        session.turnCount === 0 && lastUserText
          ? lastUserText.slice(0, 60)
          : session.title,
    });

    if (lastUserMessage) {
      await appendChatMessage(authCtx.userId, session.id, "user", lastUserMessage.parts);
    }

    const authHeaders = { Authorization: `Bearer ${mcpToken}` };
    const [profileRes, ordersRes] = await Promise.all([
      fetch(`${appBaseUrl}/api/v1/profile`, { headers: authHeaders }),
      fetch(`${appBaseUrl}/api/v1/orders`, { headers: authHeaders }),
    ]);

    if (!profileRes.ok) {
      throw new Error("Could not load user profile for Genie.");
    }

    const profileJson = (await profileRes.json()) as {
      profile: {
        city: string;
        diet: "veg" | "jain" | "eggetarian" | "nonveg";
        allergens: string[];
        budget_inr: number | null;
      };
    };

    const ordersJson = ordersRes.ok
      ? ((await ordersRes.json()) as { orders: OrderEventPayload[] })
      : { orders: [] };

    const recentOrders = ordersJson.orders.slice(0, 3);
    const recentOrderSummary =
      recentOrders.length > 0
        ? recentOrders
            .map(
              (o) =>
                `${o.restaurant_name} (${o.items.map((i) => `${i.quantity}x ${i.name} [${i.dish_id}]`).join(", ")}) [${o.status}]`
            )
            .join("; ")
        : undefined;

    const effectiveSafety = mergeSafetyConstraints(
      {
        diet: profileJson.profile.diet,
        allergens: profileJson.profile.allergens,
      },
      {
        diet: session.parsedDiet,
        allergens: session.parsedAllergens,
      }
    );

    const effectiveBudgetInr = session.parsedBudgetPaise
      ? paiseToInr(session.parsedBudgetPaise)
      : profileJson.profile.budget_inr;

    const clockOverride = request.headers.get("x-clock-override");

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        writer.write({ type: "start" });
        writer.write({
          type: "data-session",
          data: {
            sessionId: session.id,
            turnCount: session.turnCount,
            effectiveDiet: effectiveSafety.diet,
            effectiveAllergens: effectiveSafety.allergens,
            effectiveBudgetInr,
            effectiveMaxEtaMin: session.parsedMaxEtaMinutes,
          },
        });

        let capturedPreview: PreviewEventPayload | null = null;

        const wrapped = await createGuardedMcpToolset({
          mcpUrl,
          bearerToken: mcpToken,
          constraints: {
            diet: effectiveSafety.diet,
            allergens: effectiveSafety.allergens,
            budgetPaise:
              effectiveBudgetInr !== null ? effectiveBudgetInr * 100 : null,
            maxEtaMinutes: session.parsedMaxEtaMinutes,
            allowOverBudgetApproved,
          },
          clockOverrideHeader: clockOverride,
          onPreview: (p) => {
            capturedPreview = p;
            writer.write({ type: "data-preview", data: p });
          },
          onOrder: (o) => {
            writer.write({ type: "data-order", data: o });
          },
        });

        try {
          const canConfirmPendingOrder =
            !wasPendingOverBudget &&
            isAffirmative &&
            Boolean(session.lastPreviewConfirmationId) &&
            session.turnCount > session.lastPreviewTurn;

          if (canConfirmPendingOrder && session.lastPreviewConfirmationId) {
            const confId = session.lastPreviewConfirmationId;
            const isSecondHighValue = session.pendingHighValueConfirmationId === confId;

            const outcome = await callPlaceOrderViaMcp({
              client: wrapped.client,
              confirmationId: confId,
              acknowledgeHighValue: isSecondHighValue,
            });

            if (outcome.kind === "placed") {
              await updateChatSessionConstraints(authCtx.userId, session.id, {
                lastPreviewConfirmationId: null,
                pendingHighValueConfirmationId: null,
                pendingOverBudget: false,
              });
              writer.write({ type: "data-order", data: outcome.order });
              const msg = `Order confirmed! Order ID: ${outcome.order.order_id} from ${outcome.order.restaurant_name} (₹${outcome.order.total_inr}, ETA ${outcome.order.eta_minutes} min, status: ${outcome.order.status}).`;
              writeTextTurn(writer, msg);
              await appendChatMessage(authCtx.userId, session.id, "assistant", [
                { type: "text", text: msg },
              ]);
              writer.write({ type: "finish" });
              return;
            }

            if (outcome.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
              await updateChatSessionConstraints(authCtx.userId, session.id, {
                pendingHighValueConfirmationId: confId,
              });
              writer.write({
                type: "data-high-value",
                data: {
                  confirmation_id: confId,
                  total_inr: outcome.details?.total_inr,
                  message: outcome.message,
                },
              });
              const msg = `This order is above ₹2,000 (${outcome.message}). Please confirm once more to place this high-value order.`;
              writeTextTurn(writer, msg);
              await appendChatMessage(authCtx.userId, session.id, "assistant", [
                { type: "text", text: msg },
              ]);
              writer.write({ type: "finish" });
              return;
            }

            if (
              outcome.code === "CONFIRMATION_EXPIRED" ||
              outcome.code === "CONFIRMATION_INVALIDATED" ||
              outcome.code === "CART_CHANGED_AFTER_PREVIEW"
            ) {
              const refreshed = await callPreviewOrderViaMcp(
                wrapped.client,
                allowOverBudgetApproved
              );
              if (refreshed.kind === "preview") {
                await updateChatSessionConstraints(authCtx.userId, session.id, {
                  lastPreviewConfirmationId: refreshed.preview.confirmation_id,
                  lastPreviewTurn: session.turnCount,
                  pendingHighValueConfirmationId: null,
                });
                writer.write({ type: "data-preview", data: refreshed.preview });
                const msg = `Your previous preview had expired or changed, so I created a fresh preview for ${refreshed.preview.restaurant_name} (₹${refreshed.preview.total_inr}, ETA ${refreshed.preview.eta_minutes} min). Please confirm to place the order.`;
                writeTextTurn(writer, msg);
                await appendChatMessage(authCtx.userId, session.id, "assistant", [
                  { type: "text", text: msg },
                ]);
                writer.write({ type: "finish" });
                return;
              }
            }

            const errMsg = `${outcome.message} ${outcome.next_step}`;
            writeTextTurn(writer, errMsg);
            await appendChatMessage(authCtx.userId, session.id, "assistant", [
              { type: "text", text: errMsg },
            ]);
            writer.write({ type: "finish" });
            return;
          }

          const instructions = buildGenieInstructions({
            city: profileJson.profile.city,
            diet: effectiveSafety.diet,
            allergens: effectiveSafety.allergens,
            budgetInr: effectiveBudgetInr,
            maxEtaMinutes: session.parsedMaxEtaMinutes,
            allowOverBudgetApproved,
            recentOrderSummary,
          });

          const outcome = await runGenieStreamWithFallback({
            messages: body.messages,
            tools: wrapped.tools,
            instructions,
            writer,
          });

          if (capturedPreview) {
            const p = capturedPreview as PreviewEventPayload;
            await updateChatSessionConstraints(authCtx.userId, session.id, {
              lastPreviewConfirmationId: p.confirmation_id,
              lastPreviewTurn: session.turnCount,
              pendingHighValueConfirmationId: null,
              pendingOverBudget: false,
            });
          } else if (wrapped.cartMutated) {
            await updateChatSessionConstraints(authCtx.userId, session.id, {
              lastPreviewConfirmationId: null,
              pendingHighValueConfirmationId: null,
            });
            writer.write({ type: "data-preview-clear", data: { reason: "cart_updated" } });
          }

          if (wrapped.overBudgetTriggered && !capturedPreview) {
            await updateChatSessionConstraints(authCtx.userId, session.id, {
              pendingOverBudget: true,
            });
            writer.write({ type: "data-preview-clear", data: { reason: "over_budget" } });
            writer.write({
              type: "data-over-budget",
              data: wrapped.overBudgetTriggered,
            });
          }

          writer.write({ type: "data-trace", data: wrapped.traces });
          writer.write({
            type: "data-usage",
            data: {
              provider: outcome.provider,
              modelId: outcome.modelId,
              usage: outcome.usage ?? null,
            },
          });

          if (outcome.assistantText.trim()) {
            await appendChatMessage(authCtx.userId, session.id, "assistant", [
              { type: "text", text: outcome.assistantText },
            ]);
          } else if (capturedPreview) {
            const p = capturedPreview as PreviewEventPayload;
            const summary = `Ready to order from ${p.restaurant_name}: ${p.items.map((i) => `${i.quantity}x ${i.name}`).join(", ")} (Total ₹${p.total_inr}, ETA ${p.eta_minutes} min). Press Confirm or reply 'yes' to place the order.`;
            writeTextTurn(writer, summary);
            await appendChatMessage(authCtx.userId, session.id, "assistant", [
              { type: "text", text: summary },
            ]);
          } else if (wrapped.traces.length > 0) {
            const summary = "I updated your search/cart. Let me know what you'd like to do next.";
            writeTextTurn(writer, summary);
            await appendChatMessage(authCtx.userId, session.id, "assistant", [
              { type: "text", text: summary },
            ]);
          }

          writer.write({ type: "finish" });
        } finally {
          await wrapped.client.close();
        }
      },
    });

    return createUIMessageStreamResponse({ stream });
  } catch (err) {
    return jsonError(err);
  }
}
