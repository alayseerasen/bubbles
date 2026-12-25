import { neon } from "@neondatabase/serverless";

const jsonHeaders = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};

export async function onRequestGet({ env }) {
  if (!env.DATABASE_URL) {
    return new Response(
      JSON.stringify({ ok: false, code: "DATABASE_URL_NOT_CONFIGURED" }),
      { status: 503, headers: jsonHeaders }
    );
  }

  try {
    const sql = neon(env.DATABASE_URL);
    await sql`SELECT 1`;

    return new Response(
      JSON.stringify({ ok: true, service: "neon" }),
      { status: 200, headers: jsonHeaders }
    );
  } catch (error) {
    console.error("Neon connection check failed:", error);
    return new Response(
      JSON.stringify({ ok: false, code: "DATABASE_CONNECTION_FAILED" }),
      { status: 502, headers: jsonHeaders }
    );
  }
}
