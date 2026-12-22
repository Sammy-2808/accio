"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";

export interface TrackedOrderData {
  order_id: string;
  restaurant_name: string;
  status: string;
  total_inr: number;
  eta_minutes: number;
  address: string;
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

const STAGES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
] as const;

export function OrderTracker({
  initialOrder,
  onStatusChange,
}: {
  initialOrder: TrackedOrderData;
  onStatusChange?: (order: TrackedOrderData) => void;
}) {
  const [streamedOrder, setStreamedOrder] = useState<TrackedOrderData | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const order =
    streamedOrder && streamedOrder.order_id === initialOrder.order_id
      ? streamedOrder
      : initialOrder;

  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") {
      return;
    }

    let closed = false;
    let source: EventSource | null = null;

    const connect = () => {
      if (closed) return;
      source = new EventSource(`/api/v1/orders/${order.order_id}/stream`);
      source.addEventListener("order", (evt) => {
        try {
          const next = JSON.parse((evt as MessageEvent).data) as TrackedOrderData;
          setStreamedOrder(next);
          onStatusChange?.(next);
        } catch {
          return;
        }
      });
      source.addEventListener("done", (evt) => {
        try {
          const info = JSON.parse((evt as MessageEvent).data) as { reconnect?: boolean };
          source?.close();
          if (info.reconnect && !closed) {
            setTimeout(connect, 500);
          }
        } catch {
          source?.close();
        }
      });
      source.onerror = () => {
        source?.close();
        if (!closed) {
          setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      source?.close();
    };
  }, [order.order_id, order.status, onStatusChange]);

  async function handleCancel() {
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await fetch(`/api/v1/orders/${order.order_id}/cancel`, {
        method: "POST",
      });
      const json = (await res.json()) as {
        order?: TrackedOrderData;
        error?: { message?: string };
      };
      if (!res.ok || !json.order) {
        throw new Error(json.error?.message || "Order cannot be cancelled right now.");
      }
      setStreamedOrder(json.order);
      onStatusChange?.(json.order);
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : "Failed to cancel");
    } finally {
      setCancelling(false);
    }
  }

  const stageIndex = STAGES.indexOf(order.status as (typeof STAGES)[number]);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED";

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-xs font-mono text-stone-500">{order.order_id}</div>
          <div className="font-semibold text-stone-900">{order.restaurant_name}</div>
          <div className="text-xs text-stone-600">
            ₹{order.total_inr} • ETA {order.eta_minutes} min • {order.address}
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            order.status === "CANCELLED"
              ? "bg-red-50 text-red-700"
              : order.status === "DELIVERED"
              ? "bg-emerald-50 text-emerald-700"
              : "bg-orange-50 text-[#c44a16]"
          }`}
        >
          {order.status === "CANCELLED" ? (
            <XCircle className="h-3.5 w-3.5" />
          ) : order.status === "DELIVERED" ? (
            <CheckCircle2 className="h-3.5 w-3.5" />
          ) : (
            <Clock className="h-3.5 w-3.5" />
          )}
          {order.status.replaceAll("_", " ")}
        </span>
      </div>

      {order.status !== "CANCELLED" && (
        <div className="grid grid-cols-5 gap-1.5 pt-1">
          {STAGES.map((stage, idx) => {
            const done = stageIndex >= idx;
            return (
              <div key={stage} className="space-y-1">
                <div
                  className={`h-1.5 rounded-full transition-colors ${
                    done ? "bg-[#e25d24]" : "bg-stone-200"
                  }`}
                />
                <div className="text-[10px] text-stone-500 truncate">
                  {stage.replaceAll("_", " ")}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="text-xs text-stone-600 space-y-0.5">
        {order.items.map((item) => (
          <div key={item.dish_id}>
            {item.quantity}× {item.name} (₹{item.unit_price_inr})
          </div>
        ))}
      </div>

      {cancelError && <div className="text-xs text-red-600">{cancelError}</div>}

      {canCancel && (
        <button
          type="button"
          onClick={handleCancel}
          disabled={cancelling}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 cursor-pointer"
        >
          {cancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>Cancel order</span>
        </button>
      )}
    </div>
  );
}
