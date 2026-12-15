// polarr-chat: one small Durable Object per pair of people. Relays messages and keeps them only
// for the life of the chat. Wiped 5 minutes after it ends, or after 3 hours at the latest.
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
    const h = new Headers(req.headers); h.set("x-claims", JSON.stringify({ p: c.p, a: c.a, r: c.r, i: c.i || "" }));
    return env.ROOM.get(env.ROOM.idFromName(c.r)).fetch(new Request(req, { headers: h }));
  },
};

// Links and phone numbers never reach the other person: spam, scams and doxxing travel through those.
const LINKS = /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|io|me|app|ly|gg|xyz|co|in|link|ru|tk)\b\S*/gi, NUMBERS = /\+?\d[\d\s().-]{7,}\d/g;
const clean = (t) => t.replace(LINKS, "[link removed]").replace(NUMBERS, "[number removed]");
const REASONS = ["spam", "abuse", "sexual", "underage", "scam", "other"];
const MIN5 = 5 * 60000, MAXLIFE = 3 * 3600000, MAXMSGS = 2000;

export class Room {
  constructor(state, env) { this.state = state; this.env = env; this.rl = new Map(); }
  att(ws) { return ws.deserializeAttachment() || {}; }
  send(ws, o) { try { ws.send(JSON.stringify(o)); } catch {} }
  others(p) { return this.state.getWebSockets().filter((w) => this.att(w).p !== p); }
  mine(p) { return this.state.getWebSockets().filter((w) => this.att(w).p === p); }
  async mutualTicket() { // proof, signed by this room, that both people gave a rose. Only the room can make it.
    const parts = (await this.state.storage.get("parts")) || {}, [p1, p2] = Object.keys(parts).sort();
    const body = b64u(enc.encode(JSON.stringify({ r: await this.state.storage.get("room"), a: p1, an: parts[p1], b: p2, bn: parts[p2], exp: Date.now() + 24 * 3600000 })));
    return body + "." + (await hmac(this.env.TOKEN_SECRET, "mutual:" + body));
  }
  async reportToMod(reporter, reason) { // tell the mod service who reported whom (it decides about suspensions)
    try {
      const parts = (await this.state.storage.get("parts")) || {}, ips = (await this.state.storage.get("ips")) || {}, target = Object.keys(parts).find((x) => x !== reporter);
      if (!target || !this.env.MOD || !this.env.INTERNAL_KEY) return;
      await this.env.MOD.fetch("https://mod/report", { method: "POST", headers: { "x-internal-key": this.env.INTERNAL_KEY, "content-type": "application/json" }, body: JSON.stringify({ reporter, target, reason, reporterIp: ips[reporter], targetIp: ips[target] }), signal: AbortSignal.timeout(2000) });
    } catch {}
  }
  async schedule(at) { await this.state.storage.put("wipeAt", at); await this.state.storage.setAlarm(at); }
  async endNow() { // chat is over: readable for 5 more minutes, then gone
    const now = Date.now(); if (!(await this.state.storage.get("ended"))) await this.state.storage.put("ended", now);
    await this.schedule(Math.min((await this.state.storage.get("wipeAt")) || Infinity, now + (Number(this.env.WIPE_MS) || MIN5)));
  }

