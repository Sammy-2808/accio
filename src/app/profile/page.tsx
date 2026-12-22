"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Loader2, MapPin, Plus, Trash2 } from "lucide-react";
import { GuestTryCard } from "@/components/guest-try-card";
import { NavHeader } from "@/components/nav-header";
import { authClient } from "@/lib/auth-client";

const DIETS = [
  { value: "veg", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "nonveg", label: "Non-Veg" },
] as const;

const LOCALITIES: Record<string, Array<{ label: string; lat: number; lng: number }>> = {
  Bengaluru: [
    { label: "Bengaluru City Center", lat: 12.96801, lng: 77.5871 },
    { label: "Indiranagar", lat: 12.9784, lng: 77.6408 },
    { label: "Koramangala", lat: 12.9352, lng: 77.6245 },
    { label: "Jayanagar", lat: 12.925, lng: 77.5938 },
    { label: "Malleshwaram", lat: 13.0055, lng: 77.5692 },
  ],
  Mumbai: [
    { label: "Mumbai City Center", lat: 19.05897, lng: 72.87822 },
    { label: "Bandra West", lat: 19.0596, lng: 72.8295 },
    { label: "Andheri West", lat: 19.1364, lng: 72.8296 },
    { label: "Powai", lat: 19.1176, lng: 72.906 },
  ],
  Delhi: [
    { label: "Delhi City Center", lat: 28.62248, lng: 77.21457 },
    { label: "Connaught Place", lat: 28.6315, lng: 77.2167 },
    { label: "Hauz Khas", lat: 28.5494, lng: 77.2001 },
    { label: "Preet Vihar", lat: 28.6419, lng: 77.2952 },
  ],
  Hyderabad: [
    { label: "Hyderabad City Center", lat: 17.38923, lng: 78.48036 },
    { label: "Banjara Hills", lat: 17.4156, lng: 78.4347 },
    { label: "Begumpet", lat: 17.4447, lng: 78.4664 },
    { label: "Madhapur", lat: 17.4486, lng: 78.3908 },
  ],
  Pune: [
    { label: "Pune City Center", lat: 18.51159, lng: 73.87447 },
    { label: "Koregaon Park", lat: 18.5362, lng: 73.8939 },
    { label: "Kothrud", lat: 18.5074, lng: 73.8077 },
    { label: "Viman Nagar", lat: 18.5679, lng: 73.9143 },
  ],
  Chennai: [
    { label: "Chennai City Center", lat: 13.06893, lng: 80.27467 },
    { label: "T. Nagar", lat: 13.0418, lng: 80.2341 },
    { label: "Adyar", lat: 13.0012, lng: 80.2565 },
    { label: "Anna Nagar", lat: 13.085, lng: 80.2101 },
  ],
};

const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "egg",
  "soy",
  "shellfish",
  "fish",
  "sesame",
  "mustard",
] as const;

interface McpTokenRow {
  id: string;
  name: string;
  token_prefix: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
}

