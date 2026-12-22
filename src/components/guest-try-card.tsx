"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { authClient } from "@/lib/auth-client";

const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
] as const;

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"] as const;

const ALLERGEN_OPTIONS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "egg",
  "soy",
  "shellfish",
  "fish",
] as const;

export function GuestTryCard() {
  const router = useRouter();
  const { refetch } = authClient.useSession();
  const [diet, setDiet] = useState<(typeof DIETS)[number]["value"]>("veg");
  const [city, setCity] = useState<(typeof CITIES)[number]>("Bengaluru");
  const [allergens, setAllergens] = useState<string[]>(["peanut"]);
  const [budget, setBudget] = useState<string>("500");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleStartGuest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const budgetNum = budget.trim() ? Number(budget) : null;
      const res = await fetch("/api/auth/guest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet,
          city,
          allergens,
          budget_inr: budgetNum && Number.isFinite(budgetNum) && budgetNum > 0 ? budgetNum : null,
        }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(data.error?.message || "Could not start guest session.");
      }
      await refetch();
      router.push("/genie");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start guest session");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleStartGuest}
      className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-5"
    >
      <div>
        <h2 className="text-lg font-semibold text-stone-900">Try as guest</h2>
        <p className="text-sm text-stone-600 mt-1">
          Pick a test profile and jump straight into Genie chat with real database guardrails.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block text-sm">
          <span className="font-medium text-stone-700">Diet</span>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number]["value"])}
            className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
          >
            {DIETS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block text-sm">
          <span className="font-medium text-stone-700">City</span>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value as (typeof CITIES)[number])}
            className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <span className="block text-sm font-medium text-stone-700">Allergens to exclude</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALLERGEN_OPTIONS.map((item) => {
            const active = allergens.includes(item);
            return (
              <button
                key={item}
                type="button"
                onClick={() => toggleAllergen(item)}
                className={`rounded-full px-3 py-1 text-xs font-medium border transition cursor-pointer ${
                  active
                    ? "border-[#e25d24] bg-orange-50 text-[#c44a16]"
                    : "border-stone-200 bg-stone-50 text-stone-600 hover:bg-stone-100"
                }`}
              >
                {item.replace("_", " ")}
              </button>
            );
          })}
        </div>
      </div>

      <label className="block text-sm">
        <span className="font-medium text-stone-700">Default budget (INR, optional)</span>
        <input
          type="number"
          min={50}
          max={50000}
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          placeholder="500"
          className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
        />
      </label>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#e25d24] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#c44a16] disabled:opacity-60 transition cursor-pointer"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
        <span>{loading ? "Creating guest session..." : "Try as guest"}</span>
      </button>
    </form>
  );
}
