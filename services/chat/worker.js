// polarr-chat: one small Durable Object per pair of people. Relays messages and keeps them only in memory
// for the life of the chat. Nothing is written to any database. Wiped 5 minutes after it ends, or after 3 hours at the latest.
// Knows nothing about accounts: it only trusts a signed room ticket issued by the match service.
const enc = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function hmac(secret, data) { const k = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]); return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(data))); }
function same(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function verify(env, tok) {
  const [p, sig] = String(tok || "").split(".");
  if (!p || !sig || !same(sig, await hmac(env.TOKEN_SECRET, "ticket:" + p))) return null;
  try { const o = JSON.parse(new TextDecoder().decode(unb64u(p))); return o.exp > Date.now() ? o : null; } catch { return null; }
}
const origins = (env) => (env.ALLOWED_ORIGINS || "").split(",");

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/health") { const o = req.headers.get("Origin") || ""; return Response.json({ ok: true, service: "chat" }, { headers: { "Access-Control-Allow-Origin": origins(env).includes(o) ? o : "null", "Vary": "Origin" } }); } // the page reads this to pick a healthy copy
    if (url.pathname !== "/ws") return new Response("not found", { status: 404 });
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });
    if (!origins(env).includes(req.headers.get("Origin") || "")) return new Response("forbidden", { status: 403 });
    const c = await verify(env, url.searchParams.get("k"));
    if (!c) return new Response("bad ticket", { status: 401 });
    const h = new Headers(req.headers); h.set("x-claims", JSON.stringify({ p: c.p, a: c.a, r: c.r }));
    return env.ROOM.get(env.ROOM.idFromName(c.r)).fetch(new Request(req, { headers: h }));
  },
};

// Links and phone numbers never reach the other person: spam, scams and doxxing travel through those.
const LINKS = /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|io|me|app|ly|gg|xyz|co|in|link|ru|tk)\b\S*/gi, NUMBERS = /\+?\d[\d\s().-]{7,}\d/g;
const clean = (t) => t.replace(LINKS, "[link removed]").replace(NUMBERS, "[number removed]");
const REASONS = ["spam", "abuse", "sexual", "underage", "scam", "other"];
const MIN5 = 5 * 60000, MAXLIFE = 3 * 3600000, MAXMSGS = 2000;

// Everything about a chat lives in this object's memory only: nothing is written to any database.
// Trade-off: if Cloudflare restarts the room (for instance when both people have been gone a while),
// the chat is simply gone. That is the same outcome as the 5-minute wipe, only sooner.
export class Room {
  constructor(state, env) { this.state = state; this.env = env; this.rl = new Map(); this.socks = new Map(); this.timer = null; this.s = this.fresh(); }
  fresh() { return { parts: {}, born: 0, room: "", ended: 0, wipeAt: 0, seq: 0, msgs: new Map(), hearts: new Map(), rose: {}, save: {} }; }
  att(ws) { return this.socks.get(ws) || {}; }
  all() { return [...this.socks.keys()]; }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  others(p) { return this.all().filter((w) => this.att(w).p !== p); }
  mine(p) { return this.all().filter((w) => this.att(w).p === p); }
  async mutualTicket() { // proof, signed by this room, that both people gave a rose. Only the room can make it.
    const s = this.s, [p1, p2] = Object.keys(s.parts).sort();
    const body = b64u(enc.encode(JSON.stringify({ r: s.room, a: p1, an: s.parts[p1], b: p2, bn: s.parts[p2], exp: Date.now() + 24 * 3600000 })));
    return body + "." + (await hmac(this.env.TOKEN_SECRET, "mutual:" + body));
  }
  async reportToMod(reporter, reason) { // tell the mod service who reported whom (it decides about suspensions)
    try {
      const target = Object.keys(this.s.parts).find((x) => x !== reporter);
      if (!target || !this.env.MOD || !this.env.INTERNAL_KEY) return;
      await this.env.MOD.fetch("https://mod/report", { method: "POST", headers: { "x-internal-key": this.env.INTERNAL_KEY, "content-type": "application/json" }, body: JSON.stringify({ reporter, target, reason }), signal: AbortSignal.timeout(2000) });
    } catch {}
  }
  schedule(at) { this.s.wipeAt = at; clearTimeout(this.timer); this.timer = setTimeout(() => this.wipe(), Math.max(0, at - Date.now())); }
  endNow() { // chat is over: readable for 5 more minutes, then gone
    const now = Date.now(), s = this.s; if (!s.ended) s.ended = now;
    this.schedule(Math.min(s.wipeAt || Infinity, now + (Number(this.env.WIPE_MS) || MIN5)));
  }
  wipe() {
    clearTimeout(this.timer); this.timer = null;
    for (const w of this.all()) { try { w.close(1000, "wiped"); } catch {} }
    this.socks.clear(); this.s = this.fresh();
  }

