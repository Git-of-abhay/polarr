// polarr-profile: stores each person's saved preferences and swipes. Nothing else.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function hmac(secret, data) { const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data))); }
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function verify(env, tok) {
  const [p, sig] = String(tok || "").split(".");
  if (!p || !sig || !same(sig, await hmac(env.TOKEN_SECRET, p))) return null;
  try { const o = JSON.parse(new TextDecoder().decode(unb64u(p))); return o.exp > Date.now() ? o : null; } catch { return null; }
}
const cors = (req, env) => { const o = req.headers.get("Origin") || ""; return { "Access-Control-Allow-Origin": (env.ALLOWED_ORIGINS || "").split(",").includes(o) ? o : "null", "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "GET,PUT,OPTIONS", "Vary": "Origin" }; };
const json = (req, env, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req, env), "content-type": "application/json", "cache-control": "no-store" } });

// Strict shape check: never store anything we did not ask for.
function clean(d) {
  if (!d || typeof d !== "object") return null;
  const me = ["m", "f", ""].includes(d.me) ? d.me : "";
  const want = ["m", "f", "any"].includes(d.want) ? d.want : "any";
  const mode = ["mild", "strong", "exact"].includes(d.mode) ? d.mode : "exact";
  const ok10 = (a) => Array.isArray(a) && a.length === 10 && a.every((x) => x === -1 || x === 0 || x === 1);
  const PACKS = ["core", "food", "life", "fun"], LANGS = ["en", "hi", "bn", "ta", "te", "mr", "ur", "es", "fr", "de", "pt", "ar", "ru", "ja", "zh", "id", "tr"];
  const sets = {}; for (const k of PACKS) if (d.sets && ok10(d.sets[k])) sets[k] = d.sets[k];
  if (!sets.core && ok10(d.swipes)) sets.core = d.swipes; // profiles saved before packs existed
  const pack = PACKS.includes(d.pack) ? d.pack : "core";
  const lang = (Array.isArray(d.lang) ? d.lang : []).filter((x) => LANGS.includes(x)).slice(0, 3);
  return { v: 2, me, want, mode, sets, pack, lang, near: d.near === true, swipes: sets[pack] || null, auto: !!d.auto };
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    const path = new URL(req.url).pathname;
    if (path === "/health") return json(req, env, { ok: true, service: "profile" });
    if (path !== "/profile") return json(req, env, { error: "Not found." }, 404);
    const t = await verify(env, (req.headers.get("authorization") || "").replace(/^Bearer /, ""));
    if (!t) return json(req, env, { error: "Not signed in." }, 401);
    try {
      if (req.method === "GET") {
        const r = await env.DB.prepare("SELECT data FROM profiles WHERE uid=?").bind(t.uid).first();
        return json(req, env, { profile: r ? JSON.parse(r.data) : null });
      }
      if (req.method === "PUT") {
        const body = await req.json().catch(() => null), d = clean(body);
        if (!d) return json(req, env, { error: "Bad profile." }, 400);
        await env.DB.prepare("INSERT OR REPLACE INTO profiles(uid,data,updated_at) VALUES(?,?,?)").bind(t.uid, JSON.stringify(d), Date.now()).run();
        return json(req, env, { ok: true });
      }
      return json(req, env, { error: "Method not allowed." }, 405);
    } catch { return json(req, env, { error: "Server error." }, 500); }
  },
};
