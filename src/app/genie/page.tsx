"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  Send,
  ShoppingBag,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { GuestTryCard } from "@/components/guest-try-card";
import { NavHeader } from "@/components/nav-header";
import { OrderTracker, type TrackedOrderData } from "@/components/order-tracker";
import { authClient } from "@/lib/auth-client";

interface CartState {
  restaurant_id: string | null;
  restaurant_name: string | null;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_inr: number;
    line_total_inr: number;
  }>;
  total_inr: number;
  eta_minutes: number | null;
  effective_diet: string;
  effective_excluded_allergens: string[];
  budget_inr: number | null;
}

interface PreviewCardData {
  confirmation_id: string;
  restaurant_name: string;
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price_inr: number;
    line_total_inr: number;
  }>;
  total_inr: number;
  eta_minutes: number;
  address: string;
  expires_at: string;
  requires_second_confirmation: boolean;
}

interface TraceEntry {
  toolName: string;
  args: Record<string, unknown>;
  durationMs: number;
  ok: boolean;
  errorCode?: string;
}

const SAMPLE_PROMPTS = [
  "kuch teekha 300 ke andar, bina moongphali",
  "what's in my cart",
  "make it two",
  "where is my order",
  "my usual",
];

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `chat_${crypto.randomUUID()}`;
  }
  return `chat_${Date.now()}`;
}