  async fetch(req) {
    const me = JSON.parse(req.headers.get("x-claims") || "{}"), s = this.s;
    if (!s.parts[me.p]) { if (Object.keys(s.parts).length >= 2) return new Response("full", { status: 403 }); s.parts[me.p] = me.a; }
    if (!s.born) { s.born = Date.now(); s.room = me.r; this.schedule(Date.now() + MAXLIFE); }
    if (!s.ended) this.schedule(s.born + MAXLIFE); // someone is (back) in a live chat: undo any idle wipe
    for (const w of this.mine(me.p)) { try { w.close(4000, "replaced"); } catch {} this.socks.delete(w); }
    const [client, server] = Object.values(new WebSocketPair());
    server.accept(); this.socks.set(server, { p: me.p, a: me.a });
    server.addEventListener("message", (e) => this.onMessage(server, e.data));
    server.addEventListener("close", () => this.onClose(server));
    server.addEventListener("error", () => this.onClose(server));
    const history = [...s.msgs].map(([seq, m]) => { const h = s.hearts.get(seq) || {}; return { seq, re: m.re || 0, me: m.p === me.p, text: m.text, ts: m.ts, hm: !!h[me.p], ht: Object.keys(h).some((x) => x !== me.p) }; });
    const both = Object.keys(s.rose).length >= 2, peerP = Object.keys(s.parts).find((x) => x !== me.p);
    this.send(server, { t: "init", history, peer: peerP ? { alias: s.parts[peerP] } : null, ended: !!s.ended, peerOnline: peerP ? this.mine(peerP).length > 0 : false, saveMine: !!s.save[me.p], saveTheirs: Object.keys(s.save).some((x) => x !== me.p), roseMine: !!s.rose[me.p], roseTheirs: Object.keys(s.rose).some((x) => x !== me.p), mutual: both ? await this.mutualTicket() : null });
    for (const w of this.others(me.p)) this.send(w, { t: "peer_online" });
    return new Response(null, { status: 101, webSocket: client });
  }

  async onMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 4096) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = this.att(ws), s = this.s; if (!a.p) return;
    if (m.t === "msg") {
      if (s.ended) return this.send(ws, { t: "ended" });
      const text = clean(String(m.text || "").slice(0, 1000)); if (!text.trim()) return;
      const now = Date.now(), q = (this.rl.get(a.p) || []).filter((x) => now - x < 5000);
      if (q.length >= 8) return this.send(ws, { t: "slow" });
      q.push(now); this.rl.set(a.p, q);
      const seq = s.seq + 1; if (seq > MAXMSGS) return this.send(ws, { t: "full" });
      const re = Number.isInteger(m.re) && m.re >= 1 && m.re < seq && s.msgs.has(m.re) ? m.re : 0; // reply to an earlier message
      s.seq = seq; s.msgs.set(seq, { p: a.p, text, ts: now, re });
      for (const w of this.others(a.p)) this.send(w, { t: "msg", text, ts: now, seq, re });
      this.send(ws, { t: "sent", id: m.id, ts: now, seq, re, text }); // text comes back cleaned, so the sender sees what the other person sees
    } else if (m.t === "heart") {
      const seq = Number(m.seq); if (!Number.isInteger(seq) || !s.msgs.has(seq)) return;
      const h = s.hearts.get(seq) || {};
      if (m.on) h[a.p] = true; else delete h[a.p];
      s.hearts.set(seq, h); for (const w of this.others(a.p)) this.send(w, { t: "heart", seq, on: !!m.on });
    } else if (m.t === "rose") {
      if (s.rose[a.p]) return;
      s.rose[a.p] = true; this.send(ws, { t: "rose_sent" });
      if (Object.keys(s.rose).length >= 2) { const tk = await this.mutualTicket(); for (const w of this.all()) this.send(w, { t: "mutual", ticket: tk }); }
      else for (const w of this.others(a.p)) this.send(w, { t: "rose_in" });
    } else if (m.t === "typing") { for (const w of this.others(a.p)) this.send(w, { t: "typing" }); }
    else if (m.t === "save_on" || m.t === "save_off") { // a chat may only be saved if BOTH people agree; either can stop it any time
      if (m.t === "save_off") { s.save = {}; for (const w of this.all()) this.send(w, { t: "save_off" }); return; }
      s.save[a.p] = true;
      if (Object.keys(s.save).length >= 2) for (const w of this.all()) this.send(w, { t: "save_on" });
      else { this.send(ws, { t: "save_wait" }); for (const w of this.others(a.p)) this.send(w, { t: "save_in" }); }
    }
    else if (m.t === "leave" || m.t === "report") {
      if (m.t === "report") await this.reportToMod(a.p, REASONS.includes(m.reason) ? m.reason : "other");
      this.endNow(); for (const w of this.others(a.p)) this.send(w, { t: "peer_left" });
      try { ws.close(1000, "left"); } catch {}
    } else if (m.t === "purge") { // either person can delete the server copy right now
      s.msgs.clear(); s.hearts.clear();
      this.endNow(); for (const w of this.all()) this.send(w, { t: "purged" });
    }
  }
  onClose(ws) {
    const a = this.att(ws); if (!a.p) return;
    this.socks.delete(ws);
    if (this.s.ended) return; // already told the other side they left
    if (this.mine(a.p).length === 0) for (const w of this.others(a.p)) this.send(w, { t: "peer_offline" });
    if (this.socks.size === 0 && this.s.born) this.schedule(Math.min(this.s.wipeAt || Infinity, Date.now() + (Number(this.env.WIPE_MS) || MIN5))); // everyone dropped: keep it up to 5 min so they can resume, then wipe
  }
}
