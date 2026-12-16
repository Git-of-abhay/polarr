// Load test: N simulated people against the match + chat services.
// usage: node load.mjs <matchBase> <chatBase> <users> <rampSeconds> <spoofIp:1|0> [msgsPerUser]
import { createHmac } from "node:crypto"; import { readFileSync } from "node:fs";
const [MATCH, CHAT, N = "1000", RAMP = "60", SPOOF = "0", MSGS = "6"] = process.argv.slice(2);
const n = +N, ramp = +RAMP * 1000, nmsg = +MSGS, ORIGIN = "http://localhost:8790";
const sec = readFileSync(process.env.HOME + "/polar/services/match/.dev.vars", "utf8").match(/TOKEN_SECRET=(\S+)/)[1];
const tok = (uid) => { const p = Buffer.from(JSON.stringify({ uid, kind: "guest", exp: Date.now() + 36e5 })).toString("base64url"); return p + "." + createHmac("sha256", sec).update(p).digest("base64url"); };
const wsu = (u) => u.replace(/^http/, "ws"), sl = (ms) => new Promise((r) => setTimeout(r, ms)), rnd = (a, b) => a + Math.random() * (b - a);
const pct = (a, p) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : NaN;
const S = { started: 0, matched: 0, noMatch: 0, errors: 0, chatFail: 0, ended: 0, sent: 0, delivered: 0, joinRejected: 0, reasons: {}, tMatch: [], tAck: [], tDeliver: [], open: 0, peakOpen: 0 };
const track = (d) => { S.open += d; S.peakOpen = Math.max(S.peakOpen, S.open); };
const swipes = (camp) => Array.from({ length: 10 }, () => (Math.random() < 0.15 ? -camp : camp) * (Math.random() < 0.1 ? 0 : 1));

async function user(i) {
  S.started++; const camp = i % 2 ? 1 : -1, uid = "load" + i + "_" + Date.now().toString(36);
  const opts = SPOOF === "1" ? { headers: { Origin: ORIGIN, "cf-connecting-ip": "10." + ((i >> 8) & 255) + "." + (i & 255) + ".1" } } : { headers: { Origin: ORIGIN } };
  const t0 = Date.now(); let m = null, ws;
  try {
    m = await new Promise((res, rej) => {
      ws = new WebSocket(wsu(MATCH) + "/ws", opts); track(1); const to = setTimeout(() => rej(new Error("nomatch")), 60000);
      ws.onopen = () => ws.send(JSON.stringify({ t: "join", token: tok(uid), alias: "L" + i, swipes: swipes(camp), me: "", want: "any", mode: ["mild", "strong", "exact"][i % 3], age: true }));
      ws.onmessage = (e) => { const x = JSON.parse(e.data); if (x.t === "matched") { clearTimeout(to); res(x); } else if (x.t === "error") { clearTimeout(to); S.joinRejected++; S.reasons[x.error] = (S.reasons[x.error] || 0) + 1; rej(new Error("rejected:" + x.error)); } };
      ws.onerror = () => { clearTimeout(to); rej(new Error("wserror")); }; ws.onclose = () => { clearTimeout(to); rej(new Error("closed")); };
    });
  } catch (e) { try { ws.close(); } catch {} track(-1); if (e.message === "nomatch") S.noMatch++; else if (!e.message.startsWith("rejected")) S.errors++; return; }
  S.matched++; S.tMatch.push(Date.now() - t0); try { ws.onclose = null; ws.close(); } catch {} track(-1);
  // chat
  let cw; const pending = new Map();
  try {
    await new Promise((res, rej) => {
      cw = new WebSocket(wsu(CHAT) + "/ws?k=" + encodeURIComponent(m.ticket), { headers: { Origin: ORIGIN } }); track(1);
      cw.onopen = res; cw.onerror = () => rej(new Error("chaterr"));
      cw.onmessage = (e) => { const x = JSON.parse(e.data);
        if (x.t === "sent") { const t = pending.get(x.id); if (t) { S.tAck.push(Date.now() - t); pending.delete(x.id); } }
        else if (x.t === "ended") { S.ended++; }
        else if (x.t === "msg") { const ts = +x.text.split(":")[1]; if (ts) { S.delivered++; S.tDeliver.push(Date.now() - ts); } } };
    });
    for (let k = 0; k < nmsg; k++) { await sl(rnd(1500, 5000)); const id = k + 1; pending.set(id, Date.now()); cw.send(JSON.stringify({ t: "msg", text: "m:" + Date.now(), id })); S.sent++; if (Math.random() < 0.3) cw.send(JSON.stringify({ t: "typing" })); }
    await sl(1500); cw.send(JSON.stringify({ t: "leave" })); await sl(200);
  } catch { S.chatFail++; }
  try { cw.close(); } catch {} track(-1);
}

const lags = []; let lastT = Date.now(); const lagTimer = setInterval(() => { const n = Date.now(); lags.push(Math.max(0, n - lastT - 100)); lastT = n; }, 100); // client CPU saturation shows up as lag here
const t00 = Date.now(), tick = setInterval(() => console.log(`t=${((Date.now() - t00) / 1000) | 0}s started=${S.started} matched=${S.matched} open=${S.open} nomatch=${S.noMatch} err=${S.errors} rejected=${S.joinRejected}`), 10000);
const jobs = []; for (let i = 0; i < n; i++) { jobs.push(user(i)); await sl(ramp / n); }
await Promise.all(jobs); clearInterval(tick);
const f = (x) => (Number.isNaN(x) ? "n/a" : Math.round(x) + "ms");
console.log("\n=== RESULT ===", `\nusers: ${n}  ramp: ${RAMP}s  peak simultaneous sockets: ${S.peakOpen}`,
  `\nreject reasons: ${JSON.stringify(S.reasons)}`,
  `\nmatched: ${S.matched}/${n} (${((S.matched / n) * 100).toFixed(1)}%)  no match in 60s: ${S.noMatch}  connection errors: ${S.errors}  join rejected: ${S.joinRejected}  chat failures: ${S.chatFail}`,
  `\ntime to match   p50 ${f(pct(S.tMatch, .5))}  p95 ${f(pct(S.tMatch, .95))}  max ${f(pct(S.tMatch, 1))}`,
  `\nsend ack        p50 ${f(pct(S.tAck, .5))}  p95 ${f(pct(S.tAck, .95))}  max ${f(pct(S.tAck, 1))}   (${S.tAck.length} acked, ${S.ended} refused because the chat had already ended, ${S.sent - S.tAck.length - S.ended} unaccounted)`,
  `\ndelivery to peer p50 ${f(pct(S.tDeliver, .5))}  p95 ${f(pct(S.tDeliver, .95))}  max ${f(pct(S.tDeliver, 1))}   (${S.delivered} delivered)`);
clearInterval(lagTimer);
console.log("JSON " + JSON.stringify({ users: n, matched: S.matched, noMatch: S.noMatch, errors: S.errors, rejected: S.joinRejected, chatFail: S.chatFail, peak: S.peakOpen, mP50: pct(S.tMatch, .5), mP95: pct(S.tMatch, .95), mMax: pct(S.tMatch, 1), aP50: pct(S.tAck, .5), aP95: pct(S.tAck, .95), acked: S.tAck.length, sent: S.sent, ended: S.ended, lagP95: pct(lags, .95), lagMax: pct(lags, 1) }));
process.exit(0);
