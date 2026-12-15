// Cluster module: three independent copies of the live part (matching + chat), called A, B and C.
// Everyone prefers A, so people are never split into smaller pools unless A is really down.
// If A fails its health check, the page moves to B, then C. A chat stays on the copy it started on.
const Cluster = (() => {
  const local = /^(localhost|127\.)/.test(location.hostname);
  const SETS = local
    ? [["8803", "8804"], ["8813", "8814"], ["8823", "8824"]].map(([m, c], i) => ({ n: "ABC"[i], match: "http://localhost:" + m, chat: "http://localhost:" + c }))
    : ["", "-b", "-c"].map((s, i) => ({ n: "ABC"[i], match: "https://polarr-match" + s + ".abcodeforces.workers.dev", chat: "https://polarr-chat" + s + ".abcodeforces.workers.dev" }));
  let pick = null, at = 0;
  const up = async (u) => { try { return (await fetch(u + "/health", { signal: AbortSignal.timeout(2500) })).ok; } catch { return false; } };
  const healthy = async (i) => (await Promise.all([up(SETS[i].match), up(SETS[i].chat)])).every(Boolean);
  async function choose(fresh) { // first healthy copy, checked in order A, B, C. Cached for a minute unless a failure asks for a fresh check.
    if (!fresh && pick !== null && Date.now() - at < 60000) return pick;
    for (let i = 0; i < SETS.length; i++) if (await healthy(i)) { pick = i; at = Date.now(); return i; }
    pick = 0; at = 0; return 0; // nothing answers: try A anyway
  }
  const ws = (u) => u.replace(/^http/, "ws");
  return { choose, http: (i) => SETS[i].match, matchWs: (i) => ws(SETS[i].match), chatWs: (i) => ws(SETS[i].chat), name: (i) => SETS[i].n };
})();