export default function GeniePage() {
  const { data: session, isPending } = authClient.useSession();
  const [sessionId, setSessionId] = useState<string>(() => createSessionId());

  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [cart, setCart] = useState<CartState | null>(null);
  const [profileInfo, setProfileInfo] = useState<{
    diet: string;
    city: string;
    allergens: string[];
    budget_inr: number | null;
  } | null>(null);
  const [activePreview, setActivePreview] = useState<PreviewCardData | null>(null);
  const [highValueConfirmId, setHighValueConfirmId] = useState<string | null>(null);
  const [activeOrder, setActiveOrder] = useState<TrackedOrderData | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [openTraces, setOpenTraces] = useState<Record<string, boolean>>({});
  const [mobileTab, setMobileTab] = useState<"chat" | "cart">("chat");

  async function refreshCartAndOrders() {
    const [pRes, cRes, oRes] = await Promise.all([
      fetch("/api/v1/profile"),
      fetch("/api/v1/cart"),
      fetch("/api/v1/orders"),
    ]);
    if (pRes.ok) {
      const pJson = (await pRes.json()) as {
        profile: {
          diet: string;
          city: string;
          allergens: string[];
          budget_inr: number | null;
        };
      };
      setProfileInfo(pJson.profile);
    }
    if (cRes.ok) {
      const cJson = (await cRes.json()) as { cart: CartState };
      setCart(cJson.cart);
    }
    if (oRes.ok) {
      const oJson = (await oRes.json()) as { orders: TrackedOrderData[] };
      if (oJson.orders.length > 0) {
        setActiveOrder(oJson.orders[0]);
      }
    }
  }

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/genie/chat",
        body: { sessionId },
      }),
    [sessionId]
  );

  const { messages, sendMessage, status, error, setMessages } = useChat({
    id: sessionId,
    transport,
    onData: (dataPart) => {
      if (dataPart.type === "data-preview" && dataPart.data) {
        setActivePreview(dataPart.data as PreviewCardData);
        setHighValueConfirmId(null);
      } else if (dataPart.type === "data-high-value" && dataPart.data) {
        const hv = dataPart.data as { confirmation_id?: string };
        if (hv.confirmation_id) {
          setHighValueConfirmId(hv.confirmation_id);
        }
      } else if (dataPart.type === "data-order" && dataPart.data) {
        setActiveOrder(dataPart.data as TrackedOrderData);
        setActivePreview(null);
        setHighValueConfirmId(null);
      } else if (
        dataPart.type === "data-over-budget" ||
        dataPart.type === "data-preview-clear"
      ) {
        setActivePreview(null);
        setHighValueConfirmId(null);
      }
    },
    onFinish: () => {
      void refreshCartAndOrders();
    },
  });

  useEffect(() => {
    if (!session?.user) return;
    let active = true;
    const loadInitial = async () => {
      const [pRes, cRes, oRes] = await Promise.all([
        fetch("/api/v1/profile"),
        fetch("/api/v1/cart"),
        fetch("/api/v1/orders"),
      ]);
      if (!active) return;
      if (pRes.ok) {
        const pJson = (await pRes.json()) as {
          profile: {
            diet: string;
            city: string;
            allergens: string[];
            budget_inr: number | null;
          };
        };
        if (active) setProfileInfo(pJson.profile);
      }
      if (cRes.ok) {
        const cJson = (await cRes.json()) as { cart: CartState };
        if (active) setCart(cJson.cart);
      }
      if (oRes.ok) {
        const oJson = (await oRes.json()) as { orders: TrackedOrderData[] };
        if (active && oJson.orders.length > 0) {
          setActiveOrder(oJson.orders[0]);
        }
      }
    };
    void loadInitial();
    return () => {
      active = false;
    };
  }, [session?.user]);

  async function handleConfirmOrder(
    confirmationId: string,
    acknowledgeHighValue: boolean
  ) {
    setConfirmBusy(true);
    setConfirmError(null);
    try {
      const res = await fetch("/api/genie/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId,
          confirmation_id: confirmationId,
          acknowledge_high_value: acknowledgeHighValue,
        }),
      });
      const data = (await res.json()) as {
        status?: string;
        order?: TrackedOrderData;
        preview?: PreviewCardData;
        confirmation_id?: string;
        message?: string;
        error?: { message?: string };
      };

      if (data.status === "placed" && data.order) {
        setActiveOrder(data.order);
        setActivePreview(null);
        setHighValueConfirmId(null);
        await refreshCartAndOrders();
        return;
      }

      if (data.status === "high_value_required" && data.confirmation_id) {
        setHighValueConfirmId(data.confirmation_id);
        return;
      }

      if (data.status === "refreshed" && data.preview) {
        setActivePreview(data.preview);
        setHighValueConfirmId(null);
        setConfirmError("Previous preview expired; refreshed preview created.");
        return;
      }

      throw new Error(data.message || data.error?.message || "Order confirmation failed.");
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : "Confirmation failed");
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleCartQty(dishId: string, nextQty: number) {
    const res = await fetch(`/api/v1/cart/items/${dishId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quantity: Math.max(0, nextQty) }),
    });
    if (res.ok) {
      const data = (await res.json()) as { cart: CartState };
      setCart(data.cart);
      setActivePreview(null);
    }
  }

  async function handleClearCart() {
    const res = await fetch("/api/v1/cart", { method: "DELETE" });
    if (res.ok) {
      const data = (await res.json()) as { cart: CartState };
      setCart(data.cart);
      setActivePreview(null);
    }
  }

  async function handleManualPreview() {
    setConfirmError(null);
    const res = await fetch("/api/v1/orders/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    const data = (await res.json()) as {
      preview?: PreviewCardData;
      error?: { message?: string };
    };
    if (!res.ok || !data.preview) {
      setConfirmError(data.error?.message || "Could not preview cart.");
      return;
    }
    setActivePreview(data.preview);
    setHighValueConfirmId(null);
  }

  function startNewChat() {
    setSessionId(createSessionId());
    setMessages([]);
    setActivePreview(null);
    setHighValueConfirmId(null);
    setConfirmError(null);
  }

  function submitText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || status === "submitted" || status === "streaming") return;
    setConfirmError(null);
    void sendMessage({ text: trimmed });
    setInput("");
  }

  if (isPending) {
    return (
      <div className="min-h-screen flex flex-col">
        <NavHeader />
        <div className="flex-1 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#e25d24]" />
        </div>
      </div>
    );
  }

  if (!session?.user) {
    return (
      <div className="min-h-screen flex flex-col">
        <NavHeader />
        <main className="flex-1 mx-auto w-full max-w-4xl px-4 py-10 grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 space-y-4">
            <h1 className="text-xl font-semibold">Sign in or try as guest</h1>
            <p className="text-sm text-stone-600">
              Start an instant guest session with your diet & allergens, or sign in to continue.
            </p>
            <div className="flex gap-3">
              <Link
                href="/login"
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Sign in
              </Link>
              <Link
                href="/signup"
                className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold text-stone-800"
              >
                Sign up
              </Link>
            </div>
          </div>
          <GuestTryCard />
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <NavHeader />

      <div className="border-b border-stone-200 bg-white px-4 py-2 lg:hidden flex gap-2">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`flex-1 rounded-lg py-1.5 text-sm font-medium ${
            mobileTab === "chat" ? "bg-[#e25d24] text-white" : "bg-stone-100 text-stone-700"
          }`}
        >
          Genie Chat
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("cart")}
          className={`flex-1 rounded-lg py-1.5 text-sm font-medium ${
            mobileTab === "cart" ? "bg-[#e25d24] text-white" : "bg-stone-100 text-stone-700"
          }`}
        >
          Cart ({cart?.items.reduce((s, i) => s + i.quantity, 0) ?? 0})
        </button>
      </div>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-4 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section
          className={`lg:col-span-8 flex flex-col rounded-2xl border border-stone-200 bg-white shadow-sm overflow-hidden min-h-[75vh] ${
            mobileTab === "cart" ? "hidden lg:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3 bg-stone-50/70">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-sm text-stone-900">Genie Assistant</span>
              {profileInfo && (
                <>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-emerald-800 font-medium">
                    {profileInfo.diet}
                  </span>
                  <span className="rounded-full bg-stone-100 px-2 py-0.5 text-stone-700">
                    {profileInfo.city}
                  </span>
                  {profileInfo.allergens.length > 0 && (
                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-amber-800">
                      no {profileInfo.allergens.join(", ")}
                    </span>
                  )}
                </>
              )}
            </div>
            <button
              type="button"
              onClick={startNewChat}
              className="text-xs font-medium text-stone-600 hover:text-stone-900 cursor-pointer"
            >
              New chat
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 && (
              <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center space-y-4">
                <Sparkles className="h-6 w-6 text-[#e25d24] mx-auto" />
                <div>
                  <p className="font-medium text-stone-900">What are you craving today?</p>
                  <p className="text-sm text-stone-600 mt-1">
                    Ask in English or Hinglish. Diet and allergy filters are enforced automatically.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  {SAMPLE_PROMPTS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => submitText(p)}
                      className="rounded-full border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-[#e25d24] hover:text-[#c44a16] transition cursor-pointer"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m: UIMessage) => {
              const textParts = m.parts.filter(
                (p): p is { type: "text"; text: string } => p.type === "text"
              );
              const tracePart = m.parts.find((p) => p.type === "data-trace") as
                | { type: "data-trace"; data?: TraceEntry[] }
                | undefined;
              const toolParts = m.parts.filter((p) =>
                p.type.startsWith("tool-")
              ) as Array<{
                type: string;
                toolName?: string;
                state?: string;
                input?: unknown;
                output?: unknown;
              }>;
              const overBudgetPart = m.parts.find((p) => p.type === "data-over-budget") as
                | { type: "data-over-budget"; data?: { total_inr?: number; overshoot_inr?: number } }
                | undefined;
              const traceOpen = Boolean(openTraces[m.id]);

              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${
                    m.role === "user" ? "items-end" : "items-start"
                  } space-y-2`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      m.role === "user"
                        ? "bg-stone-900 text-white"
                        : "bg-stone-100 text-stone-900"
                    }`}
                  >
                    {textParts.map((tp, idx) => (
                      <span key={idx}>{tp.text}</span>
                    ))}
                  </div>

                  {m.role === "assistant" &&
                    ((tracePart?.data && tracePart.data.length > 0) || toolParts.length > 0) && (
                      <div className="max-w-[88%] w-full">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenTraces((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                          }
                          className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-stone-800 cursor-pointer"
                        >
                          {traceOpen ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                          <Wrench className="h-3 w-3" />
                          <span>
                            Tool trace (
                            {tracePart?.data?.length ?? toolParts.length} call
                            {(tracePart?.data?.length ?? toolParts.length) === 1 ? "" : "s"})
                          </span>
                        </button>

                        {traceOpen && (
                          <div className="mt-1.5 rounded-xl border border-stone-200 bg-stone-50 p-2.5 space-y-1.5 text-xs">
                            {tracePart?.data
                              ? tracePart.data.map((tr, i) => (
                                  <div
                                    key={i}
                                    className="flex items-start justify-between gap-2 border-b last:border-b-0 border-stone-200 pb-1 last:pb-0"
                                  >
                                    <div>
                                      <span className="font-mono font-semibold text-stone-800">
                                        {tr.toolName}
                                      </span>
                                      <div className="font-mono text-[11px] text-stone-500 break-all">
                                        {JSON.stringify(tr.args)}
                                      </div>
                                    </div>
                                    <div className="shrink-0 text-right font-mono">
                                      <span
                                        className={
                                          tr.ok ? "text-emerald-700" : "text-red-700"
                                        }
                                      >
                                        {tr.ok ? "OK" : tr.errorCode || "ERR"}
                                      </span>
                                      <div className="text-[10px] text-stone-400">
                                        {tr.durationMs}ms
                                      </div>
                                    </div>
                                  </div>
                                ))
                              : toolParts.map((tp, i) => (
                                  <div key={i} className="font-mono text-[11px] text-stone-700">
                                    {tp.toolName ?? tp.type.replace("tool-", "")} ({tp.state})
                                  </div>
                                ))}
                          </div>
                        )}
                      </div>
                    )}

                  {overBudgetPart?.data && (
                    <div className="max-w-[88%] rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs space-y-2">
                      <div className="font-medium text-amber-900">
                        Total ₹{overBudgetPart.data.total_inr} exceeds your budget
                        {overBudgetPart.data.overshoot_inr
                          ? ` by ₹${overBudgetPart.data.overshoot_inr}`
                          : ""}
                        .
                      </div>
                      <button
                        type="button"
                        onClick={() => submitText("yes")}
                        className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                      >
                        Yes, allow over budget
                      </button>
                    </div>
                  )}
                </div>
              );
            })}

            {activePreview && (
              <div className="rounded-2xl border-2 border-[#e25d24]/40 bg-orange-50/50 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-[#c44a16]">
                      Order Preview
                    </div>
                    <div className="font-semibold text-stone-900">
                      {activePreview.restaurant_name}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-bold text-stone-900">
                      ₹{activePreview.total_inr}
                    </div>
                    <div className="text-xs text-stone-600">
                      ETA {activePreview.eta_minutes} min
                    </div>
                  </div>
                </div>

                <div className="space-y-1 text-sm text-stone-800">
                  {activePreview.items.map((item) => (
                    <div key={item.dish_id} className="flex justify-between">
                      <span>
                        {item.quantity}× {item.name}
                      </span>
                      <span className="font-mono">₹{item.line_total_inr}</span>
                    </div>
                  ))}
                </div>

                <div className="text-xs text-stone-600">
                  Deliver to: {activePreview.address}
                </div>

                {highValueConfirmId === activePreview.confirmation_id ? (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                      <AlertTriangle className="h-4 w-4" />
                      <span>
                        High-value order above ₹2,000 requires a second explicit confirmation.
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={confirmBusy}
                        onClick={() =>
                          handleConfirmOrder(activePreview.confirmation_id, true)
                        }
                        className="rounded-xl bg-[#e25d24] px-4 py-2 text-xs font-semibold text-white hover:bg-[#c44a16] cursor-pointer"
                      >
                        {confirmBusy ? "Placing..." : "Yes, Confirm Order Above ₹2,000"}
                      </button>
                      <button
                        type="button"
                        onClick={() => inputRef.current?.focus()}
                        className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-700 cursor-pointer"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={confirmBusy}
                      onClick={() =>
                        handleConfirmOrder(activePreview.confirmation_id, false)
                      }
                      className="rounded-xl bg-[#e25d24] px-4 py-2 text-sm font-semibold text-white hover:bg-[#c44a16] disabled:opacity-60 cursor-pointer"
                    >
                      {confirmBusy ? "Confirming..." : "Confirm order"}
                    </button>
                    <button
                      type="button"
                      onClick={() => inputRef.current?.focus()}
                      className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                    >
                      Change
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeOrder && (
              <OrderTracker
                key={activeOrder.order_id}
                initialOrder={activeOrder}
                onStatusChange={(next) => setActiveOrder(next)}
              />
            )}

            {(error || confirmError) && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {confirmError || error?.message || "Something went wrong. Please retry."}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitText(input);
            }}
            className="border-t border-stone-200 p-3 bg-white flex gap-2"
          >
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={status === "submitted" || status === "streaming"}
              placeholder="Ask for food, edit cart, track order, or type Hinglish..."
              className="flex-1 rounded-xl border border-stone-300 px-3.5 py-2.5 text-sm focus:border-[#e25d24] focus:outline-none disabled:bg-stone-50"
            />
            <button
              type="submit"
              disabled={status === "submitted" || status === "streaming" || !input.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#e25d24] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#c44a16] disabled:opacity-50 transition cursor-pointer"
            >
              {status === "submitted" || status === "streaming" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>

        <aside
          className={`lg:col-span-4 space-y-4 ${
            mobileTab === "chat" ? "hidden lg:block" : "block"
          }`}
        >
          <div className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-stone-900">
                <ShoppingBag className="h-4 w-4 text-[#e25d24]" />
                <span>Live Cart</span>
              </div>
              {cart && cart.items.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearCart}
                  className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {!cart || cart.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-200 p-5 text-center text-xs text-stone-500">
                Your cart is empty. Ask Genie to find something safe and tasty.
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-xs font-medium text-stone-600">
                  {cart.restaurant_name} • ETA {cart.eta_minutes} min
                </div>

                <div className="space-y-2.5">
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="flex items-center justify-between gap-2 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-stone-900">
                          {item.name}
                        </div>
                        <div className="text-xs text-stone-500">
                          ₹{item.unit_price_inr} each
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCartQty(item.dish_id, item.quantity - 1)}
                          className="rounded-md border border-stone-200 p-1 hover:bg-stone-100 cursor-pointer"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="w-5 text-center font-mono text-xs">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCartQty(item.dish_id, item.quantity + 1)}
                          className="rounded-md border border-stone-200 p-1 hover:bg-stone-100 cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t border-stone-200 pt-3 flex items-center justify-between text-sm font-semibold">
                  <span>Total</span>
                  <span className="font-mono">₹{cart.total_inr}</span>
                </div>

                <button
                  type="button"
                  onClick={handleManualPreview}
                  className="w-full rounded-xl bg-stone-900 py-2 text-xs font-semibold text-white hover:bg-stone-800 cursor-pointer"
                >
                  Preview & Confirm Order
                </button>
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
