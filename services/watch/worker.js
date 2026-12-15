// polarr-watch: checks every service on a timer, keeps a short history, shows a status page, and sends an alert when something
// goes down or comes back. It only reads health endpoints. It never touches user data.
const SERVICES = [
  ["Accounts", "S_AUTH"], ["Profiles", "S_PROFILE"], ["Links and requests", "S_SOCIAL"], ["Lost and Found", "S_BOARD"], ["Moderation", "S_MOD"],
  ["Matching A", "S_MATCH"], ["Chat A", "S_CHAT"], ["Matching B (standby)", "S_MATCH_B"], ["Chat B (standby)", "S_CHAT_B"], ["Matching C (standby)", "S_MATCH_C"], ["Chat C (standby)", "S_CHAT_C"],
];
const SITE = "https://polarr.pages.dev/";
const KEEP = 48 * 3600 * 1000, DOWN_AFTER = 2; // two failed checks in a row (about 10 minutes) before we say "down"; one blip is not an outage
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function probe(fn) { const t = Date.now(); try { const r = await fn(); return { ok: r.ok, ms: Date.now() - t, r }; } catch { return { ok: false, ms: Date.now() - t, r: null }; } }

async function runChecks(env) {
  const now = Date.now(), out = [];
  const jobs = SERVICES.map(async ([name, bind]) => {
    const p = await probe(() => env[bind].fetch("https://svc/health", { signal: AbortSignal.timeout(6000) }));
    let info = null;
    if (p.ok && /^S_MATCH/.test(bind)) { const o = await probe(() => env[bind].fetch("https://svc/online", { signal: AbortSignal.timeout(6000) })); if (o.ok) { try { const j = await o.r.json(); info = JSON.stringify({ online: j.online, waiting: j.waiting, eta: j.eta }); } catch {} } }
    out.push({ name, ok: p.ok, ms: p.ms, info });
  });
  jobs.push((async () => { const p = await probe(() => fetch(SITE, { method: "HEAD", signal: AbortSignal.timeout(6000) })); out.push({ name: "Website", ok: p.ok, ms: p.ms, info: null }); })());
  await Promise.all(jobs);
  const events = [];
  for (const c of out) {
    await env.DB.prepare("INSERT INTO checks(ts,svc,ok,ms,info) VALUES(?,?,?,?,?)").bind(now, c.name, c.ok ? 1 : 0, c.ms, c.info).run();
    const st = await env.DB.prepare("SELECT ok,fails,since,alerted FROM state WHERE svc=?").bind(c.name).first();
    if (!st) { await env.DB.prepare("INSERT INTO state(svc,ok,fails,since,alerted) VALUES(?,1,?,?,0)").bind(c.name, c.ok ? 0 : 1, now).run(); continue; } // first sighting counts as up, so a service that is down from the start still alerts on its 2nd failure
    if (c.ok) {
      if (!st.ok) { await env.DB.prepare("UPDATE state SET ok=1,fails=0,since=?,alerted=0 WHERE svc=?").bind(now, c.name).run(); if (st.alerted) events.push("RECOVERED: " + c.name + " is back after " + Math.round((now - st.since) / 60000) + " min."); }
      else if (st.fails) await env.DB.prepare("UPDATE state SET fails=0 WHERE svc=?").bind(c.name).run();
    } else {
      const f = st.fails + 1;
      if (st.ok && f >= DOWN_AFTER) { await env.DB.prepare("UPDATE state SET ok=0,fails=?,since=?,alerted=1 WHERE svc=?").bind(f, now, c.name).run(); events.push("DOWN: " + c.name + " failed " + f + " checks in a row."); }
      else await env.DB.prepare("UPDATE state SET fails=? WHERE svc=?").bind(f, c.name).run();
    }
  }
  await env.DB.prepare("DELETE FROM checks WHERE ts<?").bind(now - KEEP).run();
  if (events.length) await alert(env, events);
  return out;
}

// Alerts go to a webhook if one is configured (Discord and Slack both accept this shape). No webhook = the status page is the only signal.
async function alert(env, events) {
  if (!env.ALERT_WEBHOOK) return;
  const text = "Polarr status\n" + events.join("\n");
  try { await fetch(env.ALERT_WEBHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: text, text }), signal: AbortSignal.timeout(5000) }); } catch {}
}

