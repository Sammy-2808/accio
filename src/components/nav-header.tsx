"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, MessageSquare, Sparkles, User } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export function NavHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, isPending } = authClient.useSession();

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-stone-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold text-stone-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#e25d24] text-white">
            <Sparkles className="h-4 w-4" />
          </span>
          <span className="tracking-tight">Twiggy Genie</span>
        </Link>

        <nav className="flex items-center gap-2 sm:gap-4 text-sm">
          <Link
            href="/genie"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              pathname === "/genie"
                ? "bg-orange-50 text-[#c44a16]"
                : "text-stone-600 hover:bg-stone-100"
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Genie</span>
          </Link>

          <Link
            href="/profile"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
              pathname === "/profile"
                ? "bg-orange-50 text-[#c44a16]"
                : "text-stone-600 hover:bg-stone-100"
            }`}
          >
            <User className="h-4 w-4" />
            <span>Profile & MCP</span>
          </Link>

          {!isPending && session?.user ? (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-3 py-1.5 text-stone-700 hover:bg-stone-100 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="rounded-lg bg-stone-900 px-3 py-1.5 font-medium text-white hover:bg-stone-800 transition"
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
