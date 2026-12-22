import { createHash } from "node:crypto";

export const HIGH_VALUE_THRESHOLD_PAISE = 200_000;

export function inrToPaise(inr: number): number {
  return Math.round(inr * 100);
}

export function paiseToInr(paise: number): number {
  return Math.round(paise / 100);
}

export function isHighValueOrder(totalPaise: number): boolean {
  return totalPaise > HIGH_VALUE_THRESHOLD_PAISE;
}

export interface CartHashItem {
  dishId: string;
  quantity: number;
  unitPricePaise: number;
}

export function computeCartHash(input: {
  restaurantId: string;
  addressSnapshot: string;
  totalPaise: number;
  items: readonly CartHashItem[];
}): string {
  const normalizedItems = [...input.items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((i) => ({
      dishId: i.dishId,
      quantity: i.quantity,
      unitPricePaise: i.unitPricePaise,
    }));

  const payload = JSON.stringify({
    restaurantId: input.restaurantId,
    addressSnapshot: input.addressSnapshot,
    totalPaise: input.totalPaise,
    items: normalizedItems,
  });

  return createHash("sha256").update(payload).digest("hex");
}
