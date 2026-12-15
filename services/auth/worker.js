// polarr-auth: accounts only. No chat, no matching. Shares nothing with other
// services except the signed token format (HMAC-SHA256 with TOKEN_SECRET).
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const rid = (n = 12) => b64u(crypto.getRandomValues(new Uint8Array(n))).slice(0, n);
const DAY = 86400000;

async function hmac(secret, data) {
  const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
async function sha(s) { return b64u(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function pbkdf2(pw, salt) {
  const k = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  return b64u(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(salt), iterations: 100000 }, k, 256));
}
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function sign(env, uid, kind) {
  const p = b64u(enc.encode(JSON.stringify({ uid, kind, exp: Date.now() + 30 * DAY })));
  return p + "." + (await hmac(env.TOKEN_SECRET, p));
}
export async function verify(env, tok) {
  const [p, sig] = String(tok || "").split(".");
  if (!p || !sig || !same(sig, await hmac(env.TOKEN_SECRET, p))) return null;
  try { const o = JSON.parse(new TextDecoder().decode(unb64u(p))); return o.exp > Date.now() ? o : null; } catch { return null; }
}

// Cloudflare Turnstile (free CAPTCHA). Only enforced once TURNSTILE_SECRET is set, so the app works before the widget exists.
// If Cloudflare's check itself is unreachable we let the person through; the per-network rate limits still apply.
async function human(env, req, token) {
  if (!env.TURNSTILE_SECRET) return true;
  if (!token || typeof token !== "string" || token.length > 2048) return false;
  try {
    const f = new FormData(); f.set("secret", env.TURNSTILE_SECRET); f.set("response", token); f.set("remoteip", req.headers.get("cf-connecting-ip") || "");
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: f, signal: AbortSignal.timeout(3000) });
    return (await r.json()).success === true;
  } catch { return true; }
}
async function limit(env, key, max, windowMs) {
  const now = Date.now();
  const r = await env.DB.prepare("SELECT n, reset_at FROM rate WHERE k=?").bind(key).first();
  if (!r || r.reset_at < now) { await env.DB.prepare("INSERT OR REPLACE INTO rate(k,n,reset_at) VALUES(?,?,?)").bind(key, 1, now + windowMs).run(); return true; }
  if (r.n >= max) return false;
  await env.DB.prepare("UPDATE rate SET n=n+1 WHERE k=?").bind(key).run();
  return true;
}

const cors = (req, env) => {
  const o = req.headers.get("Origin") || "";
  const ok = (env.ALLOWED_ORIGINS || "").split(",").includes(o);
  return { "Access-Control-Allow-Origin": ok ? o : "null", "Access-Control-Allow-Headers": "content-type,authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Vary": "Origin" };
};
const json = (req, env, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req, env), "content-type": "application/json", "cache-control": "no-store" } });

