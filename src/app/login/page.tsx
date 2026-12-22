"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { GuestTryCard } from "@/components/guest-try-card";
import { NavHeader } from "@/components/nav-header";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await authClient.signIn.email({ email, password });
    setLoading(false);
    if (res.error) {
      setError(res.error.message || "Invalid email or password.");
      return;
    }
    router.push("/genie");
    router.refresh();
  }

  return (
    <div className="min-h-screen flex flex-col">
      <NavHeader />
      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-10 grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-4"
        >
          <h1 className="text-xl font-semibold text-stone-900">Sign in to Twiggy Genie</h1>
          <p className="text-sm text-stone-600">
            Access your saved diet, allergen exclusions, past orders, and MCP tokens.
          </p>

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

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-800 disabled:opacity-60 transition cursor-pointer"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{loading ? "Signing in..." : "Sign in"}</span>
          </button>

          <p className="text-sm text-stone-600 text-center">
            New here?{" "}
            <Link href="/signup" className="font-medium text-[#c44a16] hover:underline">
              Create an account
            </Link>
          </p>
        </form>

        <GuestTryCard />
      </main>
    </div>
  );
}
