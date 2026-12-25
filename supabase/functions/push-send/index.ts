// Clean Dog Club · phone notifications (web push).
// The database calls this function each time it creates a message for a member who said yes to notifications
// on at least one phone. The function asks the database for that message (it is handed out only once), writes it
// in the member's language with the same texts the app uses, and sends it to the member's phones.
// It needs no login: a caller can only name a message by its id, and each message can be taken a single time.
// The same goes for staff phones: the database names a "new member" event, and the text for it comes from the database.
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Strings = Record<string, any>;
const cache: Record<string, { at: number; t: Strings }> = {};
async function strings(site: string, lang: string): Promise<Strings> {
  const key = lang === "en" ? "en" : "it";
  const hit = cache[key];
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.t;
  const r = await fetch(`${site}/i18n/${key}.json`);
  if (!r.ok) throw new Error("NO_TEXTS");
  const t = await r.json();
  cache[key] = { at: Date.now(), t };
  return t;
}

const fill = (s: string, v: Record<string, unknown>) =>
  String(s).replace(/\{(\w+)\}/g, (_m, k) => (v[k] != null ? String(v[k]) : ""));

function day(iso: string, lang: string, year: boolean): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(iso + "T12:00:00Z") : new Date(iso);
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "it-IT", {
    day: "numeric", month: "long", year: year ? "numeric" : undefined, timeZone: "Europe/Rome",
  });
}
const num = (n: unknown, lang: string) =>
  Number(n).toLocaleString(lang === "en" ? "en-GB" : "it-IT", { maximumFractionDigits: 2 });

// Same wording as the list under the bell in the app (web/js/app.js, noteText).
function write(type: string, data: Record<string, any>, t: Strings, lang: string): [string, string] | null {
  if (type === "push_test") return [t.push.testTitle, t.push.testBody];
  const tp = t.notes?.types?.[type];
  if (!tp) return null;
  const v: Record<string, unknown> = { ...data };
  if (data.level) v.levelName = t.levels?.[data.level] ?? data.level;
  v.ends = data.ends_on ? day(data.ends_on, lang, true) : "";
  v.date = data.at ? day(data.at, lang, false) : "";
  if (type === "challenge") {
    const h = t.home, parts: string[] = [], w = Number(data.washes), p = Number(data.purchases);
    if (w > 0) parts.push(w === 1 ? h.chWash1 : fill(h.chWashN, { n: w }));
    if (p > 0) parts.push(p === 1 ? h.chBuy1 : fill(h.chBuyN, { n: p }));
    v.rule = parts.join(" + ");
  }
  if (type === "food_low" && !data.product) v.product = t.food.other;
  if (data.reward_pct != null) v.reward_pct = num(data.reward_pct, lang);
  if (data.points != null) v.points = num(data.points, lang);
  if (data.amount != null) v.amount = num(data.amount, lang);
  if (data.pct != null) v.pct = num(data.pct, lang);
  return [fill(tp[0], v), fill(tp[1], v)];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "BAD_METHOD" }, 405);
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_e) { return json({ error: "BAD_BODY" }, 400); }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let cfg = (await db.rpc("push_config_get")).data;
  if (!cfg) return json({ error: "NO_CONFIG" }, 500);
  if (!cfg.public_key) {
    // First run: create the key pair that signs the notifications and keep it in the database.
    const k = webpush.generateVAPIDKeys();
    cfg = (await db.rpc("push_config_set", { p_public: k.publicKey, p_private: k.privateKey })).data;
  }
  if (body.init) return json({ ready: !!cfg.public_key });

  let job: any = null;
  if (typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id)) job = (await db.rpc("push_take", { p_id: body.id })).data;
  else if (typeof body.test === "string" && body.test.length < 1100) job = (await db.rpc("push_take_test", { p_endpoint: body.test })).data;
  else if (typeof body.staff === "string" && /^[0-9a-f-]{36}$/i.test(body.staff)) job = (await db.rpc("push_take_staff", { p_id: body.staff })).data;
  else if (typeof body.staff_test === "string" && body.staff_test.length < 1100) job = (await db.rpc("push_take_staff_test", { p_endpoint: body.staff_test })).data;
  if (!job || !job.subs?.length) return json({ sent: 0 });

  const lang = job.language === "en" ? "en" : "it";
  let text: [string, string] | null = null;
  if (typeof job.title === "string") text = [job.title, String(job.body ?? "")];   // staff: already written
  else try { text = write(job.type, job.data ?? {}, await strings(cfg.site_url, lang), lang); } catch (_e) { text = null; }
  if (!text) return json({ sent: 0 });
  const payload = JSON.stringify({ title: text[0], body: text[1], tag: job.id ?? "test", url: typeof job.url === "string" ? job.url : "/?apri=notes" });

  let sent = 0, gone = 0, failed = 0;
  for (const s of job.subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        vapidDetails: { subject: cfg.contact, publicKey: cfg.public_key, privateKey: cfg.private_key },
        TTL: 24 * 60 * 60,
        // Staff alerts (a new member, a message from the site) must ring at once, also on a phone that is asleep.
        urgency: typeof job.title === "string" ? "high" : "normal",
      });
      sent++;
      await db.rpc("push_result", { p_endpoint: s.endpoint, p_ok: true });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { gone++; await db.rpc("push_result", { p_endpoint: s.endpoint, p_ok: false }); }
      else { failed++; console.error("push failed", code ?? String(e)); }
    }
  }
  return json({ sent, gone, failed });
});
