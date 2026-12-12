// Clean Dog Club · product photo upload.
// The staff app sends one photo at a time (already resized in the browser). This function checks the staff shift,
// stores the file in the public "products" bucket and records which file name it belongs to.
// Customers never call it: they only read the photos by their public address.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-staff-token, x-file-name",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_BYTES = 2 * 1024 * 1024;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "BAD_METHOD" }, 405);

  const token = req.headers.get("x-staff-token") ?? "";
  let fileName = "";
  try { fileName = decodeURIComponent(req.headers.get("x-file-name") ?? "").trim(); } catch (_e) { fileName = ""; }
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!token) return json({ error: "SESSION_EXPIRED" }, 401);
  if (!fileName || fileName.length > 200) return json({ error: "BAD_FILE" }, 400);
  if (!EXT[type]) return json({ error: "BAD_TYPE" }, 400);

  const url = Deno.env.get("SUPABASE_URL")!;
  const asStaff = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!);
  const ping = await asStaff.rpc("staff_ping", { p_token: token });
  if (ping.error) return json({ error: "SESSION_EXPIRED" }, 401);

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length === 0) return json({ error: "BAD_FILE" }, 400);
  if (bytes.length > MAX_BYTES) return json({ error: "TOO_BIG" }, 400);

  // Storage path: plain letters and numbers, plus a short fingerprint of the real name so two names never collide.
  const key = fileName.replace(/\.[A-Za-z0-9]{2,5}$/, "").trim().toLowerCase();
  if (!key) return json({ error: "BAD_FILE" }, 400);
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(key));
  const mark = Array.from(new Uint8Array(digest)).slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
  const plain = key.normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "foto";
  const path = `${plain}-${mark}.${EXT[type]}`;

  const storage = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!).storage.from("products");
  const up = await storage.upload(path, bytes, { contentType: type, upsert: true, cacheControl: "31536000" });
  if (up.error) return json({ error: "UPLOAD_FAILED" }, 500);

  const saved = await asStaff.rpc("staff_photo_saved", { p_token: token, p_file: fileName, p_path: path });
  if (saved.error) return json({ error: saved.error.message }, 400);
  return json(saved.data);
});
