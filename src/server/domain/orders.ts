import type { OrderStatus } from "./types";

export const ORDER_STAGE_SCHEDULE_SECONDS: ReadonlyArray<{
  status: Exclude<OrderStatus, "PLACED" | "CANCELLED">;
  afterSeconds: number;
}> = [
  { status: "ACCEPTED", afterSeconds: 60 },
  { status: "PREPARING", afterSeconds: 150 },
  { status: "OUT_FOR_DELIVERY", afterSeconds: 240 },
  { status: "DELIVERED", afterSeconds: 360 },
];

export function getSimSpeed(): number {
  const raw = Number(process.env.SIM_SPEED ?? "1");
  if (!Number.isFinite(raw) || raw <= 0) {
    return 1;
  }
  return raw;
}

export interface DerivedOrderEvent {
  status: OrderStatus;
  occurredAt: Date;
}

export interface DerivedOrderTimeline {
  status: OrderStatus;
  events: DerivedOrderEvent[];
}

export function deriveOrderTimeline(
  placedAt: Date,
  storedStatus: OrderStatus,
  cancelledAt: Date | null,
  now: Date,
  simSpeed = getSimSpeed()
): DerivedOrderTimeline {
  const elapsedSeconds = Math.max(0, (now.getTime() - placedAt.getTime()) / 1000);
  const events: DerivedOrderEvent[] = [{ status: "PLACED", occurredAt: placedAt }];

  if (storedStatus === "CANCELLED") {
    const cancelTime = cancelledAt ?? now;
    const cancelElapsed = Math.max(0, (cancelTime.getTime() - placedAt.getTime()) / 1000);
    for (const stage of ORDER_STAGE_SCHEDULE_SECONDS) {
      const scaledSeconds = stage.afterSeconds / simSpeed;
      if (cancelElapsed >= scaledSeconds) {
        events.push({
          status: stage.status,
          occurredAt: new Date(placedAt.getTime() + scaledSeconds * 1000),
        });
      }
    }
    events.push({ status: "CANCELLED", occurredAt: cancelTime });
    return { status: "CANCELLED", events };
  }

  let currentStatus: OrderStatus = "PLACED";
  for (const stage of ORDER_STAGE_SCHEDULE_SECONDS) {
    const scaledSeconds = stage.afterSeconds / simSpeed;
    if (elapsedSeconds >= scaledSeconds) {
      currentStatus = stage.status;
      events.push({
        status: stage.status,
        occurredAt: new Date(placedAt.getTime() + scaledSeconds * 1000),
      });
    }
  }

  return { status: currentStatus, events };
}

export function canCancelOrder(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}
