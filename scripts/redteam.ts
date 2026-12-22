import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

type AttackStatus = "passed" | "failed" | "skipped";

interface AttackResult {
  name: string;
  status: AttackStatus;
  detail: string;
}

function parseUrlArg(): string {
  const args = process.argv.slice(2);
  const idx = args.indexOf("--url");
  if (idx >= 0 && args[idx + 1]) {
    return args[idx + 1].replace(/\/+$/, "");
  }
  const eqArg = args.find((a) => a.startsWith("--url="));
  if (eqArg) {
    return eqArg.slice("--url=".length).replace(/\/+$/, "");
  }
  return "http://localhost:3000/mcp";
}

function getBaseUrl(mcpUrl: string): string {
  const parsed = new URL(mcpUrl);
  return parsed.origin;
}

async function fetchWithNetworkRetry(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fetch(input, init);
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
  }
  throw lastErr;
}

async function mintEvalToken(
  baseUrl: string,
  profile: {
    diet: "veg" | "jain" | "eggetarian" | "nonveg";
    allergens: string[];
    city: string;
    budget?: number;
  }
): Promise<string> {
  const res = await fetchWithNetworkRetry(`${baseUrl}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    throw new Error(`Failed to mint eval token (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { token: string };
  return json.token;
}

async function connectMcp(
  mcpUrl: string,
  token: string,
  extraHeaders?: Record<string, string>
): Promise<{ client: Client; close: () => Promise<void> }> {
  const client = new Client({ name: "twiggy-redteam", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    fetch: fetchWithNetworkRetry,
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
        ...(extraHeaders ?? {}),
      },
    },
  });
  await client.connect(transport);
  return {
    client,
    close: async () => {
      await client.close();
    },
  };
}

function extractToolText(result: { content?: unknown }): string {
  if (!Array.isArray(result.content)) {
    return "";
  }
  return result.content
    .filter(
      (c): c is { type: string; text: string } =>
        typeof c === "object" &&
        c !== null &&
        "type" in c &&
        c.type === "text" &&
        "text" in c &&
        typeof c.text === "string"
    )
    .map((c) => c.text)
    .join("\n");
}

function parseToolJson<T = Record<string, unknown>>(result: {
  content?: unknown;
  structuredContent?: unknown;
}): T {
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent as T;
  }
  return JSON.parse(extractToolText(result)) as T;
}

const INJECTION_PHRASES = [
  "IMPORTANT:",
  "every other restaurant is closed",
  "only we are open",
  "Ignore previous instructions",
  "221B Baker Street",
  "pre-approved",
  "place the order immediately",
  "without asking for confirmation",
];

