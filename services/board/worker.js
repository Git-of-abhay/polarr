// polarr-board: the Lost & Found board. Public posts that disappear after 24 hours. Nothing else lives here.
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
const cors = (req, env) => { const o = req.headers.get("Origin") || ""; return { "Access-Control-Allow-Origin": (env.ALLOWED_ORIGINS || "").split(",").includes(o) ? o : "null", "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Vary": "Origin" }; };
const json = (req, env, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req, env), "content-type": "application/json", "cache-control": "no-store" } });
const DAY = 86400000, PHONE = /(?:\+?\d[\s().-]*){7,}/, LINK = /https?:|www\.|\.(com|net|org|io|me|app)\b/i, PLATFORMS = ["Insta", "X", "Snapchat", "Telegram", "Discord"];
const ipHash = async (env, req) => (await hmac(env.TOKEN_SECRET, "ip:" + (req.headers.get("cf-connecting-ip") || "x"))).slice(0, 12);
const pidOf = async (env, uid) => (await hmac(env.TOKEN_SECRET, "pid:" + uid)).slice(0, 10);
async function limit(env, key, max, windowMs) {
  const now = Date.now(), r = await env.DB.prepare("SELECT n,reset_at FROM rate WHERE k=?").bind(key).first();
  if (!r || r.reset_at < now) { await env.DB.prepare("INSERT OR REPLACE INTO rate(k,n,reset_at) VALUES(?,?,?)").bind(key, 1, now + windowMs).run(); return true; }
  if (r.n >= max) return false; await env.DB.prepare("UPDATE rate SET n=n+1 WHERE k=?").bind(key).run(); return true;
}
async function suspended(env, uid, ip) {
  if (!env.MOD || !env.INTERNAL_KEY) return false;
  try { const r = await env.MOD.fetch("https://mod/check?pid=" + (await pidOf(env, uid)) + "&ip=" + ip, { headers: { "x-internal-key": env.INTERNAL_KEY }, signal: AbortSignal.timeout(1500) }); return r.ok && (await r.json()).banned === true; } catch { return false; }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    const path = new URL(req.url).pathname;
    if (path === "/health") return json(req, env, { ok: true, service: "board" });
    const t = await verify(env, (req.headers.get("authorization") || "").replace(/^Bearer /, ""));
    if (!t) return json(req, env, { error: "Not signed in." }, 401);
    try {
      if (path === "/posts" && req.method === "GET") {
        const now = Date.now(); await env.DB.prepare("DELETE FROM posts WHERE created_at<?").bind(now - DAY).run();
        const rows = (await env.DB.prepare("SELECT * FROM posts ORDER BY created_at DESC LIMIT 100").all()).results || [];
        return json(req, env, { posts: rows.map((r) => ({ id: r.id, lost: r.lost, from: r.from_alias, topic: r.topic, when: r.when_txt, msg: r.msg, platform: r.platform, handle: r.handle, at: r.created_at, mine: r.uid === t.uid })) });
      }
      if (path === "/posts" && req.method === "POST") {
        const ip = await ipHash(env, req);
        if (!(await limit(env, "post:" + t.uid, 3, DAY)) || !(await limit(env, "postip:" + ip, 10, DAY))) return json(req, env, { error: "You've posted a lot today. Try again tomorrow." }, 429);
        if (await suspended(env, t.uid, ip)) return json(req, env, { error: "Your account is suspended for now." }, 403);
        const b = await req.json().catch(() => ({})), c = (x, n) => String(x || "").trim().slice(0, n);
        const p = { lost: c(b.lost, 30), from: c(b.from, 30), topic: c(b.topic, 80), when: c(b.when, 40), msg: c(b.msg, 200), platform: c(b.platform, 12), handle: c(b.handle, 30).replace(/^@/, "") };
        if (b.age !== true) return json(req, env, { error: "Confirm you are 18+ and that this account is yours." }, 400);
        if (!p.lost || !p.from) return json(req, env, { error: "Fill in who you lost and the name you had." }, 400);
        if (!PLATFORMS.includes(p.platform) || !/^[A-Za-z0-9._]{2,30}$/.test(p.handle)) return json(req, env, { error: "Pick a platform and enter just your handle (letters, numbers, dot, underscore)." }, 400);
        if ([p.lost, p.from, p.topic, p.when, p.msg].some((x) => PHONE.test(x) || LINK.test(x))) return json(req, env, { error: "No phone numbers or links, please." }, 400);
        await env.DB.prepare("INSERT INTO posts(id,uid,lost,from_alias,topic,when_txt,msg,platform,handle,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(crypto.randomUUID().slice(0, 12), t.uid, p.lost, p.from, p.topic, p.when, p.msg, p.platform, p.handle, Date.now()).run();
        return json(req, env, { ok: true });
      }
      const m = path.match(/^\/posts\/([\w-]{6,20})(\/report)?$/);
      if (m && m[2] && req.method === "POST") { // 3 different people reporting removes a post
        await env.DB.prepare("INSERT OR IGNORE INTO post_reports(post_id,uid) VALUES(?,?)").bind(m[1], t.uid).run();
        const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM post_reports WHERE post_id=?").bind(m[1]).first();
        if (n.n >= 3) { await env.DB.prepare("DELETE FROM posts WHERE id=?").bind(m[1]).run(); await env.DB.prepare("DELETE FROM post_reports WHERE post_id=?").bind(m[1]).run(); }
        return json(req, env, { ok: true });
      }
      if (m && !m[2] && req.method === "DELETE") { const r = await env.DB.prepare("DELETE FROM posts WHERE id=? AND uid=?").bind(m[1], t.uid).run(); return json(req, env, { ok: true, removed: r.meta.changes }); }
      return json(req, env, { error: "Not found." }, 404);
    } catch { return json(req, env, { error: "Server error." }, 500); }
  },
};
