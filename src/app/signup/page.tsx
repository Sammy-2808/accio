"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { NavHeader } from "@/components/nav-header";
import { authClient } from "@/lib/auth-client";

const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
] as const;

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"] as const;

export default function SignupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [diet, setDiet] = useState<(typeof DIETS)[number]["value"]>("veg");
  const [city, setCity] = useState<(typeof CITIES)[number]>("Bengaluru");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await authClient.signUp.email({ name, email, password });
    if (res.error) {
      setLoading(false);
      setError(res.error.message || "Could not create account.");
      return;
    }

    await fetch("/api/v1/profile", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diet, city, allergens: [] }),
    });

    setLoading(false);
    router.push("/profile");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col">
      <NavHeader />
      <main className="flex-1 mx-auto w-full max-w-lg px-4 py-10">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-4"
        >
          <h1 className="text-xl font-semibold text-stone-900">Create your account</h1>
          <p className="text-sm text-stone-600">
            Save your food preferences and connect external MCP assistants.
          </p>

          <label className="block text-sm">
            <span className="font-medium text-stone-700">Name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Aarav Sharma"
              className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-stone-700">Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
            />
          </label>

          <label className="block text-sm">
            <span className="font-medium text-stone-700">Password</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-[#e25d24] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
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
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{loading ? "Creating account..." : "Create account"}</span>
          </button>

          <p className="text-sm text-stone-600 text-center">
            Already registered?{" "}
            <Link href="/login" className="font-medium text-[#c44a16] hover:underline">
              Sign in
            </Link>
          </p>
        </form>
      </main>
    </div>
  );
}
