// polarr-mod: reports and suspensions. Internal only: browsers never talk to it, other services do (shared key).
// Rule: enough different people report the same person for the SAME reason within 24h -> suspended (REPORTS_NEEDED, default 3,
// can be changed without touching code). Mixed complaints do not add up. Repeat offenders get longer
// suspensions (24h, 7d, 30d). From the 2nd strike the network (hashed IP) is suspended for 24h too.
const enc = new TextEncoder();
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
const CORS = (req, env) => { const o = req.headers.get("Origin") || ""; return { "Access-Control-Allow-Origin": (env.ALLOWED_ORIGINS || "").split(",").includes(o) ? o : "null", "Access-Control-Allow-Headers": "content-type,x-admin-key", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Vary": "Origin" }; };
const REASONS = ["spam", "abuse", "sexual", "underage", "scam", "other"];
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
const H = 3600000, DURATIONS = [24 * H, 7 * 24 * H, 30 * 24 * H];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return json({ ok: true, service: "mod" });
    if (url.pathname.startsWith("/admin/")) return admin(req, env, url); // the review queue: browsers call this with the admin key
    if (!env.INTERNAL_KEY || !same(req.headers.get("x-internal-key") || "", env.INTERNAL_KEY)) return json({ error: "Not found." }, 404);
    const now = Date.now();
    try {
      if (url.pathname === "/check") {
        const pid = (url.searchParams.get("pid") || "").slice(0, 12), ip = (url.searchParams.get("ip") || "").slice(0, 16);
        const r = await env.DB.prepare("SELECT MAX(until) AS u FROM bans WHERE until>? AND ((kind='pid' AND k=?) OR (kind='ip' AND k=?))").bind(now, pid, ip || "-").first();
        return json(r && r.u ? { banned: true, until: r.u } : { banned: false });
      }
      if (url.pathname === "/report" && req.method === "POST") {
        const b = await req.json().catch(() => ({})), tp = String(b.target || "").slice(0, 12), rp = String(b.reporter || "").slice(0, 12);
        const ti = String(b.targetIp || "").slice(0, 16), ri = String(b.reporterIp || "").slice(0, 16);
        if (!tp || !rp || tp === rp) return json({ ok: true, ignored: true });
        if (ti && ri && ti === ri) return json({ ok: true, ignored: true }); // same network: could be one person reporting themselves
        const day = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_pid=? AND ts>?").bind(rp, now - 24 * H).first();
        if (day.n >= 20) return json({ ok: true, ignored: true }); // report spam
        const reason = REASONS.includes(b.reason) ? b.reason : "other", NEED = Math.max(2, Number(env.REPORTS_NEEDED) || 3);
        await env.DB.prepare("INSERT OR REPLACE INTO reports(target_pid,reporter_pid,ts,reason) VALUES(?,?,?,?)").bind(tp, rp, now, reason).run();
        const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE target_pid=? AND reason=? AND ts>?").bind(tp, reason, now - 24 * H).first(); // same complaint only
        const active = await env.DB.prepare("SELECT 1 FROM bans WHERE kind='pid' AND k=? AND until>?").bind(tp, now).first();
        if (c.n >= NEED && !active) {
          const st = await env.DB.prepare("SELECT n FROM strikes WHERE pid=?").bind(tp).first(), n = (st ? st.n : 0) + 1;
          await env.DB.prepare("INSERT OR REPLACE INTO strikes(pid,n) VALUES(?,?)").bind(tp, n).run();
          await env.DB.prepare("INSERT OR REPLACE INTO bans(kind,k,until,reason) VALUES('pid',?,?,?)").bind(tp, now + DURATIONS[Math.min(n - 1, 2)], "reports").run();
          if (n >= 2 && ti) await env.DB.prepare("INSERT OR REPLACE INTO bans(kind,k,until,reason) VALUES('ip',?,?,?)").bind(ti, now + 24 * H, "repeat reports").run();
          await env.DB.prepare("INSERT INTO audit(ts,action,kind,k,note) VALUES(?,?,?,?,?)").bind(now, "auto-ban", "pid", tp, "strike " + n + ", repeated \"" + reason + "\" reports").run();
          await env.DB.prepare("DELETE FROM reports WHERE target_pid=?").bind(tp).run();
          return json({ ok: true, banned: true, strike: n });
        }
        return json({ ok: true, count: c.n });
      }
      return json({ error: "Not found." }, 404);
    } catch { return json({ error: "Server error." }, 500); }
  },
};

async function admin(req, env, url) {
  const c = CORS(req, env), j = (b, st = 200) => new Response(JSON.stringify(b), { status: st, headers: { ...c, "content-type": "application/json", "cache-control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: c });
  if (!env.ADMIN_KEY || !same(req.headers.get("x-admin-key") || "", env.ADMIN_KEY)) return j({ error: "Not allowed." }, 401);
  const now = Date.now();
  try {
    if (url.pathname === "/admin/overview") {
      const byReason = (await env.DB.prepare("SELECT reason, COUNT(*) AS n FROM reports WHERE ts>? GROUP BY reason ORDER BY n DESC").bind(now - 7 * 24 * H).all()).results;
      const pending = (await env.DB.prepare("SELECT target_pid, reason AS reasons, COUNT(DISTINCT reporter_pid) AS reporters, MAX(ts) AS last FROM reports WHERE ts>? GROUP BY target_pid, reason ORDER BY reporters DESC, last DESC LIMIT 30").bind(now - 24 * H).all()).results;
      const bans = (await env.DB.prepare("SELECT kind,k,until,reason FROM bans WHERE until>? ORDER BY until DESC LIMIT 100").bind(now).all()).results;
      const audit = (await env.DB.prepare("SELECT ts,action,kind,k,note FROM audit ORDER BY ts DESC LIMIT 30").all()).results;
      return j({ byReason, pending, bans, audit });
    }
    if (req.method === "POST" && (url.pathname === "/admin/unban" || url.pathname === "/admin/ban")) {
      const b = await req.json().catch(() => ({})), kind = b.kind === "ip" ? "ip" : "pid", k = String(b.k || "").slice(0, 16);
      if (!k) return j({ error: "Missing id." }, 400);
      if (url.pathname === "/admin/unban") { await env.DB.prepare("DELETE FROM bans WHERE kind=? AND k=?").bind(kind, k).run(); if (kind === "pid") await env.DB.prepare("DELETE FROM strikes WHERE pid=?").bind(k).run(); }
      else await env.DB.prepare("INSERT OR REPLACE INTO bans(kind,k,until,reason) VALUES(?,?,?,?)").bind(kind, k, now + Math.min(Math.max(Number(b.hours) || 24, 1), 24 * 365) * H, "admin").run();
      await env.DB.prepare("INSERT INTO audit(ts,action,kind,k,note) VALUES(?,?,?,?,?)").bind(now, url.pathname.slice(7), kind, k, String(b.note || "").slice(0, 100)).run();
      return j({ ok: true });
    }
    return j({ error: "Not found." }, 404);
  } catch { return j({ error: "Server error." }, 500); }
}
