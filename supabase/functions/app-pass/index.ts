// Clean Dog Club · one-time passes: they open a member's own card on a phone with nothing to type.
//   join    the tablet at the counter: creates login and card, answers with a pass shown as a QR code
//   status  the tablet asks whether that pass has been used
//   handoff a member already logged in asks for a pass (iPhone: from Safari to the Home Screen app)
//   redeem  the phone gives the pass and gets a login token
// A pass works once and for a few minutes. Only its fingerprint is kept, in the login's app_metadata,
// which the member cannot write. The tablet never receives a login.
// No login is needed by design, except for "handoff", which checks it here.
import { createClient } from "jsr:@supabase/supabase-js@2";

const MINUTES = 10;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const random = (n: number) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha = async (s: string) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));

const URL_ = Deno.env.get("SUPABASE_URL")!;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
// deno-lint-ignore no-explicit-any
type Any = any;

async function newPass() {
  const secret = random(24);
  return { secret, meta: { pass_hash: await sha(secret), pass_exp: Date.now() + MINUTES * 60000 } };
}

// The login a pass belongs to, or why it is no good.
async function findPass(db: Any, pass: unknown) {
  const m = /^([0-9a-f-]{36})\.([0-9a-f]{48})$/.exec(String(pass ?? ""));
  if (!m) return { error: "PASS_BAD" };
  const got = await db.auth.admin.getUserById(m[1]);
  if (got.error || !got.data.user) return { error: got.error && got.error.status !== 404 ? "SERVER" : "PASS_BAD" };
  const meta = got.data.user.app_metadata ?? {};
  if (!meta.pass_hash || meta.pass_hash !== await sha(m[2])) return { error: "PASS_USED" };
  if (Number(meta.pass_exp) < Date.now()) return { error: "PASS_EXPIRED" };
  return { user: got.data.user };
}

async function join(db: Any, b: Any) {
  const email = String(b.email ?? "").trim().toLowerCase();
  const name = String(b.name ?? "").trim(), dog = String(b.dog ?? "").trim();
  if (name.length < 2 || name.length > 80) return json({ ok: false, error: "NAME_REQUIRED" });
  if (dog.length < 1 || dog.length > 40) return json({ ok: false, error: "DOG_REQUIRED" });
  if (email.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: "BAD_EMAIL" });
  if (b.privacy !== true) return json({ ok: false, error: "PRIVACY_REQUIRED" });

  const allowed = await db.rpc("join_allowed");
  if (allowed.error) return json({ ok: false, error: "SERVER" }, 500);
  if (!allowed.data) return json({ ok: false, error: "JOIN_BUSY" });

  // A password nobody knows: the member chooses the real one on their own phone.
  const password = random(24);
  const pass = await newPass();
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: pass.meta });
  if (made.error) {
    if (made.error.code === "email_exists") return json({ ok: false, error: "EMAIL_TAKEN" });
    return json({ ok: false, error: "SERVER" }, 500);
  }
  const id = made.data.user.id;
  // The card is created by the same database function as in the app, acting as the new member.
  const me = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, opts);
  let error = "";
  try {
    const inn = await me.auth.signInWithPassword({ email, password });
    if (inn.error) throw inn.error;
    const card = await me.rpc("club_signup", {
      p_name: name, p_phone: String(b.phone ?? "").slice(0, 20), p_dog_name: dog, p_friend_code: String(b.code ?? "").slice(0, 12),
      p_language: b.language === "en" ? "en" : "it", p_privacy: true, p_marketing: b.marketing === true,
    });
    if (card.error) throw card.error;
  } catch (e) {
    error = (e as Any)?.message === "FRIEND_CODE_UNKNOWN" ? "FRIEND_CODE_UNKNOWN" : "SERVER";
  }
  if (error) {
    // Nothing is left behind, so the same email can try again.
    await db.auth.admin.deleteUser(id);
    return json({ ok: false, error }, error === "SERVER" ? 500 : 200);
  }
  await me.auth.signOut().catch(() => {});
  // The welcome points. The card stays valid if this fails; the tablet then shows no gift instead of a wrong one.
  let gift = await db.rpc("counter_welcome", { p_user: id });
  if (gift.error) gift = await db.rpc("counter_welcome", { p_user: id });
  if (gift.error) console.error("counter_welcome failed", id, gift.error.message);
  return json({ ok: true, pass: id + "." + pass.secret, minutes: MINUTES, points: gift.error ? 0 : gift.data });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "BAD_METHOD" }, 405);
  let b: Any;
  try { b = await req.json(); } catch (_e) { b = null; }
  if (!b || typeof b !== "object") return json({ ok: false, error: "BAD_BODY" }, 400);
  const db: Any = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, opts);

  if (b.action === "join") return await join(db, b);

  if (b.action === "status") {
    const p = await findPass(db, b.pass);
    if (p.error === "SERVER") return json({ ok: false, error: "SERVER" }, 500);
    return json({ ok: true, state: p.user ? "waiting" : p.error === "PASS_EXPIRED" ? "expired" : "used" });
  }

  if (b.action === "redeem") {
    const p = await findPass(db, b.pass);
    if (!p.user) return json({ ok: false, error: p.error }, p.error === "SERVER" ? 500 : 200);
    // Used up first, then exchanged: a second scan of the same code finds nothing.
    const off = await db.auth.admin.updateUserById(p.user.id, { app_metadata: { pass_hash: null, pass_exp: null } });
    if (off.error) return json({ ok: false, error: "SERVER" }, 500);
    const link = await db.auth.admin.generateLink({ type: "magiclink", email: p.user.email });
    if (link.error) return json({ ok: false, error: "SERVER" }, 500);
    return json({ ok: true, token_hash: link.data.properties.hashed_token });
  }

  if (b.action === "handoff") {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const who = await db.auth.getUser(jwt);
    if (who.error || !who.data.user) return json({ ok: false, error: "NOT_AUTHENTICATED" }, 401);
    const pass = await newPass();
    const set = await db.auth.admin.updateUserById(who.data.user.id, { app_metadata: pass.meta });
    if (set.error) return json({ ok: false, error: "SERVER" }, 500);
    return json({ ok: true, pass: who.data.user.id + "." + pass.secret, minutes: MINUTES });
  }
  return json({ ok: false, error: "BAD_ACTION" }, 400);
});
