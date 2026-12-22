import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/server/db";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return NextResponse.json({ ok: true, db: "connected" });
  } catch {
    return NextResponse.json(
      { ok: false, db: "disconnected" },
      { status: 503 }
    );
  }
}
