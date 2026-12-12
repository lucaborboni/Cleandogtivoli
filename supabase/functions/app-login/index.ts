// Clean Dog Club · login with a one-time code, for the app saved on the phone's Home Screen.
// On iPhone the Home Screen app keeps its own login, and the link in the email opens the browser instead of the app.
// So a member who is already logged in (in the browser) asks the app for a 6-digit code and types it here with
// their email. The database checks the pair (5 tries, 10 minutes, single use); only then this function asks
// Supabase for a login token for that member, which the app exchanges for a normal session.
// It needs no login by design: its only input is the email + code pair, and the code is checked in the database.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "BAD_METHOD" }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return json({ ok: false, error: "BAD_BODY" }, 400); }
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  const code = String(body.code ?? "").replace(/\D/g, "").slice(0, 6);
  if (!email || code.length !== 6) return json({ ok: false, error: "BAD_PASS" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const taken = await db.rpc("pass_take", { p_email: email, p_code: code });
  if (taken.error) return json({ ok: false, error: "SERVER" }, 500);
  if (!taken.data) return json({ ok: false, error: "BAD_PASS" });

  const link = await db.auth.admin.generateLink({ type: "magiclink", email: String(taken.data) });
  const hash = link.data?.properties?.hashed_token;
  if (link.error || !hash) return json({ ok: false, error: "SERVER" }, 500);
  return json({ ok: true, token_hash: hash });
});
