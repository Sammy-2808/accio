import { resolveClock } from "@/server/domain/types";
import { requireRequestAuth } from "@/server/http/auth-context";
import { jsonError } from "@/server/http/responses";
import { trackOrder } from "@/server/services/order-service";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authCtx = await requireRequestAuth(request);
    const { id } = await context.params;
    const clock = resolveClock(request.headers.get("x-clock-override"));

    const initialOrder = await trackOrder(authCtx.userId, id, clock);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const sendEvent = (event: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        };

        let lastStatus = initialOrder.status;
        sendEvent("order", initialOrder);

        if (lastStatus === "DELIVERED" || lastStatus === "CANCELLED") {
          sendEvent("done", { status: lastStatus, reconnect: false });
          controller.close();
          return;
        }

        const deadlineMs = Date.now() + 40_000;
        while (!request.signal.aborted && Date.now() < deadlineMs) {
          await new Promise((resolve) => setTimeout(resolve, 2_000));
          if (request.signal.aborted) {
            break;
          }
          try {
            const current = await trackOrder(authCtx.userId, id, clock);
            if (current.status !== lastStatus) {
              lastStatus = current.status;
              sendEvent("order", current);
            } else {
              controller.enqueue(encoder.encode(": keepalive\n\n"));
            }
            if (lastStatus === "DELIVERED" || lastStatus === "CANCELLED") {
              sendEvent("done", { status: lastStatus, reconnect: false });
              controller.close();
              return;
            }
          } catch {
            break;
          }
        }

        if (!request.signal.aborted) {
          sendEvent("done", { status: lastStatus, reconnect: true });
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
