// Climbs a ladder of simultaneous users against one deployed copy and stops at the first step that shows real trouble.
import { spawn } from "node:child_process";
const [MATCH, CHAT, ...steps] = process.argv.slice(2), sl = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (n) => new Promise((res) => { let out = ""; const p = spawn("node", ["load.mjs", MATCH, CHAT, String(n), "25", "0", "10"], { cwd: process.cwd() });
  p.stdout.on("data", (d) => { out += d; process.stdout.write(d.toString().split("\n").filter((l) => /^t=\d+s/.test(l)).slice(-1).map((l) => "   " + l + "\n").join("")); }); p.on("close", () => { const j = out.split("\n").find((l) => l.startsWith("JSON ")); res(j ? JSON.parse(j.slice(5)) : null); }); });
const f = (x) => (x === null || x === undefined || Number.isNaN(x) ? "n/a" : Math.round(x) + "ms");
for (const n of steps.map(Number)) {
  console.log(`\n=== step: ${n} simultaneous users ===`); const r = await run(n);
  if (!r) { console.log("BREAK: the test run itself failed to report"); process.exit(2); }
  const bad = r.noMatch + r.errors + r.rejected + r.chatFail, why = [];
  console.log(`matched ${r.matched}/${r.users}  peak sockets ${r.peak}  problems ${bad} (nomatch ${r.noMatch}, conn errors ${r.errors}, rejected ${r.rejected}, chat ${r.chatFail})`);
  console.log(`time to match p50 ${f(r.mP50)} p95 ${f(r.mP95)} max ${f(r.mMax)} | send ack p50 ${f(r.aP50)} p95 ${f(r.aP95)} (${r.acked}/${r.sent}) | this machine: lag p95 ${f(r.lagP95)} max ${f(r.lagMax)}`);
  if (r.lagP95 > 250) { console.log("STOP: this laptop is saturated (client lag), so higher steps would measure the laptop, not the service."); process.exit(3); }
  if (bad / r.users > 0.01) why.push(`${(bad / r.users * 100).toFixed(1)}% of people had a problem`);
  if (r.mP95 > 10000) why.push("95th percentile wait to match over 10 s");
  if (r.aP95 > 3000) why.push("95th percentile message delay over 3 s");
  if (r.acked < r.sent * 0.95 - r.ended) why.push("messages are getting lost");
  if (why.length) { console.log("\nBREAK at " + n + " users: " + why.join("; ")); process.exit(1); }
  console.log("ok, holding."); await sl(30000);
}
console.log("\nDid NOT break up to the cap."); process.exit(0);
