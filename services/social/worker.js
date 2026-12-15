// polarr-social: who is linked to whom (after BOTH gave a rose). Knows accounts and links. No chat, no matching.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function hmac(secret, data) { const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data))); }
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function open(env, tok, domain) {
  const [p, sig] = String(tok || "").split(".");
  if (!p || !sig || !same(sig, await hmac(env.TOKEN_SECRET, domain + p))) return null;
  try { const o = JSON.parse(new TextDecoder().decode(unb64u(p))); return o.exp > Date.now() ? o : null; } catch { return null; }
}
const cors = (req, env) => { const o = req.headers.get("Origin") || ""; return { "Access-Control-Allow-Origin": (env.ALLOWED_ORIGINS || "").split(",").includes(o) ? o : "null", "Access-Control-Allow-Headers": "content-type,authorization", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Vary": "Origin" }; };
const json = (req, env, body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req, env), "content-type": "application/json", "cache-control": "no-store" } });
const pidOf = async (env, uid) => (await hmac(env.TOKEN_SECRET, "pid:" + uid)).slice(0, 10); // same opaque id the match service gives out

async function limit(env, key, max, windowMs) {
  const now = Date.now(), r = await env.DB.prepare("SELECT n,reset_at FROM rate WHERE k=?").bind(key).first();
  if (!r || r.reset_at < now) { await env.DB.prepare("INSERT OR REPLACE INTO rate(k,n,reset_at) VALUES(?,?,?)").bind(key, 1, now + windowMs).run(); return true; }
  if (r.n >= max) return false; await env.DB.prepare("UPDATE rate SET n=n+1 WHERE k=?").bind(key).run(); return true;
}
const PHONE = /(?:\+?\d[\s().-]*){7,}/, LINK = /https?:|www\.|\.(com|net|org|io|me|app)\b/i;
const ipHash = async (env, req) => (await hmac(env.TOKEN_SECRET, "ip:" + (req.headers.get("cf-connecting-ip") || "x"))).slice(0, 12);
async function suspended(env, uid, ip) { // true if the mod service says so; fails open
  if (!env.MOD || !env.INTERNAL_KEY) return false;
  try { const r = await env.MOD.fetch("https://mod/check?pid=" + (await pidOf(env, uid)) + "&ip=" + ip, { headers: { "x-internal-key": env.INTERNAL_KEY }, signal: AbortSignal.timeout(1500) }); return r.ok && (await r.json()).banned === true; } catch { return false; }
}
async function lookup(env, username) {
  if (!env.AUTH || !env.INTERNAL_KEY) return null;
  try { const r = await env.AUTH.fetch("https://auth/internal/lookup", { method: "POST", headers: { "content-type": "application/json", "x-internal-key": env.INTERNAL_KEY }, body: JSON.stringify({ username }) }); return r.ok ? (await r.json()).id : null; } catch { return null; }
}
async function makeLink(env, a, b, room, an, bn) {
  const [u1, u2] = [a, b].sort(), flip = u1 !== a;
  await env.DB.prepare("INSERT OR IGNORE INTO links(id,u1,u2,a1,a2,room,created_at) VALUES(?,?,?,?,?,?,?)").bind(crypto.randomUUID().slice(0, 12), u1, u2, flip ? bn : an, flip ? an : bn, room, Date.now()).run();
}
async function names(env, ids) { // ask the auth service who these accounts are; fine if it is down
  if (!ids.length || !env.AUTH || !env.INTERNAL_KEY) return {};
  try { const r = await env.AUTH.fetch("https://auth/internal/names", { method: "POST", headers: { "content-type": "application/json", "x-internal-key": env.INTERNAL_KEY }, body: JSON.stringify({ ids }) }); return r.ok ? (await r.json()).names || {} : {}; } catch { return {}; }
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req, env) });
    const path = new URL(req.url).pathname;
    if (path === "/health") return json(req, env, { ok: true, service: "social" });
    const t = await open(env, (req.headers.get("authorization") || "").replace(/^Bearer /, ""), "");
    if (!t) return json(req, env, { error: "Not signed in." }, 401);
    try {
      if (path === "/claim" && req.method === "POST") {
        if (!(await limit(env, "claim:" + t.uid, 60, 86400000))) return json(req, env, { error: "Too many link attempts today." }, 429);
        const b = await req.json().catch(() => ({})), k = await open(env, b.ticket, "mutual:");
        if (!k) return json(req, env, { error: "That rose ticket is not valid any more." }, 400);
        const mine = await pidOf(env, t.uid); if (mine !== k.a && mine !== k.b) return json(req, env, { error: "That ticket is not yours." }, 403);
        await env.DB.prepare("INSERT OR IGNORE INTO claims(room,uid,pid,created_at) VALUES(?,?,?,?)").bind(k.r, t.uid, mine, Date.now()).run();
        const other = await env.DB.prepare("SELECT uid,pid FROM claims WHERE room=? AND uid<>?").bind(k.r, t.uid).first();
        if (!other || other.pid === mine) return json(req, env, { linked: false, pending: true });
        await makeLink(env, t.uid, other.uid, k.r, mine === k.a ? k.an : k.bn, mine === k.a ? k.bn : k.an);
        await env.DB.prepare("DELETE FROM claims WHERE room=?").bind(k.r).run();
        return json(req, env, { linked: true });
      }
      if (path === "/links" && req.method === "GET") {
        const rows = (await env.DB.prepare("SELECT * FROM links WHERE u1=? OR u2=? ORDER BY created_at DESC LIMIT 200").bind(t.uid, t.uid).all()).results || [];
        const peers = rows.map((r) => (r.u1 === t.uid ? r.u2 : r.u1)), nm = await names(env, [...new Set(peers)]);
        return json(req, env, { links: rows.map((r, i) => { const mineFirst = r.u1 === t.uid, n = nm[peers[i]] || {};
          return { id: r.id, alias: mineFirst ? r.a2 : r.a1, username: n.username || null, kind: n.kind || null, since: r.created_at }; }) });
      }
      if (path === "/requests" && req.method === "POST") {
        const ip = await ipHash(env, req);
        if (!(await limit(env, "req:" + t.uid, 10, 86400000)) || !(await limit(env, "reqip:" + ip, 25, 86400000))) return json(req, env, { error: "You've sent a lot of requests today. Try again tomorrow." }, 429);
        if (await suspended(env, t.uid, ip)) return json(req, env, { error: "Your account is suspended for now." }, 403);
        const b = await req.json().catch(() => ({})), name = String(b.username || "").trim().toLowerCase().replace(/^@/, ""), note = String(b.note || "").trim();
        if (!/^[a-z0-9_]{3,20}$/.test(name)) return json(req, env, { error: "Enter their exact username (3 to 20 letters, numbers or underscore)." }, 400);
        if (note.length > 200) return json(req, env, { error: "Keep the note under 200 characters." }, 400);
        if (PHONE.test(note) || LINK.test(note)) return json(req, env, { error: "No phone numbers or links in the note, please." }, 400);
        const to = await lookup(env, name);
        if (to === t.uid) return json(req, env, { error: "That's you." }, 400);
        const reply = { ok: true, message: "If that username exists, they'll see your request next time they're here." }; // same answer either way
        if (!to) return json(req, env, reply);
        if (await env.DB.prepare("SELECT 1 FROM blocks WHERE uid=? AND blocked=?").bind(to, t.uid).first()) return json(req, env, reply);
        const [u1, u2] = [t.uid, to].sort();
        if (await env.DB.prepare("SELECT 1 FROM links WHERE u1=? AND u2=?").bind(u1, u2).first()) return json(req, env, { ok: true, message: "You're already linked with them." });
        const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM requests WHERE to_uid=? AND status='pending'").bind(to).first();
        if (open.n < 50) await env.DB.prepare("INSERT OR IGNORE INTO requests(id,from_uid,to_uid,note,created_at) VALUES(?,?,?,?,?)").bind(crypto.randomUUID().slice(0, 12), t.uid, to, note, Date.now()).run();
        return json(req, env, reply);
      }
      if (path === "/requests" && req.method === "GET") {
        const rows = (await env.DB.prepare("SELECT id,from_uid,note,created_at FROM requests WHERE to_uid=? AND status='pending' ORDER BY created_at DESC LIMIT 50").bind(t.uid).all()).results || [];
        const nm = await names(env, [...new Set(rows.map((r) => r.from_uid))]);
        return json(req, env, { requests: rows.map((r) => ({ id: r.id, note: r.note, username: (nm[r.from_uid] || {}).username || null, kind: (nm[r.from_uid] || {}).kind || null, at: r.created_at })) });
      }
      const rq = path.match(/^\/requests\/([\w-]{6,20})\/(accept|ignore|block)$/);
      if (rq && req.method === "POST") {
        const r = await env.DB.prepare("SELECT * FROM requests WHERE id=? AND to_uid=? AND status='pending'").bind(rq[1], t.uid).first();
        if (!r) return json(req, env, { error: "That request is gone." }, 404);
        if (rq[2] === "accept") { await makeLink(env, t.uid, r.from_uid, null, null, null); await env.DB.prepare("UPDATE requests SET status='accepted' WHERE id=?").bind(r.id).run(); }
        else if (rq[2] === "ignore") await env.DB.prepare("UPDATE requests SET status='ignored' WHERE id=?").bind(r.id).run();
        else { await env.DB.prepare("INSERT OR IGNORE INTO blocks(uid,blocked,created_at) VALUES(?,?,?)").bind(t.uid, r.from_uid, Date.now()).run(); await env.DB.prepare("UPDATE requests SET status='blocked' WHERE from_uid=? AND to_uid=? AND status='pending'").bind(r.from_uid, t.uid).run(); }
        return json(req, env, { ok: true });
      }
      const m = path.match(/^\/links\/([\w-]{6,20})$/);
      if (m && req.method === "DELETE") {
        const r = await env.DB.prepare("DELETE FROM links WHERE id=? AND (u1=? OR u2=?)").bind(m[1], t.uid, t.uid).run();
        return json(req, env, { ok: true, removed: r.meta.changes });
      }
      return json(req, env, { error: "Not found." }, 404);
    } catch { return json(req, env, { error: "Server error." }, 500); }
  },
};
