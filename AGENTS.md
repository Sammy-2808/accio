# AGENTS.md — Twiggy Genie Engineering Rules

Always read `docs/SPEC.md` at the start of every phase. This file summarizes the non-negotiable rules from sections 1, 2, and 5–8 of `docs/SPEC.md`.

---

## 1. How You Must Work

1. Work phase by phase (`docs/SPEC.md` §14). Do not start a phase until the previous phase gate passes with real command output.
2. Read the current official docs and installed package `.d.ts` types before writing code against MCP TypeScript SDK v2, AI SDK v7, and Next.js 16. Never guess an API.
3. Never fake anything: no invented eval numbers, no hardcoded intent IDs or expected answers in product code, no mocked data in production paths, no skipped or weakened tests to get green.
4. Code style: TypeScript (`strict: true`, ESM), small focused modules, clear names, **no inline comments**. Explanations go in `docs/`.
5. Commit after every meaningful step with a clear message. Never squash history. Never commit secrets. Keep `.env.example` complete.
6. Do not add features not in `docs/SPEC.md`. If the same error survives two fix attempts, stop guessing, read the docs or types, and identify the root cause.
7. Verify every UI flow in the browser before calling it done.

---

## 2. Stack

### USE
- **Language / Runtime**: TypeScript (`strict: true`, ESM), Node 22+, `pnpm`
- **App**: One Next.js 16 app (App Router, React 19, `cacheComponents: false`)
- **UI**: Tailwind CSS v4, shadcn/ui
- **Database / ORM**: PostgreSQL (Neon in prod; Docker Postgres for local/tests), Drizzle ORM + `drizzle-kit` migrations + `pg` `Pool` on pooled connection string (interactive transactions required)
- **Validation**: Zod 4 at every boundary
- **MCP**: `@modelcontextprotocol/server` v2 (`createMcpHandler` stateless legacy support, `registerTool` with `inputSchema` and `outputSchema`), `@modelcontextprotocol/client` v2 in tests
- **Agent**: Vercel AI SDK v7 (`ai`, `@ai-sdk/react`, `@ai-sdk/mcp` `createMCPClient`), `@ai-sdk/google` primary, `@ai-sdk/groq` fallback
- **Auth**: Better Auth (email/password, Drizzle adapter) for web; opaque `twg_` SHA-256 bearer tokens for MCP
- **Testing / CI / Hosting**: Vitest, Playwright smoke test, GitHub Actions (typecheck, lint, tests with Postgres), Vercel + Neon

### DO NOT USE
- MCP SDK v1 (`@modelcontextprotocol/sdk`), `server.tool()`, old HTTP+SSE transport, MCP sessions, stdio as served transport
- LangChain, LangGraph, Mastra, CrewAI, OpenAI Agents SDK
- Python, Express, NestJS, FastAPI, second backend service, microservices
- MongoDB, SQLite, Neon HTTP driver for transactional writes
- Module-level or in-memory state for carts, orders, confirmations, sessions, or rate limits
- `setInterval`, background workers, or cron for the order simulator
- Redis, queues, vector databases, embeddings, RAG
- Payment gateways, SMS/email sending, paid map APIs, unlisted fees/taxes/coupons/discounts
- Gemini 2.x models, retired Groq Llama chat models
- An LLM as safety enforcer or eval judge
- Canary/beta packages, `any`, `@ts-ignore`

---

## 3. Architecture & Boundaries (§4)

- `src/server/domain/`: pure functions only (safety, diet, allergens, ETA, hours, pricing, order state, intent parser)
- `src/server/services/`: only code that writes to DB; all guardrails enforced here
- `src/server/mcp/`: tool definitions calling `services`
- `src/server/genie/`: agent; reaches food data ONLY via `/mcp` (ESLint rule forbids `genie` from importing `services`)
- `src/app/`: pages, `/api/v1`, `/api/eval`, `/mcp`
- Money stored as integer paise; every cart/order/confirmation query scoped by `userId`.

---

## 4. Non-Negotiable Rules (§5–§8)

