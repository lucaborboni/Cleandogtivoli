// Clean Dog Club · sign-up with email and password, with no code to type.
// It creates the login already confirmed, so the new member gets in at once; the app then logs in with the password.
// It never changes an existing login: an email that is already registered gets EMAIL_TAKEN, and its owner can
// always take it back with "forgot password", which goes to the real inbox.
// It needs no login by design. join_allowed() limits how many logins can be created in an hour.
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
  const email = String(body?.email ?? "").trim().toLowerCase();
  const password = String(body?.password ?? "");
  if (email.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "BAD_EMAIL" });
  if (password.length < 8 || password.length > 72) return json({ ok: false, error: "BAD_PASSWORD" });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const allowed = await db.rpc("join_allowed");
  if (allowed.error) return json({ ok: false, error: "SERVER" }, 500);
  if (!allowed.data) return json({ ok: false, error: "JOIN_BUSY" });

  const made = await db.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { has_password: true },
  });
  if (made.error) {
    if (made.error.code === "email_exists") return json({ ok: false, error: "EMAIL_TAKEN" });
    if (made.error.code === "weak_password") return json({ ok: false, error: "BAD_PASSWORD" });
    return json({ ok: false, error: "SERVER" }, 500);
  }
  return json({ ok: true });
});
