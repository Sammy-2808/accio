import Link from "next/link";
import { ShieldCheck, Terminal, UtensilsCrossed } from "lucide-react";
import { GuestTryCard } from "@/components/guest-try-card";
import { NavHeader } from "@/components/nav-header";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col">
      <NavHeader />
      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-10 sm:py-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-medium text-[#c44a16]">
              <span>120 Restaurants • 3,000 Dishes • 6 Cities</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-stone-900 leading-tight">
              Order food fast, without breaking diet, allergen, or budget rules.
            </h1>

            <p className="text-base sm:text-lg text-stone-600 max-w-2xl leading-relaxed">
              Twiggy Genie routes every search, cart edit, preview, and order through
              deterministic code guardrails and a Streamable HTTP MCP server. No LLM ever
              bypasses your allergies or places an order without your explicit confirmation.
            </p>

            <div className="flex flex-wrap gap-3">
              <Link
                href="/genie"
                className="rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 transition"
              >
                Open Genie Chat
              </Link>
              <Link
                href="/signup"
                className="rounded-xl border border-stone-300 bg-white px-5 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50 transition"
              >
                Create Account
              </Link>
              <Link
                href="/login"
                className="rounded-xl border border-transparent px-4 py-2.5 text-sm font-semibold text-stone-600 hover:text-stone-900 transition"
              >
                Sign in
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <ShieldCheck className="h-5 w-5 text-[#e25d24]" />
                <h3 className="mt-2 font-semibold text-sm">4-Stage Safety Gate</h3>
                <p className="mt-1 text-xs text-stone-600">
                  Jain, veg, eggetarian, and Hinglish allergen synonyms checked in pure TypeScript + SQL transactions.
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <UtensilsCrossed className="h-5 w-5 text-[#e25d24]" />
                <h3 className="mt-2 font-semibold text-sm">Live SSE Tracking</h3>
                <p className="mt-1 text-xs text-stone-600">
                  Deterministic order lifecycle from PLACED to DELIVERED with valid cancellation windows.
                </p>
              </div>
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <Terminal className="h-5 w-5 text-[#e25d24]" />
                <h3 className="mt-2 font-semibold text-sm">Connect MCP Clients</h3>
                <p className="mt-1 text-xs text-stone-600">
                  Issue scoped bearer tokens on your profile to connect Cursor, Claude Desktop, or MCP Inspector.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <GuestTryCard />
          </div>
        </div>
      </main>
    </div>
  );
}