export default function ProfilePage() {
  const { data: session, isPending } = authClient.useSession();
  const [diet, setDiet] = useState<(typeof DIETS)[number]["value"]>("veg");
  const [city, setCity] = useState("Bengaluru");
  const [address, setAddress] = useState("Bengaluru City Center");
  const [lat, setLat] = useState(12.96801);
  const [lng, setLng] = useState(77.5871);
  const [allergens, setAllergens] = useState<string[]>([]);
  const [customAllergen, setCustomAllergen] = useState("");
  const [budgetInr, setBudgetInr] = useState("");
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tokens, setTokens] = useState<McpTokenRow[]>([]);
  const [tokenName, setTokenName] = useState("My MCP Client");
  const [creatingToken, setCreatingToken] = useState(false);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [originUrl, setOriginUrl] = useState("https://accio-chi.vercel.app");

  const loadData = useCallback(async () => {
    setLoadingProfile(true);
    try {
      const [pRes, tRes] = await Promise.all([
        fetch("/api/v1/profile"),
        fetch("/api/v1/tokens"),
      ]);
      if (pRes.ok) {
        const pJson = (await pRes.json()) as {
          profile: {
            diet: (typeof DIETS)[number]["value"];
            city: string;
            address: string;
            lat: number;
            lng: number;
            allergens: string[];
            budget_inr: number | null;
          };
        };
        setDiet(pJson.profile.diet);
        setCity(pJson.profile.city);
        setAddress(pJson.profile.address);
        setLat(pJson.profile.lat);
        setLng(pJson.profile.lng);
        setAllergens(pJson.profile.allergens);
        setBudgetInr(pJson.profile.budget_inr ? String(pJson.profile.budget_inr) : "");
      }
      if (tRes.ok) {
        const tJson = (await tRes.json()) as { tokens: McpTokenRow[] };
        setTokens(tJson.tokens);
      }
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      if (typeof window !== "undefined" && active) {
        setOriginUrl(window.location.origin);
      }
      if (session?.user) {
        await loadData();
      } else if (!isPending && active) {
        setLoadingProfile(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [session, isPending, loadData]);

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    const first = LOCALITIES[nextCity]?.[0];
    if (first) {
      setAddress(first.label);
      setLat(first.lat);
      setLng(first.lng);
    }
  }

  function handleLocalitySelect(label: string) {
    const found = LOCALITIES[city]?.find((l) => l.label === label);
    if (found) {
      setAddress(found.label);
      setLat(found.lat);
      setLng(found.lng);
    }
  }

  function useGeolocation() {
    if (!navigator.geolocation) {
      setError("Browser geolocation is not supported.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(5)));
        setLng(Number(pos.coords.longitude.toFixed(5)));
        setAddress(`${city} (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`);
        setError(null);
      },
      () => {
        setError("Location permission denied. Pick a locality from the list instead.");
      }
    );
  }

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  function addCustomAllergen() {
    const trimmed = customAllergen.trim().toLowerCase();
    if (!trimmed) {
      return;
    }
    if (!allergens.includes(trimmed)) {
      setAllergens((prev) => [...prev, trimmed]);
    }
    setCustomAllergen("");
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    setError(null);
    try {
      const parsedBudget = budgetInr.trim() ? Number(budgetInr) : null;
      const res = await fetch("/api/v1/profile", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet,
          city,
          address,
          lat,
          lng,
          allergens,
          budget_inr: parsedBudget && Number.isFinite(parsedBudget) ? parsedBudget : null,
        }),
      });
      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        throw new Error(errJson.error?.message || "Could not save profile.");
      }
      setSaveMessage("Profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save profile");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    setCreatingToken(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: tokenName || "Assistant token", ttl_days: 30 }),
      });
      if (!res.ok) {
        throw new Error("Could not create MCP token.");
      }
      const data = (await res.json()) as {
        token: { token: string };
      };
      setFreshToken(data.token.token);
      setCopiedToken(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create token");
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleRevokeToken(id: string) {
    await fetch(`/api/v1/tokens/${id}`, { method: "DELETE" });
    await loadData();
  }

  async function copyToken() {
    if (!freshToken) return;
    await navigator.clipboard.writeText(freshToken);
    setCopiedToken(true);
  }

  if (isPending || loadingProfile) {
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
            <h1 className="text-xl font-semibold">Sign in required</h1>
            <p className="text-sm text-stone-600">
              Sign in or start a guest profile to manage dietary preferences, location, and MCP bearer tokens.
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

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: `${originUrl}/mcp`,
          headers: {
            Authorization: `Bearer ${freshToken ?? "<YOUR_TWG_TOKEN>"}`,
          },
        },
      },
    },
    null,
    2
  );

  return (
    <div className="min-h-screen flex flex-col">
      <NavHeader />
      <main className="flex-1 mx-auto w-full max-w-5xl px-4 py-8 grid grid-cols-1 lg:grid-cols-12 gap-8">
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-5"
        >
          <div>
            <h1 className="text-xl font-semibold text-stone-900">Profile & Safety Preferences</h1>
            <p className="text-sm text-stone-600 mt-1">
              Signed in as {session.user.email}. These constraints are enforced across Genie and MCP tools.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block text-sm">
              <span className="font-medium text-stone-700">Diet</span>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as (typeof DIETS)[number]["value"])}
                className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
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
                onChange={(e) => handleCityChange(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
              >
                {Object.keys(LOCALITIES).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-stone-700">Locality & Coordinates</span>
              <button
                type="button"
                onClick={useGeolocation}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#c44a16] hover:underline cursor-pointer"
              >
                <MapPin className="h-3.5 w-3.5" />
                <span>Use browser location</span>
              </button>
            </div>
            <select
              value={LOCALITIES[city]?.some((l) => l.label === address) ? address : ""}
              onChange={(e) => handleLocalitySelect(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Custom address / GPS coordinates</option>
              {(LOCALITIES[city] ?? []).map((loc) => (
                <option key={loc.label} value={loc.label}>
                  {loc.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Street address or locality"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
            <p className="text-xs text-stone-500 font-mono">
              lat: {lat}, lng: {lng}
            </p>
          </div>

          <div>
            <span className="block text-sm font-medium text-stone-700">Allergens</span>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALLERGENS.map((item) => {
                const active = allergens.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleAllergen(item)}
                    className={`rounded-full px-3 py-1 text-xs font-medium border transition cursor-pointer ${
                      active
                        ? "border-[#e25d24] bg-orange-50 text-[#c44a16]"
                        : "border-stone-200 bg-stone-50 text-stone-600"
                    }`}
                  >
                    {item.replace("_", " ")}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {allergens
                .filter((a) => !ALLERGENS.includes(a as (typeof ALLERGENS)[number]))
                .map((custom) => (
                  <button
                    key={custom}
                    type="button"
                    onClick={() => toggleAllergen(custom)}
                    className="rounded-full px-3 py-1 text-xs font-medium border border-[#e25d24] bg-orange-50 text-[#c44a16] cursor-pointer"
                  >
                    {custom} ×
                  </button>
                ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={customAllergen}
                onChange={(e) => setCustomAllergen(e.target.value)}
                placeholder="Add custom allergen (e.g. mushroom)"
                className="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={addCustomAllergen}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium hover:bg-stone-50 cursor-pointer"
              >
                Add
              </button>
            </div>
          </div>

          <label className="block text-sm">
            <span className="font-medium text-stone-700">Default budget (INR)</span>
            <input
              type="number"
              min={50}
              max={50000}
              value={budgetInr}
              onChange={(e) => setBudgetInr(e.target.value)}
              placeholder="No default cap"
              className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>

          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}
          {saveMessage && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-sm text-emerald-700">
              {saveMessage}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#e25d24] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#c44a16] disabled:opacity-60 cursor-pointer"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{saving ? "Saving..." : "Save profile"}</span>
          </button>
        </form>

        <section className="lg:col-span-5 space-y-5">
          <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[#e25d24]" />
              <h2 className="text-lg font-semibold">Connect your assistant</h2>
            </div>
            <p className="text-sm text-stone-600">
              Generate an opaque <code className="font-mono text-xs">twg_</code> bearer token
              for Cursor, Claude Desktop, or MCP Inspector. Only SHA-256 hashes are stored.
            </p>

            <form onSubmit={handleCreateToken} className="flex gap-2">
              <input
                type="text"
                value={tokenName}
                onChange={(e) => setTokenName(e.target.value)}
                placeholder="Token label"
                className="flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                disabled={creatingToken}
                className="inline-flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-2 text-sm font-semibold text-white hover:bg-stone-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Create</span>
              </button>
            </form>

            {freshToken && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                <p className="text-xs font-medium text-amber-900">
                  Copy this token now — it will not be shown again:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate font-mono text-xs bg-white px-2 py-1 rounded border border-amber-200">
                    {freshToken}
                  </code>
                  <button
                    type="button"
                    onClick={copyToken}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-xs font-medium text-white cursor-pointer"
                  >
                    {copiedToken ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    <span>{copiedToken ? "Copied" : "Copy"}</span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {tokens.length === 0 ? (
                <p className="text-xs text-stone-500">No MCP tokens issued yet.</p>
              ) : (
                tokens.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-xs"
                  >
                    <div>
                      <div className="font-medium text-stone-900">{t.name}</div>
                      <div className="font-mono text-stone-500">
                        {t.token_prefix} • {t.revoked_at ? "Revoked" : `Exp ${t.expires_at.slice(0, 10)}`}
                      </div>
                    </div>
                    {!t.revoked_at && (
                      <button
                        type="button"
                        onClick={() => handleRevokeToken(t.id)}
                        className="text-red-600 hover:text-red-800 p-1 cursor-pointer"
                        title="Revoke token"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>

            <div>
              <p className="text-xs font-medium text-stone-700 mb-1.5">Cursor / MCP Client Config</p>
              <pre className="rounded-xl bg-stone-900 p-3 text-[11px] text-stone-100 overflow-x-auto">
                {cursorConfig}
              </pre>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
