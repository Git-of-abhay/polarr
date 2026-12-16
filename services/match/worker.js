// polarr-match: matchmaking only. Holds who is WAITING, nothing else. No chat, no accounts.
// One queue ("main") is best for <= ~5,000 online: a bigger pool means better opposites.
// shardFor() is the single seam to split into several queues later.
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
const shardFor = () => "main";
async function ticket(env, room, p, alias) { // lets exactly this person into exactly this room
  const body = b64u(enc.encode(JSON.stringify({ r: room, p, a: alias, exp: Date.now() + 3 * 3600000 })));
  return body + "." + (await hmac(env.TOKEN_SECRET, "ticket:" + body));
}
const pid = async (env, uid) => (await hmac(env.TOKEN_SECRET, "pid:" + uid)).slice(0, 10); // opaque, not the account id
const origins = (env) => (env.ALLOWED_ORIGINS || "").split(",");
const cors = (req, env) => { const o = req.headers.get("Origin") || ""; return { "Access-Control-Allow-Origin": origins(env).includes(o) ? o : "null", "Vary": "Origin" }; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url), stub = env.MM.get(env.MM.idFromName(shardFor()));
    if (url.pathname === "/health") return Response.json({ ok: true, service: "match" }, { headers: cors(req, env) });
    if (url.pathname === "/online") { const r = await stub.fetch("https://mm/online"); return new Response(r.body, { headers: { ...cors(req, env), "content-type": "application/json", "cache-control": "max-age=5" } }); }
    if (url.pathname === "/ws") {
      if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
      if (!origins(env).includes(req.headers.get("Origin") || "")) return new Response("forbidden", { status: 403 });
      const h = new Headers(req.headers); h.set("x-cid", (url.searchParams.get("c") || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 16)); h.set("x-watch", url.searchParams.get("watch") === "1" ? "1" : ""); h.set("x-cc", (req.headers.get("cf-ipcountry") || "").slice(0, 2)); // country stays in memory, never shown
      return stub.fetch(new Request(req, { headers: h }));
    }
    return new Response("not found", { status: 404 });
  },
};

const PACKS = ["core", "food", "life", "fun"];  // each pack is its own set of 10 takes; scores only mean something inside one pack
const LANGS = ["en", "hi", "bn", "ta", "te", "mr", "ur", "es", "fr", "de", "pt", "ar", "ru", "ja", "zh", "id", "tr"];
const LANG_WAIT = 10000, NEAR_WAIT = 12000, PACK_WAIT = 20000; // how long a preference is strict before it relaxes (a slow match beats no match)
const BASE = { mild: 0.2, strong: 0.5, exact: 0.8 };
const RELAX = 0.12; // opposite requirement drops this much per second waited, so nobody waits forever

export class Matchmaker {
  constructor(state, env) { this.state = state; this.env = env; this.joins = new Map(); this.waits = []; this.ticks = 0; }
  async suspended(pid) { // null = unknown (mod down): let them in
    if (!this.env.MOD || !this.env.INTERNAL_KEY) return null;
    try { const r = await this.env.MOD.fetch("https://mod/check?pid=" + pid, { headers: { "x-internal-key": this.env.INTERNAL_KEY }, signal: AbortSignal.timeout(1500) }); return r.ok ? await r.json() : null; } catch { return null; }
  }