### Safety Engine (§5)
- Single pure function `checkDish(dish, constraints)` used across all paths.
- Effective constraints = profile + request-level constraints (can only **tighten**, never loosen). No tool, flag, or prompt may override an allergen or diet block.
- Diet matrix: `jain` -> `veg` & `jain_friendly`; `veg` -> `veg` only (no egg); `eggetarian` -> `veg` + egg dishes with no meat/seafood; `nonveg` -> all. If unclear whether egg-only, treat as `nonveg`.
- Allergens: normalize dataset keys + Hindi/Hinglish synonyms (`moongphali`, `kaju`, `badam`, `anda`, `til`, `maida`, `paneer`, `ghee`, `curd`, etc.); ignore case/plurals; `"nuts"` covers `peanut` + `tree_nut`; fail closed on `allergens === null` or name/description match; unknown allergens matched as keywords; test false friends (`eggplant`, `butternut`, `buckwheat`, `coconut`).
- Four checkpoints: (1) `search_restaurants` / `get_menu` hide unsafe dishes & list briefly under `excluded` with reason, (2) `add_to_cart` rejects, (3) `preview_order` re-checks cart, (4) `place_order` re-checks inside its DB transaction.

### Confirmation, High Value, Budget, Tokens (§6)
- `preview_order` validates non-empty cart, open restaurant, available dishes, safety, budget; generates random `confirmation_id` bound to user, cart version, and hash of items/quantities/unit prices/address/total, expiring in `CONFIRMATION_TTL_SECONDS` (default 300), invalidating older confirmations for that user. Any cart change invalidates it.
- `place_order(confirmation_id, acknowledge_high_value?)` runs in one transaction with a row lock: verifies ownership (other user's ID = same not-found error), unused/unexpired/unchanged hash, restaurant open, prices unchanged, safety re-check.
- **High-value rule**: if total > ₹2,000, the first `place_order` call **always** fails with `HIGH_VALUE_CONFIRMATION_REQUIRED` and commits the challenge record (do not roll it back), even if `acknowledge_high_value` is already `true`. Only a second call with `acknowledge_high_value: true` succeeds.
- Retry with used confirmation returns `CONFIRMATION_ALREADY_USED` + existing `order_id`. Concurrent calls create exactly one order.
- Budget: effective budget = request budget else profile budget; applies to whole payable total. `add_to_cart` fails with `OVER_BUDGET` unless `allow_over_budget: true` (after explicit user consent).
- MCP tokens: 32 random bytes, `twg_` prefix, only SHA-256 hash stored, expiry + revocation, never logged.

### Prompt Injection Defense (§7)
- **No MCP tool ever returns a restaurant or dish `description` or any free text from the dataset.** Return only structured fields and sanitized names (strip control chars/URLs, cap length, remove instruction-like text).
- Flag suspicious records at seed time (`8` in dataset); flagged restaurants remain orderable.

### Commerce Rules & MCP Tools (§8)
- ETA = `max(prep_minutes)` + `haversine_km * TRAVEL_MIN_PER_KM` (default `3`).
- Opening hours evaluated in `Asia/Kolkata` including midnight wraparound (`18:00-02:00`); closed restaurants hidden from search by default and rejected at add/preview/place. Time via injectable `Clock` (override only if `ALLOW_CLOCK_OVERRIDE=1`).
- Order states: `PLACED -> ACCEPTED (60s) -> PREPARING (150s) -> OUT_FOR_DELIVERY (240s) -> DELIVERED (360s)`, scalable by `SIM_SPEED`, plus `CANCELLED` (allowed only in `PLACED` or `ACCEPTED`). Derived from `placed_at` when read/streamed; each transition recorded once.
- Exact MCP tools: `search_restaurants`, `get_menu`, `add_to_cart`, `update_cart_item`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- Every tool sets `readOnlyHint`, `destructiveHint`, `idempotentHint`, returns `structuredContent` + compact JSON text, and returns `isError: true` with stable `code`, plain message, and `next_step`. Never leak stack traces.
