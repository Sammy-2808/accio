import { NextResponse } from "next/server";
import { z } from "zod/v4";
import {
  callPlaceOrderViaMcp,
  callPreviewOrderViaMcp,
  createGuardedMcpToolset,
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

const ConfirmBodySchema = z.object({
  sessionId: z.string().min(1),
  confirmation_id: z.string().min(1),
  acknowledge_high_value: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const authCtx = await requireRequestAuth(request);
    const body = ConfirmBodySchema.parse(await request.json());

    const reqOrigin = new URL(request.url).origin;
    const appBaseUrl = reqOrigin.replace(/\/+$/, "");
    const mcpUrl = `${appBaseUrl}/mcp`;
    const mcpToken =
      authCtx.authType === "bearer" && authCtx.bearerToken
        ? authCtx.bearerToken
        : (await createMcpToken(authCtx.userId, "genie-confirm", 300)).token;

    const session = await getOrCreateChatSession(authCtx.userId, body.sessionId);
    const wrapped = await createGuardedMcpToolset({
      mcpUrl,
      bearerToken: mcpToken,
      constraints: {
        diet: session.parsedDiet,
        allergens: session.parsedAllergens,
        budgetPaise: session.parsedBudgetPaise,
        maxEtaMinutes: session.parsedMaxEtaMinutes,
        allowOverBudgetApproved: false,
      },
      clockOverrideHeader: request.headers.get("x-clock-override"),
    });

    try {
      const outcome = await callPlaceOrderViaMcp({
        client: wrapped.client,
        confirmationId: body.confirmation_id,
        acknowledgeHighValue: body.acknowledge_high_value,
      });

      if (outcome.kind === "placed") {
        await updateChatSessionConstraints(authCtx.userId, session.id, {
          lastPreviewConfirmationId: null,
          pendingHighValueConfirmationId: null,
          pendingOverBudget: false,
        });
        await appendChatMessage(authCtx.userId, session.id, "assistant", [
          {
            type: "text",
            text: `Order confirmed! Order ID: ${outcome.order.order_id} (${outcome.order.restaurant_name}, ₹${outcome.order.total_inr}).`,
          },
        ]);
        return NextResponse.json({ status: "placed", order: outcome.order });
      }

      if (outcome.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
        await updateChatSessionConstraints(authCtx.userId, session.id, {
          pendingHighValueConfirmationId: body.confirmation_id,
        });
        return NextResponse.json(
          {
            status: "high_value_required",
            code: outcome.code,
            message: outcome.message,
            confirmation_id: body.confirmation_id,
            details: outcome.details,
          },
          { status: 409 }
        );
      }

      if (
        outcome.code === "CONFIRMATION_EXPIRED" ||
        outcome.code === "CONFIRMATION_INVALIDATED" ||
        outcome.code === "CART_CHANGED_AFTER_PREVIEW"
      ) {
        const refreshed = await callPreviewOrderViaMcp(wrapped.client, false);
        if (refreshed.kind === "preview") {
          await updateChatSessionConstraints(authCtx.userId, session.id, {
            lastPreviewConfirmationId: refreshed.preview.confirmation_id,
            lastPreviewTurn: session.turnCount,
            pendingHighValueConfirmationId: null,
          });
          return NextResponse.json(
            {
              status: "refreshed",
              code: outcome.code,
              message: outcome.message,
              preview: refreshed.preview,
            },
            { status: 409 }
          );
        }
      }

      return NextResponse.json(
        {
          status: "error",
          code: outcome.code,
          message: outcome.message,
          next_step: outcome.next_step,
        },
        { status: 400 }
      );
    } finally {
      await wrapped.client.close();
    }
  } catch (err) {
    return jsonError(err);
  }
}