  async fetch(req) {
    if (new URL(req.url).pathname === "/online") return Response.json(this.stats());
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ st: req.headers.get("x-watch") ? "watch" : "new", cid: req.headers.get("x-cid") || "", cc: req.headers.get("x-cc") || "" });
    if (req.headers.get("x-watch")) { // tell the newcomer the number now; tell everyone else too while it is cheap (a burst of thousands waits for the timer instead)
      const n = this.stats().online, W = this.state.getWebSockets().filter((x) => this.att(x).st === "watch");
      if (W.length <= 50) for (const x of W) this.send(x, { t: "online", n }); else this.send(server, { t: "online", n });
      await this.armCount();
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  att(ws) { return ws.deserializeAttachment() || {}; }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }

  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = this.att(ws);
    if (m.t === "join") {
      const t = await verify(this.env, m.token);
      if (!t) { this.send(ws, { t: "error", error: "Not signed in." }); return ws.close(4401, "auth"); }
      if (m.age !== true) { this.send(ws, { t: "error", error: "Confirm you are 18+ first." }); return; }
      const sw = Array.isArray(m.swipes) && m.swipes.length === 10 && m.swipes.every((x) => x === -1 || x === 0 || x === 1) ? m.swipes : null;
      if (!sw) { this.send(ws, { t: "error", error: "Finish your 10 takes first." }); return; }
      const now = Date.now(), q = (this.joins.get(t.uid) || []).filter((x) => now - x < 60000); // queue spam guard
      if (q.length >= (Number(this.env.JOIN_LIMIT) || 20)) { this.send(ws, { t: "error", error: "Slow down a little, then try again." }); return; }
      q.push(now); this.joins.set(t.uid, q);
      const ban = await this.suspended(await pid(this.env, t.uid));
      if (ban && ban.banned) { this.send(ws, { t: "error", error: "Your access is paused until " + new Date(ban.until).toUTCString() + " after reports from other people." }); return ws.close(4403, "suspended"); }
      // one live search per account: drop an older socket of the same user
      for (const o of this.state.getWebSockets()) if (o !== ws && this.att(o).uid === t.uid) { try { o.close(4000, "replaced"); } catch {} }
      ws.serializeAttachment({
        st: "wait", cid: a.cid || "", uid: t.uid, pid: await pid(this.env, t.uid), at: Date.now(), sw,
        avoid: Array.isArray(m.avoid) ? m.avoid.slice(-5).map((x) => String(x).slice(0, 12)) : [],
        block: Array.isArray(m.block) ? m.block.slice(-60).map((x) => String(x).slice(0, 12)) : [],
        alias: String(m.alias || "Stranger").replace(/[^\w \-]/g, "").slice(0, 24) || "Stranger",
        me: ["m", "f"].includes(m.me) ? m.me : "", want: ["m", "f"].includes(m.want) ? m.want : "any",
        mode: BASE[m.mode] !== undefined ? m.mode : "exact",
        cc: a.cc || "", near: m.near === true,
        pack: PACKS.includes(m.pack) ? m.pack : "core",
        lang: (Array.isArray(m.lang) ? m.lang : []).filter((x) => LANGS.includes(x)).slice(0, 3),
      });
      this.send(ws, { t: "searching", ...this.stats() });
      await this.tryMatch(ws);
      await this.arm();
    } else if (m.t === "cancel") { ws.serializeAttachment({ ...a, st: "idle" }); }
  }
  webSocketClose() {}
  webSocketError() {}

  stats() { // what the waiting screen shows: how many are looking and how long people really waited lately
    const w = this.waits.slice().sort((x, y) => x - y);
    const all = this.state.getWebSockets(), ids = new Set(); let anon = 0; for (const x of all) { const c = this.att(x).cid; if (c) ids.add(c); else anon++; }
    return { online: ids.size + anon, waiting: this.state.getWebSockets().filter((x) => this.att(x).st === "wait").length, eta: w.length >= 5 ? Math.round(w[w.length >> 1]) : null };
  }
  async arm() { const cur = await this.state.storage.getAlarm(); if (!cur || cur > Date.now() + 2000) await this.state.storage.setAlarm(Date.now() + 2000); } // matching ticks every 2 s while anyone waits
  async armCount() { if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(Date.now() + 20000); } // otherwise just refresh the online number now and then
  async alarm() {
    const waiting = this.state.getWebSockets().filter((w) => this.att(w).st === "wait");
    for (const w of waiting) if (this.att(w).st === "wait") await this.tryMatch(w);
    if (++this.ticks % 3 === 0) { const st = this.stats(); for (const w of waiting) if (this.att(w).st === "wait") this.send(w, { t: "status", waiting: st.waiting, eta: st.eta }); } // every ~6 s, not every tick
    const now = Date.now(); if (now - (this.lastCount || 0) > 18000) { this.lastCount = now; const n = this.stats().online; for (const w of this.state.getWebSockets()) if (this.att(w).st === "watch") this.send(w, { t: "online", n }); }
    if (this.state.getWebSockets().some((w) => this.att(w).st === "wait")) await this.arm(); else if (this.state.getWebSockets().some((w) => this.att(w).st === "watch")) await this.armCount();
  }

  compat(a, b) {
    if (a.uid === b.uid || a.avoid.includes(b.pid) || b.avoid.includes(a.pid) || a.block.includes(b.pid) || b.block.includes(a.pid)) return false;
    if (a.want !== "any" && b.me !== a.want) return false;
    if (b.want !== "any" && a.me !== b.want) return false;
    const now = Date.now(), wa = now - a.at, wb = now - b.at;
    if (a.lang.length && b.lang.length && !a.lang.some((x) => b.lang.includes(x)) && Math.min(wa, wb) < LANG_WAIT) return false; // shared language first
    if ((a.near || b.near) && a.cc && b.cc && a.cc !== b.cc && Math.min(wa, wb) < NEAR_WAIT) return false; // "near me" = same country, only if asked
    if (a.pack !== b.pack && Math.min(wa, wb) < PACK_WAIT) return false; // different packs only after a long wait
    return true;
  }
  opposite(a, b) { let d = 0; for (let i = 0; i < 10; i++) d += a.sw[i] * b.sw[i]; return -d / 10; } // -1..1, higher = more opposite
  need(a, b, now) { const f = (x) => Math.max(-1, BASE[x.mode] - ((now - x.at) / 1000) * RELAX); return Math.min(f(a), f(b)); }

  async tryMatch(ws) {
    const a = this.att(ws); if (a.st !== "wait") return;
    const now = Date.now(); let best = null, bs = -2;
    for (const o of this.state.getWebSockets()) {
      if (o === ws) continue;
      const b = this.att(o); if (b.st !== "wait" || !this.compat(a, b)) continue;
      const s = a.pack === b.pack ? this.opposite(a, b) : 0; // across packs there is no real score
      if (s >= this.need(a, b, now) && s > bs) { best = o; bs = s; }
    }
    if (!best) return;
    const b = this.att(best), room = crypto.randomUUID().replace(/-/g, "").slice(0, 16), pct = Math.round(((bs + 1) / 2) * 100);
    const cross = a.pack !== b.pack, clash = []; if (!cross) for (let i = 0; i < 10; i++) if (a.sw[i] * b.sw[i] < 0) clash.push(i);
    this.waits.push((now - a.at) / 1000, (now - b.at) / 1000); if (this.waits.length > 40) this.waits = this.waits.slice(-40);
    ws.serializeAttachment({ ...a, st: "matched" });
    best.serializeAttachment({ ...b, st: "matched" });
    this.send(ws, { t: "matched", room, alias: b.alias, pid: b.pid, pack: b.pack, opposite: cross ? null : pct, clash, ticket: await ticket(this.env, room, a.pid, a.alias) });
    this.send(best, { t: "matched", room, alias: a.alias, pid: a.pid, pack: a.pack, opposite: cross ? null : pct, clash, ticket: await ticket(this.env, room, b.pid, b.alias) });
  }
}