async function summary(env) {
  const since = Date.now() - 24 * 3600 * 1000, rows = (await env.DB.prepare("SELECT svc, COUNT(*) n, SUM(ok) good, AVG(ms) ms FROM checks WHERE ts>? GROUP BY svc").bind(since).all()).results;
  const state = Object.fromEntries((await env.DB.prepare("SELECT svc,ok,since FROM state").all()).results.map((r) => [r.svc, r]));
  const last = Object.fromEntries((await env.DB.prepare("SELECT svc, info, ts FROM checks WHERE ts=(SELECT MAX(ts) FROM checks c2 WHERE c2.svc=checks.svc)").all()).results.map((r) => [r.svc, r]));
  const list = rows.map((r) => ({ name: r.svc, up: state[r.svc] ? !!state[r.svc].ok : null, uptime24h: r.n ? Math.round((r.good / r.n) * 1000) / 10 : null, avgMs: Math.round(r.ms || 0), checks: r.n, info: last[r.svc] && last[r.svc].info ? JSON.parse(last[r.svc].info) : null }));
  return { updated: Math.max(0, ...Object.values(last).map((x) => x.ts)), services: list };
}

function page(s) {
  const all = s.services.length > 0 && s.services.every((x) => x.up), some = s.services.some((x) => x.up === false);
  const head = !s.services.length ? "No checks yet. The first one runs within 5 minutes." : all ? "Everything is up." : some ? "Some parts are down." : "Checking.";
  const live = s.services.filter((x) => x.info).map((x) => x.info);
  const q = live.find((i) => i && i.waiting !== undefined), waits = q ? "Searching right now: " + q.waiting + (q.eta ? ". Typical wait about " + q.eta + " seconds." : ".") : "";
  const rows = s.services.map((x) => `<tr><td>${esc(x.name)}</td><td class="${x.up ? "up" : "dn"}">${x.up ? "Up" : x.up === false ? "DOWN" : "?"}</td><td>${x.uptime24h ?? "-"}%</td><td>${x.avgMs} ms</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Polarr status</title><meta http-equiv="refresh" content="60"><style>body{margin:0;background:#111;font:16px system-ui,sans-serif}main{max-width:640px;margin:0 auto;background:#F7F1DE;min-height:100vh;border-inline:3px solid #111;padding:20px}h1{font:900 28px "Arial Black",Impact,sans-serif;text-transform:uppercase;margin:0 0 6px}table{border-collapse:collapse;width:100%;margin-top:14px;background:#fff;box-shadow:5px 5px 0 #111}th,td{border:3px solid #111;padding:8px;text-align:left;font-size:14px}th{background:#FFD21F}.up{font-weight:800}.dn{font-weight:900;background:#FF3B6B;color:#111}p{margin:6px 0}a{color:#111;font-weight:700}.m{opacity:.7;font-size:13px}</style></head><body><main><h1>Polarr status</h1><p><b>${esc(head)}</b></p><p>${esc(waits)}</p><table><thead><tr><th>Part</th><th>Now</th><th>24h uptime</th><th>Avg reply</th></tr></thead><tbody>${rows}</tbody></table><p class="m">Checked every 5 minutes. "Down" means two checks in a row failed. Last check: ${s.updated ? new Date(s.updated).toUTCString() : "none yet"}.</p><p><a href="https://polarr.pages.dev/">Back to Polarr</a></p></main></body></html>`;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") return Response.json({ ok: true, service: "watch" });
    if (url.pathname === "/status.json") { const o = req.headers.get("Origin") || ""; return Response.json(await summary(env), { headers: { "Access-Control-Allow-Origin": (env.ALLOWED_ORIGINS || "").split(",").includes(o) ? o : "null", "Cache-Control": "max-age=30" } }); }
    if (url.pathname === "/") return new Response(page(await summary(env)), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "max-age=30" } });
    if (url.pathname === "/run" && req.method === "POST") { // manual check, needs the admin key
      if (!env.ADMIN_KEY || req.headers.get("x-admin-key") !== env.ADMIN_KEY) return new Response("no", { status: 401 });
      return Response.json({ checked: (await runChecks(env)).length });
    }
    return new Response("not found", { status: 404 });
  },
  async scheduled(_e, env, ctx) { ctx.waitUntil(runChecks(env)); },
};