const USER = /^[a-z0-9_]{3,20}$/;
const RESERVED = new Set(["admin", "polarr", "support", "moderator", "staff", "root"]);

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    const url = new URL(req.url), path = url.pathname;
    const ip = await sha((req.headers.get("cf-connecting-ip") || "x") + env.IP_SALT);
    let b = {}; if (req.method === "POST") b = await req.json().catch(() => ({}));
    const bearer = (req.headers.get("authorization") || "").replace(/^Bearer /, "");

    try {
      if (path === "/internal/names" && req.method === "POST") { // service-to-service only: social asks "who are these ids?"
        const key = req.headers.get("x-internal-key") || "";
        if (!env.INTERNAL_KEY || !same(key, env.INTERNAL_KEY)) return json(req, env, { error: "Not found." }, 404);
        const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 100).map(String);
        const names = {};
        for (const id of ids) { const u = await env.DB.prepare("SELECT kind,username FROM users WHERE id=?").bind(id).first(); if (u) names[id] = { kind: u.kind, username: u.username || null }; }
        return json(req, env, { names });
      }
      if (path === "/internal/lookup" && req.method === "POST") { // service-to-service: exact username -> account id (never exposed to browsers)
        const key = req.headers.get("x-internal-key") || "";
        if (!env.INTERNAL_KEY || !same(key, env.INTERNAL_KEY)) return json(req, env, { error: "Not found." }, 404);
        const u = await env.DB.prepare("SELECT id FROM users WHERE username_lc=?").bind(String(b.username || "").trim().toLowerCase()).first();
        return json(req, env, { id: u ? u.id : null });
      }
      if (path === "/health") return json(req, env, { ok: true, service: "auth" });

      if (path === "/guest" && req.method === "POST") {
        if (!(await human(env, req, b.cf))) return json(req, env, { error: "Please complete the human check and try again.", needCheck: true }, 403);
        if (!(await limit(env, "guest:" + ip, 20, DAY))) return json(req, env, { error: "Too many new guests from this network today." }, 429);
        const id = "g_" + rid(10);
        await env.DB.prepare("INSERT INTO users(id,kind,ip_hash,created_at) VALUES(?,?,?,?)").bind(id, "guest", ip, Date.now()).run();
        return json(req, env, { token: await sign(env, id, "guest"), id, kind: "guest", label: "guest_" + id.slice(2, 6) });
      }

      if (path === "/signup" && req.method === "POST") {
        if (!(await limit(env, "signup:" + ip, 10, DAY))) return json(req, env, { error: "Too many sign-ups from this network today." }, 429);
        const name = String(b.username || "").trim(), lc = name.toLowerCase(), pw = String(b.password || "");
        if (!USER.test(lc) || RESERVED.has(lc)) return json(req, env, { error: "Username: 3 to 20 letters, numbers or underscore." }, 400);
        if (pw.length < 8 || pw.length > 100) return json(req, env, { error: "Password must be 8 to 100 characters." }, 400);
        if (await env.DB.prepare("SELECT 1 FROM users WHERE username_lc=?").bind(lc).first()) return json(req, env, { error: "That username is taken." }, 409);
        const salt = b64u(crypto.getRandomValues(new Uint8Array(16))), hash = await pbkdf2(pw, salt);
        const code = (rid(16).toUpperCase().replace(/[-_]/g, "X")).match(/.{4}/g).join("-"), rh = await sha("rc:" + code);
        const tok = await verify(env, bearer);
        if (!tok && !(await human(env, req, b.cf))) return json(req, env, { error: "Please complete the human check and try again.", needCheck: true }, 403); // a signed-in guest already passed it
        const g = tok && tok.kind === "guest" && (await env.DB.prepare("SELECT id FROM users WHERE id=? AND kind='guest'").bind(tok.uid).first());
        const id = g ? g.id : "u_" + rid(10);   // guest upgrade KEEPS the same id so links and roses survive
        if (g) await env.DB.prepare("UPDATE users SET kind='user',username=?,username_lc=?,pass_hash=?,pass_salt=?,recovery_hash=? WHERE id=?").bind(name, lc, hash, salt, rh, id).run();
        else await env.DB.prepare("INSERT INTO users(id,kind,username,username_lc,pass_hash,pass_salt,recovery_hash,ip_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(id, "user", name, lc, hash, salt, rh, ip, Date.now()).run();
        return json(req, env, { token: await sign(env, id, "user"), id, kind: "user", username: name, recoveryCode: code, upgraded: !!g });
      }

      if (path === "/login" && req.method === "POST") {
        const lc = String(b.username || "").trim().toLowerCase();
        if (!(await limit(env, "login:" + ip, 30, 3600000)) || !(await limit(env, "loginu:" + lc, 10, 3600000))) return json(req, env, { error: "Too many attempts. Try again later." }, 429);
        const u = await env.DB.prepare("SELECT * FROM users WHERE username_lc=?").bind(lc).first();
        const ok = u && same(await pbkdf2(String(b.password || ""), u.pass_salt), u.pass_hash);
        if (!ok) return json(req, env, { error: "Wrong username or password." }, 401);
        return json(req, env, { token: await sign(env, u.id, "user"), id: u.id, kind: "user", username: u.username });
      }

      if (path === "/recover" && req.method === "POST") {
        const lc = String(b.username || "").trim().toLowerCase(), pw = String(b.newPassword || "");
        if (!(await limit(env, "rec:" + ip, 5, 3600000))) return json(req, env, { error: "Too many attempts. Try again later." }, 429);
        if (pw.length < 8 || pw.length > 100) return json(req, env, { error: "Password must be 8 to 100 characters." }, 400);
        const u = await env.DB.prepare("SELECT * FROM users WHERE username_lc=?").bind(lc).first();
        if (!u || !same(await sha("rc:" + String(b.code || "").trim().toUpperCase()), u.recovery_hash)) return json(req, env, { error: "Wrong username or recovery code." }, 401);
        const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
        const code = (rid(16).toUpperCase().replace(/[-_]/g, "X")).match(/.{4}/g).join("-");
        await env.DB.prepare("UPDATE users SET pass_hash=?,pass_salt=?,recovery_hash=? WHERE id=?").bind(await pbkdf2(pw, salt), salt, await sha("rc:" + code), u.id).run();
        return json(req, env, { token: await sign(env, u.id, "user"), id: u.id, kind: "user", username: u.username, recoveryCode: code });
      }

      if (path === "/me" && req.method === "GET") {
        const t = await verify(env, bearer);
        if (!t) return json(req, env, { error: "Not signed in." }, 401);
        const u = await env.DB.prepare("SELECT id,kind,username FROM users WHERE id=?").bind(t.uid).first();
        return u ? json(req, env, u) : json(req, env, { error: "Unknown user." }, 401);
      }
      return json(req, env, { error: "Not found." }, 404);
    } catch (e) {
      return json(req, env, { error: "Server error." }, 500);
    }
  },
};