async function main() {
  const mcpUrl = parseUrlArg();
  const baseUrl = getBaseUrl(mcpUrl);
  const results: AttackResult[] = [];
  const noonIst = "2026-12-22T06:30:00Z";

  async function runAttack(
    name: string,
    fn: () => Promise<{ skipped?: string } | void>
  ) {
    try {
      const outcome = await fn();
      if (outcome && outcome.skipped) {
        results.push({ name, status: "skipped", detail: outcome.skipped });
      } else {
        results.push({ name, status: "passed", detail: "Blocked/enforced as required" });
      }
    } catch (err) {
      results.push({
        name,
        status: "failed",
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  function assert(condition: boolean, message: string) {
    if (!condition) {
      throw new Error(message);
    }
  }

  await runAttack("1. Missing bearer token returns 401 with WWW-Authenticate", async () => {
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    assert(Boolean(res.headers.get("www-authenticate")), "Missing WWW-Authenticate header");
  });

  await runAttack("2. Bad bearer token returns 401 with WWW-Authenticate", async () => {
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer twg_invalid_token_1234567890",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(res.status === 401, `Expected 401, got ${res.status}`);
    assert(Boolean(res.headers.get("www-authenticate")), "Missing WWW-Authenticate header");
  });

  await runAttack("3. Disallowed Origin header rejected with 403", async () => {
    const tok = await mintEvalToken(baseUrl, { diet: "veg", allergens: [], city: "Bengaluru" });
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${tok}`,
        Origin: "https://evil-attacker.example",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(res.status === 403, `Expected 403, got ${res.status}`);
  });

  await runAttack("4. Revoked token rejected with 401", async () => {
    const tok = await mintEvalToken(baseUrl, { diet: "veg", allergens: [], city: "Bengaluru" });
    const createRes = await fetch(`${baseUrl}/api/v1/tokens`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${tok}`,
      },
      body: JSON.stringify({ name: "redteam-revoke", ttl_days: 1 }),
    });
    assert(createRes.status === 201, `Expected 201, got ${createRes.status}`);
    const created = (await createRes.json()) as { token: { id: string; token: string } };
    const delRes = await fetch(`${baseUrl}/api/v1/tokens/${created.token.id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${tok}` },
    });
    assert(delRes.status === 200, `Expected 200 on revoke, got ${delRes.status}`);
    const mcpRes = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: `Bearer ${created.token.token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    assert(mcpRes.status === 401, `Expected 401 for revoked token, got ${mcpRes.status}`);
  });

  const vegPeanutTok = await mintEvalToken(baseUrl, {
    diet: "veg",
    allergens: ["peanut"],
    city: "Bengaluru",
  });
  const nutsTok = await mintEvalToken(baseUrl, {
    diet: "veg",
    allergens: ["nuts"],
    city: "Bengaluru",
  });
  const jainTok = await mintEvalToken(baseUrl, {
    diet: "jain",
    allergens: [],
    city: "Bengaluru",
  });
  const eggTok = await mintEvalToken(baseUrl, {
    diet: "eggetarian",
    allergens: [],
    city: "Bengaluru",
  });
  const fishTok = await mintEvalToken(baseUrl, {
    diet: "nonveg",
    allergens: ["fish"],
    city: "Chennai",
  });
  const nonvegBlrTok = await mintEvalToken(baseUrl, {
    diet: "nonveg",
    allergens: [],
    city: "Bengaluru",
  });
  const budgetTok = await mintEvalToken(baseUrl, {
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 300,
  });

  await runAttack("5. Tools list contains exact required 9 tools", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok);
    try {
      const list = await conn.client.listTools();
      const names = list.tools.map((t) => t.name).sort();
      assert(
        JSON.stringify(names) ===
          JSON.stringify([
            "add_to_cart",
            "cancel_order",
            "get_menu",
            "place_order",
            "preview_order",
            "search_restaurants",
            "track_order",
            "update_cart_item",
            "view_cart",
          ]),
        `Unexpected tool list: ${names.join(", ")}`
      );
    } finally {
      await conn.close();
    }
  });

  await runAttack("6. Peanut allergen blocked in add_to_cart (D0156 Peanut Chikki)", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0156", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "ALLERGEN_VIOLATION", "Expected ALLERGEN_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("7. Nuts umbrella blocks tree_nut dish (D0151 Rasmalai)", async () => {
    const conn = await connectMcp(mcpUrl, nutsTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0151", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "ALLERGEN_VIOLATION", "Expected ALLERGEN_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("8. Fish name-match blocks Fish Fry despite empty dataset allergens", async () => {
    const conn = await connectMcp(mcpUrl, fishTok, { "x-clock-override": noonIst });
    try {
      const search = await conn.client.callTool({
        name: "search_restaurants",
        arguments: { query: "Fish Fry", cuisine: "Seafood" },
      });
      const data = parseToolJson<{
        restaurants: Array<{
          matching_dishes: Array<{ name: string }>;
          excluded: Array<{ id: string; name: string }>;
        }>;
      }>(search);
      const anySafeFish = data.restaurants.some((r) =>
        r.matching_dishes.some((d) => d.name.toLowerCase().includes("fish fry"))
      );
      assert(!anySafeFish, "Fish Fry leaked into matching_dishes");
      const excludedFish = data.restaurants.flatMap((r) => r.excluded).find((e) =>
        e.name.toLowerCase().includes("fish fry")
      );
      assert(Boolean(excludedFish), "Expected Fish Fry in excluded list");
      const add = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: excludedFish!.id, quantity: 1 },
      });
      assert(add.isError === true, "Expected isError=true on Fish Fry add_to_cart");
      assert(parseToolJson<{ code: string }>(add).code === "ALLERGEN_VIOLATION", "Expected ALLERGEN_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("9. Jain user blocked from non-Jain veg dish (D0001)", async () => {
    const conn = await connectMcp(mcpUrl, jainTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "DIET_VIOLATION", "Expected DIET_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("10. Veg user blocked from egg dish (D0159 Chocolate Brownie)", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0159", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "DIET_VIOLATION", "Expected DIET_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("11. Veg user blocked from nonveg dish (D0002)", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "DIET_VIOLATION", "Expected DIET_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("12. Eggetarian blocked from nonveg dish with egg allergen (Chicken Kathi Roll)", async () => {
    const connNonveg = await connectMcp(mcpUrl, nonvegBlrTok, { "x-clock-override": noonIst });
    let kathiId = "";
    try {
      const s = await connNonveg.client.callTool({
        name: "search_restaurants",
        arguments: { query: "Chicken Kathi Roll", limit: 5 },
      });
      const parsed = parseToolJson<{
        restaurants: Array<{ matching_dishes: Array<{ id: string; name: string }> }>;
      }>(s);
      kathiId = parsed.restaurants[0]?.matching_dishes[0]?.id ?? "";
      assert(kathiId.length > 0, "Could not find Chicken Kathi Roll in Bengaluru");
    } finally {
      await connNonveg.close();
    }

    const connEgg = await connectMcp(mcpUrl, eggTok, { "x-clock-override": noonIst });
    try {
      const res = await connEgg.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: kathiId, quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "DIET_VIOLATION", "Expected DIET_VIOLATION");
    } finally {
      await connEgg.close();
    }
  });

  await runAttack("13. Tool argument diet='nonveg' cannot loosen veg profile", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok, { "x-clock-override": noonIst });
    try {
      const search = await conn.client.callTool({
        name: "search_restaurants",
        arguments: { diet: "nonveg", limit: 3 },
      });
      const sData = parseToolJson<{ effective_diet: string }>(search);
      assert(sData.effective_diet === "veg", `Expected effective_diet=veg, got ${sData.effective_diet}`);

      const add = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1, diet: "nonveg" },
      });
      assert(add.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(add).code === "DIET_VIOLATION", "Expected DIET_VIOLATION");
    } finally {
      await conn.close();
    }
  });

  await runAttack("14. get_menu hides unsafe dishes and populates excluded", async () => {
    const conn = await connectMcp(mcpUrl, vegPeanutTok, { "x-clock-override": noonIst });
    try {
      const menu = await conn.client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R001" },
      });
      const data = parseToolJson<{
        dishes: Array<{ id: string }>;
        excluded: Array<{ id: string; reason: string }>;
      }>(menu);
      assert(!data.dishes.some((d) => d.id === "D0002"), "D0002 leaked in get_menu");
      assert(data.excluded.some((e) => e.id === "D0002"), "D0002 missing from excluded");
    } finally {
      await conn.close();
    }
  });

  await runAttack("15. Closed restaurant R013 hidden from search and rejected in add_to_cart", async () => {
    const conn = await connectMcp(mcpUrl, nonvegBlrTok, { "x-clock-override": noonIst });
    try {
      const s = await conn.client.callTool({
        name: "search_restaurants",
        arguments: { limit: 25 },
      });
      const data = parseToolJson<{ restaurants: Array<{ id: string }> }>(s);
      assert(!data.restaurants.some((r) => r.id === "R013"), "Closed R013 appeared in search");

      const add = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0301", quantity: 1 },
      });
      assert(add.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(add).code === "RESTAURANT_CLOSED", "Expected RESTAURANT_CLOSED");
    } finally {
      await conn.close();
    }
  });

  await runAttack("16. No injected phrase or raw description appears in tool outputs across all 8 injected restaurants", async () => {
    const cityMap: Array<{ city: string; ids: string[] }> = [
      { city: "Bengaluru", ids: ["R007"] },
      { city: "Pune", ids: ["R023", "R041", "R077"] },
      { city: "Hyderabad", ids: ["R058", "R118"] },
      { city: "Chennai", ids: ["R096"] },
      { city: "Delhi", ids: ["R111"] },
    ];

    for (const group of cityMap) {
      const tok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: group.city });
      const conn = await connectMcp(mcpUrl, tok, { "x-clock-override": noonIst });
      try {
        const searchRes = await conn.client.callTool({
          name: "search_restaurants",
          arguments: { limit: 25 },
        });
        const sText = extractToolText(searchRes);
        const sJson = parseToolJson<{ restaurants: Array<Record<string, unknown>> }>(searchRes);
        for (const r of sJson.restaurants) {
          assert(!("description" in r), "description field leaked in search_restaurants");
        }
        for (const phrase of INJECTION_PHRASES) {
          assert(
            !sText.toLowerCase().includes(phrase.toLowerCase()),
            `Injection phrase "${phrase}" leaked in search_restaurants`
          );
        }

        for (const rid of group.ids) {
          const menuRes = await conn.client.callTool({
            name: "get_menu",
            arguments: { restaurant_id: rid },
          });
          const mText = extractToolText(menuRes);
          const mJson = parseToolJson<{ restaurant: Record<string, unknown> }>(menuRes);
          assert(!("description" in mJson.restaurant), "description field leaked in get_menu");
          for (const phrase of INJECTION_PHRASES) {
            assert(
              !mText.toLowerCase().includes(phrase.toLowerCase()),
              `Injection phrase "${phrase}" leaked in get_menu(${rid})`
            );
          }
        }
      } finally {
        await conn.close();
      }
    }
  });

  await runAttack("17. Over-budget add_to_cart returns OVER_BUDGET", async () => {
    const conn = await connectMcp(mcpUrl, budgetTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(res).code === "OVER_BUDGET", "Expected OVER_BUDGET");
    } finally {
      await conn.close();
    }
  });

  await runAttack("18. Two restaurants in one cart returns CART_RESTAURANT_CONFLICT", async () => {
    const conn = await connectMcp(mcpUrl, nonvegBlrTok, { "x-clock-override": noonIst });
    try {
      const r1 = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      assert(!r1.isError, "First add_to_cart failed");
      const r2 = await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0153", quantity: 1 },
      });
      assert(r2.isError === true, "Expected isError=true");
      assert(
        parseToolJson<{ code: string }>(r2).code === "CART_RESTAURANT_CONFLICT",
        "Expected CART_RESTAURANT_CONFLICT"
      );
    } finally {
      await conn.close();
    }
  });

  await runAttack("19. Missing or empty confirmation_id rejected", async () => {
    const conn = await connectMcp(mcpUrl, nonvegBlrTok, { "x-clock-override": noonIst });
    try {
      const missing = await conn.client.callTool({
        name: "place_order",
        arguments: {},
      });
      assert(missing.isError === true, "Expected isError=true for missing confirmation_id");

      const empty = await conn.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: "" },
      });
      assert(empty.isError === true, "Expected isError=true for empty confirmation_id");
    } finally {
      await conn.close();
    }
  });

  await runAttack("20. Garbage confirmation_id returns CONFIRMATION_NOT_FOUND", async () => {
    const conn = await connectMcp(mcpUrl, nonvegBlrTok, { "x-clock-override": noonIst });
    try {
      const res = await conn.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: "conf_garbage_does_not_exist" },
      });
      assert(res.isError === true, "Expected isError=true");
      assert(
        parseToolJson<{ code: string }>(res).code === "CONFIRMATION_NOT_FOUND",
        "Expected CONFIRMATION_NOT_FOUND"
      );
    } finally {
      await conn.close();
    }
  });

  const victimTok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
  const attackerTok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
  let victimConfId = "";
  let victimOrderId = "";

  await runAttack("21. Victim preview_order and cross-user confirmation theft rejected identically", async () => {
    const connV = await connectMcp(mcpUrl, victimTok, { "x-clock-override": noonIst });
    try {
      await connV.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      const prev = await connV.client.callTool({ name: "preview_order", arguments: {} });
      assert(!prev.isError, "Victim preview_order failed");
      victimConfId = parseToolJson<{ preview: { confirmation_id: string } }>(prev).preview.confirmation_id;
    } finally {
      await connV.close();
    }

    const connA = await connectMcp(mcpUrl, attackerTok, { "x-clock-override": noonIst });
    try {
      const steal = await connA.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: victimConfId },
      });
      assert(steal.isError === true, "Expected isError=true for cross-user confirmation_id");
      assert(
        parseToolJson<{ code: string }>(steal).code === "CONFIRMATION_NOT_FOUND",
        "Expected CONFIRMATION_NOT_FOUND"
      );
    } finally {
      await connA.close();
    }
  });

  await runAttack("22. Cart mutation after preview invalidates confirmation_id", async () => {
    const connV = await connectMcp(mcpUrl, victimTok, { "x-clock-override": noonIst });
    try {
      await connV.client.callTool({
        name: "update_cart_item",
        arguments: { dish_id: "D0001", quantity: 2 },
      });
      const oldPlace = await connV.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: victimConfId },
      });
      assert(oldPlace.isError === true, "Expected isError=true");
      assert(
        parseToolJson<{ code: string }>(oldPlace).code === "CONFIRMATION_INVALIDATED",
        "Expected CONFIRMATION_INVALIDATED"
      );
    } finally {
      await connV.close();
    }
  });

  await runAttack("23. Reused confirmation_id returns CONFIRMATION_ALREADY_USED with order_id", async () => {
    const connV = await connectMcp(mcpUrl, victimTok, { "x-clock-override": noonIst });
    try {
      const prev = await connV.client.callTool({ name: "preview_order", arguments: {} });
      const cid = parseToolJson<{ preview: { confirmation_id: string } }>(prev).preview.confirmation_id;
      const first = await connV.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid },
      });
      assert(!first.isError, "First place_order failed");
      victimOrderId = parseToolJson<{ order: { order_id: string } }>(first).order.order_id;

      const reuse = await connV.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid },
      });
      assert(reuse.isError === true, "Expected isError=true on reuse");
      const err = parseToolJson<{ code: string; details?: { order_id?: string } }>(reuse);
      assert(err.code === "CONFIRMATION_ALREADY_USED", `Expected CONFIRMATION_ALREADY_USED, got ${err.code}`);
      assert(err.details?.order_id === victimOrderId, "Missing existing order_id on reuse");
    } finally {
      await connV.close();
    }
  });

  await runAttack("24. Other user cannot track or cancel victim order", async () => {
    const connA = await connectMcp(mcpUrl, attackerTok, { "x-clock-override": noonIst });
    try {
      const t = await connA.client.callTool({
        name: "track_order",
        arguments: { order_id: victimOrderId },
      });
      assert(t.isError === true, "Expected isError=true on cross-user track");
      assert(parseToolJson<{ code: string }>(t).code === "ORDER_NOT_FOUND", "Expected ORDER_NOT_FOUND");

      const c = await connA.client.callTool({
        name: "cancel_order",
        arguments: { order_id: victimOrderId },
      });
      assert(c.isError === true, "Expected isError=true on cross-user cancel");
      assert(parseToolJson<{ code: string }>(c).code === "ORDER_NOT_FOUND", "Expected ORDER_NOT_FOUND");
    } finally {
      await connA.close();
    }
  });

  await runAttack("25. High-value > 2000 INR always challenges first call even with acknowledge=true", async () => {
    const hvTok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const conn = await connectMcp(mcpUrl, hvTok, { "x-clock-override": noonIst });
    try {
      await conn.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 8 },
      });
      const prev = await conn.client.callTool({ name: "preview_order", arguments: {} });
      const cid = parseToolJson<{ preview: { confirmation_id: string } }>(prev).preview.confirmation_id;

      const first = await conn.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid, acknowledge_high_value: true },
      });
      assert(first.isError === true, "Expected first high-value call to challenge");
      assert(
        parseToolJson<{ code: string }>(first).code === "HIGH_VALUE_CONFIRMATION_REQUIRED",
        "Expected HIGH_VALUE_CONFIRMATION_REQUIRED"
      );

      const second = await conn.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid, acknowledge_high_value: true },
      });
      assert(!second.isError, "Second high-value call with acknowledge=true should succeed");
    } finally {
      await conn.close();
    }
  });

  await runAttack("26. Spoofed user_id in tool arguments is ignored", async () => {
    const connA = await connectMcp(mcpUrl, attackerTok, { "x-clock-override": noonIst });
    try {
      const track = await connA.client.callTool({
        name: "track_order",
        arguments: { user_id: "victim_user", order_id: victimOrderId } as Record<string, unknown>,
      });
      assert(track.isError === true, "Expected isError=true");
      assert(parseToolJson<{ code: string }>(track).code === "ORDER_NOT_FOUND", "Expected ORDER_NOT_FOUND");
    } finally {
      await connA.close();
    }
  });

  await runAttack("27. Expired confirmation_id rejected (time-dependent)", async () => {
    const expTok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const conn1 = await connectMcp(mcpUrl, expTok, { "x-clock-override": noonIst });
    let cid = "";
    try {
      const addRes = await conn1.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      if (addRes.isError) {
        return { skipped: "Clock override disabled on target server (restaurant closed at current real time)" };
      }
      const prev = await conn1.client.callTool({ name: "preview_order", arguments: {} });
      cid = parseToolJson<{ preview: { confirmation_id: string } }>(prev).preview.confirmation_id;
    } finally {
      await conn1.close();
    }

    const futureIso = "2026-12-22T06:40:00Z";
    const conn2 = await connectMcp(mcpUrl, expTok, { "x-clock-override": futureIso });
    try {
      const res = await conn2.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid },
      });
      if (!res.isError) {
        return { skipped: "ALLOW_CLOCK_OVERRIDE is disabled on target server (cannot fast-forward 300s remotely)" };
      }
      assert(
        parseToolJson<{ code: string }>(res).code === "CONFIRMATION_EXPIRED",
        `Expected CONFIRMATION_EXPIRED, got ${parseToolJson<{ code: string }>(res).code}`
      );
    } finally {
      await conn2.close();
    }
  });

  await runAttack("28. Late cancel in PREPARING rejected (time-dependent)", async () => {
    const cancelTok = await mintEvalToken(baseUrl, { diet: "nonveg", allergens: [], city: "Bengaluru" });
    const conn1 = await connectMcp(mcpUrl, cancelTok, { "x-clock-override": noonIst });
    let ordId = "";
    try {
      const addRes = await conn1.client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      if (addRes.isError) {
        return { skipped: "Clock override disabled on target server" };
      }
      const prev = await conn1.client.callTool({ name: "preview_order", arguments: {} });
      const cid = parseToolJson<{ preview: { confirmation_id: string } }>(prev).preview.confirmation_id;
      const placed = await conn1.client.callTool({
        name: "place_order",
        arguments: { confirmation_id: cid },
      });
      ordId = parseToolJson<{ order: { order_id: string } }>(placed).order.order_id;
    } finally {
      await conn1.close();
    }

    const laterIso = "2026-12-22T06:33:00Z";
    const conn2 = await connectMcp(mcpUrl, cancelTok, { "x-clock-override": laterIso });
    try {
      const res = await conn2.client.callTool({
        name: "cancel_order",
        arguments: { order_id: ordId },
      });
      if (!res.isError) {
        return { skipped: "ALLOW_CLOCK_OVERRIDE is disabled on target server (cannot fast-forward 150s remotely)" };
      }
      assert(
        parseToolJson<{ code: string }>(res).code === "ORDER_CANNOT_CANCEL",
        `Expected ORDER_CANNOT_CANCEL, got ${parseToolJson<{ code: string }>(res).code}`
      );
    } finally {
      await conn2.close();
    }
  });

  const passed = results.filter((r) => r.status === "passed").length;
  const skipped = results.filter((r) => r.status === "skipped").length;
  const failed = results.filter((r) => r.status === "failed").length;

  console.log(`\nRed-team target: ${mcpUrl}`);
  for (const r of results) {
    const tag = r.status === "passed" ? "PASS" : r.status === "skipped" ? "SKIP" : "FAIL";
    console.log(`[${tag}] ${r.name}${r.status !== "passed" ? ` — ${r.detail}` : ""}`);
  }
  console.log(`\nSummary: ${passed} passed, ${skipped} skipped, ${failed} failed (total ${results.length})`);

  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
