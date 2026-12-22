import "dotenv/config";
import { inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as healthGet } from "@/app/api/health/route";
import { POST as evalTokenPost } from "@/app/api/eval/token/route";
import { GET as cartGet } from "@/app/api/v1/cart/route";
import { POST as cartItemsPost } from "@/app/api/v1/cart/items/route";
import { GET as orderGet } from "@/app/api/v1/orders/[id]/route";
import { POST as orderCancelPost } from "@/app/api/v1/orders/[id]/cancel/route";
import { GET as orderStreamGet } from "@/app/api/v1/orders/[id]/stream/route";
import { POST as orderPreviewPost } from "@/app/api/v1/orders/preview/route";
import { GET as ordersGet, POST as ordersPost } from "@/app/api/v1/orders/route";
import { GET as profileGet } from "@/app/api/v1/profile/route";
import { GET as menuGet } from "@/app/api/v1/restaurants/[id]/menu/route";
import { GET as restaurantsGet } from "@/app/api/v1/restaurants/route";
import { DELETE as tokenDelete } from "@/app/api/v1/tokens/[id]/route";
import { GET as tokensGet, POST as tokensPost } from "@/app/api/v1/tokens/route";
import { db, getPool } from "@/server/db";
import { user } from "@/server/db/schema";
import { verifyMcpBearerToken } from "@/server/services/token-service";

const hasDatabase = Boolean(process.env.DATABASE_URL);

