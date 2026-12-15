import { createHmac } from "node:crypto"; import { readFileSync } from "node:fs";
const sec = readFileSync(process.env.HOME + "/polar/services/match/.dev.vars", "utf8").match(/TOKEN_SECRET=(\S+)/)[1];
const tok = (uid) => { const p = Buffer.from(JSON.stringify({ uid, kind: "guest", exp: Date.now() + 36e5 })).toString("base64url"); return p + "." + createHmac("sha256", sec).update(p).digest("base64url"); };
const ws = new WebSocket("wss://polarr-match-c.abcodeforces.workers.dev/ws", { headers: { Origin: "http://localhost:8790" } });
ws.onopen = () => ws.send(JSON.stringify({ t: "join", token: tok("probe" + Date.now()), alias: "P", swipes: Array(10).fill(1), me: "", want: "any", mode: "exact", age: true }));
ws.onmessage = (e) => { console.log(e.data); setTimeout(() => process.exit(0), 300); };
setTimeout(() => process.exit(0), 5000);
