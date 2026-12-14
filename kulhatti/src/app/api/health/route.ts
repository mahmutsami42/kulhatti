import { db } from "@/db";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    const gs = (globalThis as { __kulHatti?: { stats(): { rooms: number; matches: number } } }).__kulHatti;
    return Response.json({ ok: true, game: gs ? { ready: true, ...gs.stats() } : { ready: false } });
  } catch {
    return Response.json({ ok: false }, { status: 500 });
  }
}