  async fetch(req) {
    const me = JSON.parse(req.headers.get("x-claims") || "{}"), st = this.state.storage;
    let parts = (await st.get("parts")) || {};
    if (!parts[me.p]) { if (Object.keys(parts).length >= 2) return new Response("full", { status: 403 }); parts[me.p] = me.a; await st.put("parts", parts); }
    if (!(await st.get("born"))) { await st.put("born", Date.now()); await st.put("room", me.r); await this.schedule(Date.now() + MAXLIFE); }
    const ips = (await st.get("ips")) || {}; if (me.i && ips[me.p] !== me.i) { ips[me.p] = me.i; await st.put("ips", ips); }
    const ended = await st.get("ended");
    if (!ended) await this.schedule((await st.get("born")) + MAXLIFE); // someone is (back) in a live chat: undo any idle wipe
    for (const w of this.mine(me.p)) { try { w.close(4000, "replaced"); } catch {} }
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server); server.serializeAttachment({ p: me.p, a: me.a });
    const msgs = await st.list({ prefix: "m:" }), hearts = await st.list({ prefix: "h:" });
    const history = [...msgs].map(([k, m]) => { const seq = Number(k.slice(2)), h = hearts.get("h:" + k.slice(2)) || {}; return { seq, re: m.re || 0, me: m.p === me.p, text: m.text, ts: m.ts, hm: !!h[me.p], ht: Object.keys(h).some((x) => x !== me.p) }; });
    const roses = (await st.get("rose")) || {}, both = Object.keys(roses).length >= 2;
    const peerP = Object.keys(parts).find((x) => x !== me.p);
    this.send(server, { t: "init", history, peer: peerP ? { alias: parts[peerP] } : null, ended: !!ended, peerOnline: peerP ? this.mine(peerP).length > 0 : false, saveMine: !!((await st.get("save")) || {})[me.p], saveTheirs: Object.keys((await st.get("save")) || {}).some((x) => x !== me.p), roseMine: !!roses[me.p], roseTheirs: Object.keys(roses).some((x) => x !== me.p), mutual: both ? await this.mutualTicket() : null });
    for (const w of this.others(me.p)) this.send(w, { t: "peer_online" });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 4096) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const a = this.att(ws), st = this.state.storage, ended = await st.get("ended");
    if (m.t === "msg") {
      if (ended) return this.send(ws, { t: "ended" });
      const text = clean(String(m.text || "").slice(0, 1000)); if (!text.trim()) return;
      const now = Date.now(), q = (this.rl.get(a.p) || []).filter((x) => now - x < 5000);
      if (q.length >= 8) return this.send(ws, { t: "slow" });
      q.push(now); this.rl.set(a.p, q);
      const seq = ((await st.get("seq")) || 0) + 1; if (seq > MAXMSGS) return this.send(ws, { t: "full" });
      const re = Number.isInteger(m.re) && m.re >= 1 && m.re < seq && (await st.get("m:" + String(m.re).padStart(6, "0"))) ? m.re : 0; // reply to an earlier message
      await st.put("seq", seq); await st.put("m:" + String(seq).padStart(6, "0"), { p: a.p, text, ts: now, re });
      for (const w of this.others(a.p)) this.send(w, { t: "msg", text, ts: now, seq, re });
      this.send(ws, { t: "sent", id: m.id, ts: now, seq, re, text }); // text comes back cleaned, so the sender sees what the other person sees
    } else if (m.t === "heart") {
      const seq = Number(m.seq); if (!Number.isInteger(seq) || seq < 1 || !(await st.get("m:" + String(seq).padStart(6, "0")))) return;
      const k = "h:" + String(seq).padStart(6, "0"), h = (await st.get(k)) || {};
      if (m.on) h[a.p] = true; else delete h[a.p];
      await st.put(k, h); for (const w of this.others(a.p)) this.send(w, { t: "heart", seq, on: !!m.on });
    } else if (m.t === "rose") {
      const roses = (await st.get("rose")) || {}; if (roses[a.p]) return;
      roses[a.p] = true; await st.put("rose", roses); this.send(ws, { t: "rose_sent" });
      if (Object.keys(roses).length >= 2) { const tk = await this.mutualTicket(); for (const w of this.state.getWebSockets()) this.send(w, { t: "mutual", ticket: tk }); }
      else for (const w of this.others(a.p)) this.send(w, { t: "rose_in" });
    } else if (m.t === "typing") { for (const w of this.others(a.p)) this.send(w, { t: "typing" }); }
    else if (m.t === "save_on" || m.t === "save_off") { // a chat may only be saved if BOTH people agree; either can stop it any time
      if (m.t === "save_off") { await st.put("save", {}); for (const w of this.state.getWebSockets()) this.send(w, { t: "save_off" }); return; }
      const sv = (await st.get("save")) || {}; sv[a.p] = true; await st.put("save", sv);
      if (Object.keys(sv).length >= 2) for (const w of this.state.getWebSockets()) this.send(w, { t: "save_on" });
      else { this.send(ws, { t: "save_wait" }); for (const w of this.others(a.p)) this.send(w, { t: "save_in" }); }
    }
    else if (m.t === "leave" || m.t === "report") {
      if (m.t === "report") await this.reportToMod(a.p, REASONS.includes(m.reason) ? m.reason : "other");
      await this.endNow(); for (const w of this.others(a.p)) this.send(w, { t: "peer_left" });
      try { ws.close(1000, "left"); } catch {}
    } else if (m.t === "purge") { // either person can delete the server copy right now
      for (const k of (await st.list({ prefix: "m:" })).keys()) await st.delete(k);
      await this.endNow(); for (const w of this.state.getWebSockets()) this.send(w, { t: "purged" });
    }
  }
  async webSocketClose(ws) {
    const a = this.att(ws); if (!a.p) return;
    if (await this.state.storage.get("ended")) return; // already told the other side they left
    if (this.mine(a.p).filter((w) => w !== ws).length === 0) for (const w of this.others(a.p)) this.send(w, { t: "peer_offline" });
    if (this.state.getWebSockets().filter((w) => w !== ws).length === 0 && (await this.state.storage.get("born")) && !(await this.state.storage.get("ended")))
      await this.schedule(Math.min((await this.state.storage.get("wipeAt")) || Infinity, Date.now() + (Number(this.env.WIPE_MS) || MIN5))); // everyone dropped: keep it 5 min so they can resume, then wipe
  }
  webSocketError() {}
  async alarm() {
    const wipeAt = (await this.state.storage.get("wipeAt")) || 0;
    if (Date.now() < wipeAt - 500) return this.state.storage.setAlarm(wipeAt);
    for (const w of this.state.getWebSockets()) { try { w.close(1000, "wiped"); } catch {} }
    await this.state.storage.deleteAll();
  }
}