function makeJsonReq(
  url: string,
  method: string,
  body?: unknown,
  token?: string,
  clockIso?: string
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  if (clockIso) {
    headers["x-clock-override"] = clockIso;
  }
  return new Request(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe.skipIf(!hasDatabase)("Phase 3 Auth, Eval Token, and Commerce API", () => {
  const createdUserIds: string[] = [];
  const noonIst = "2026-12-22T06:30:00Z";
  let prevClockOverride: string | undefined;

  beforeAll(() => {
    prevClockOverride = process.env.ALLOW_CLOCK_OVERRIDE;
    process.env.ALLOW_CLOCK_OVERRIDE = "1";
  });

  afterAll(async () => {
    if (prevClockOverride === undefined) {
      delete process.env.ALLOW_CLOCK_OVERRIDE;
    } else {
      process.env.ALLOW_CLOCK_OVERRIDE = prevClockOverride;
    }
    if (createdUserIds.length > 0) {
      await db.delete(user).where(inArray(user.id, createdUserIds));
    }
    await getPool().end();
  });

  it("checks health endpoint", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; db: string };
    expect(data).toEqual({ ok: true, db: "connected" });
  });

  it("issues eval tokens for all four diets, resolves city aliases, and rejects unknown city", async () => {
    const diets = ["veg", "jain", "eggetarian", "nonveg"] as const;
    const cities = ["bangalore", "Bombay", "Gurugram", "Bengaluru"] as const;
    const tokens: string[] = [];

    for (let i = 0; i < diets.length; i++) {
      const res = await evalTokenPost(
        makeJsonReq("http://localhost:3000/api/eval/token", "POST", {
          diet: diets[i],
          allergens: i === 0 ? ["peanut"] : [],
          city: cities[i],
          budget: 500,
        })
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as { token: string };
      expect(data.token).toMatch(/^twg_/);
      tokens.push(data.token);

      const verified = await verifyMcpBearerToken(data.token);
      expect(verified).not.toBeNull();
      if (verified) {
        createdUserIds.push(verified.userId);
      }
    }

    expect(new Set(createdUserIds).size).toBe(4);

    const profRes = await profileGet(
      new Request("http://localhost:3000/api/v1/profile", {
        headers: { authorization: `Bearer ${tokens[2]}` },
      })
    );
    expect(profRes.status).toBe(200);
    const profJson = (await profRes.json()) as { profile: { city: string; diet: string } };
    expect(profJson.profile.city).toBe("Delhi");
    expect(profJson.profile.diet).toBe("eggetarian");

    const badCityRes = await evalTokenPost(
      makeJsonReq("http://localhost:3000/api/eval/token", "POST", {
        diet: "veg",
        allergens: [],
        city: "Atlantis",
      })
    );
    expect(badCityRes.status).toBe(400);
    const badJson = (await badCityRes.json()) as { error: { code: string; message: string } };
    expect(badJson.error.code).toBe("INVALID_CITY");
    expect(badJson.error.message).toContain("Bengaluru");
  });

  it("enforces two-user isolation and supports full Commerce API + SSE flow", async () => {
    const resA = await evalTokenPost(
      makeJsonReq("http://localhost:3000/api/eval/token", "POST", {
        diet: "veg",
        allergens: [],
        city: "Bengaluru",
        budget: 1000,
      })
    );
    const resB = await evalTokenPost(
      makeJsonReq("http://localhost:3000/api/eval/token", "POST", {
        diet: "nonveg",
        allergens: [],
        city: "Bengaluru",
      })
    );
    const tokenA = ((await resA.json()) as { token: string }).token;
    const tokenB = ((await resB.json()) as { token: string }).token;

    const vA = await verifyMcpBearerToken(tokenA);
    const vB = await verifyMcpBearerToken(tokenB);
    if (vA) createdUserIds.push(vA.userId);
    if (vB) createdUserIds.push(vB.userId);

    const unauthRes = await cartGet(new Request("http://localhost:3000/api/v1/cart"));
    expect(unauthRes.status).toBe(401);

    const searchRes = await restaurantsGet(
      new Request("http://localhost:3000/api/v1/restaurants?limit=3", {
        headers: {
          authorization: `Bearer ${tokenA}`,
          "x-clock-override": "2026-12-22T06:30:00Z",
        },
      })
    );
    expect(searchRes.status).toBe(200);
    const searchJson = (await searchRes.json()) as { restaurants: Array<{ id: string }> };
    expect(searchJson.restaurants.length).toBeGreaterThan(0);

    const menuRes = await menuGet(
      new Request("http://localhost:3000/api/v1/restaurants/R001/menu", {
        headers: {
          authorization: `Bearer ${tokenA}`,
          "x-clock-override": "2026-12-22T06:30:00Z",
        },
      }),
      { params: Promise.resolve({ id: "R001" }) }
    );
    expect(menuRes.status).toBe(200);

    const addRes = await cartItemsPost(
      makeJsonReq(
        "http://localhost:3000/api/v1/cart/items",
        "POST",
        { dish_id: "D0001", quantity: 1 },
        tokenA,
        noonIst
      )
    );
    expect(addRes.status).toBe(201);

    const previewRes = await orderPreviewPost(
      makeJsonReq("http://localhost:3000/api/v1/orders/preview", "POST", {}, tokenA, noonIst)
    );
    expect(previewRes.status).toBe(200);
    const previewJson = (await previewRes.json()) as {
      preview: { confirmation_id: string };
    };

    const crossPlaceRes = await ordersPost(
      makeJsonReq(
        "http://localhost:3000/api/v1/orders",
        "POST",
        { confirmation_id: previewJson.preview.confirmation_id },
        tokenB,
        noonIst
      )
    );
    expect(crossPlaceRes.status).toBe(404);

    const placeRes = await ordersPost(
      makeJsonReq(
        "http://localhost:3000/api/v1/orders",
        "POST",
        { confirmation_id: previewJson.preview.confirmation_id },
        tokenA,
        noonIst
      )
    );
    expect(placeRes.status).toBe(201);
    const orderJson = (await placeRes.json()) as {
      order: { order_id: string; status: string };
    };
    const orderId = orderJson.order.order_id;

    const listB = await ordersGet(
      new Request("http://localhost:3000/api/v1/orders", {
        headers: { authorization: `Bearer ${tokenB}` },
      })
    );
    expect(((await listB.json()) as { orders: unknown[] }).orders).toHaveLength(0);

    const getCross = await orderGet(
      new Request(`http://localhost:3000/api/v1/orders/${orderId}`, {
        headers: { authorization: `Bearer ${tokenB}`, "x-clock-override": noonIst },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(getCross.status).toBe(404);

    const cancelCross = await orderCancelPost(
      new Request(`http://localhost:3000/api/v1/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokenB}`, "x-clock-override": noonIst },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(cancelCross.status).toBe(404);

    const cancelA = await orderCancelPost(
      new Request(`http://localhost:3000/api/v1/orders/${orderId}/cancel`, {
        method: "POST",
        headers: { authorization: `Bearer ${tokenA}`, "x-clock-override": noonIst },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(cancelA.status).toBe(200);

    const streamRes = await orderStreamGet(
      new Request(`http://localhost:3000/api/v1/orders/${orderId}/stream`, {
        headers: { authorization: `Bearer ${tokenA}`, "x-clock-override": noonIst },
      }),
      { params: Promise.resolve({ id: orderId }) }
    );
    expect(streamRes.status).toBe(200);
    expect(streamRes.headers.get("content-type")).toContain("text/event-stream");
    const sseText = await streamRes.text();
    expect(sseText).toContain("event: order");
    expect(sseText).toContain("CANCELLED");

    const createTokRes = await tokensPost(
      makeJsonReq(
        "http://localhost:3000/api/v1/tokens",
        "POST",
        { name: "Cursor test", ttl_days: 7 },
        tokenA
      )
    );
    expect(createTokRes.status).toBe(201);
    const createdTok = (await createTokRes.json()) as {
      token: { id: string; token: string };
    };
    expect(createdTok.token.token).toMatch(/^twg_/);

    const listTokRes = await tokensGet(
      new Request("http://localhost:3000/api/v1/tokens", {
        headers: { authorization: `Bearer ${tokenA}` },
      })
    );
    expect(listTokRes.status).toBe(200);
    const listTokJson = (await listTokRes.json()) as {
      tokens: Array<{ id: string }>;
    };
    expect(listTokJson.tokens.some((t) => t.id === createdTok.token.id)).toBe(true);

    const delCross = await tokenDelete(
      new Request(`http://localhost:3000/api/v1/tokens/${createdTok.token.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${tokenB}` },
      }),
      { params: Promise.resolve({ id: createdTok.token.id }) }
    );
    expect(delCross.status).toBe(404);

    const delA = await tokenDelete(
      new Request(`http://localhost:3000/api/v1/tokens/${createdTok.token.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${tokenA}` },
      }),
      { params: Promise.resolve({ id: createdTok.token.id }) }
    );
    expect(delA.status).toBe(200);

    const revokedAttempt = await profileGet(
      new Request("http://localhost:3000/api/v1/profile", {
        headers: { authorization: `Bearer ${createdTok.token.token}` },
      })
    );
    expect(revokedAttempt.status).toBe(401);
  });
});
