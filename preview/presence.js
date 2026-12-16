// Presence module: tells the match service "this tab is open" so the online number counts everyone here, not only people searching.
// The id is random, lives only in this tab (sessionStorage) and is never linked to an account or a network address.
const Presence = (() => {
  const cid = (() => { try { let c = sessionStorage.getItem("pl_cid"); if (!c) { c = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join(""); sessionStorage.setItem("pl_cid", c); } return c; } catch { return Math.random().toString(16).slice(2, 18); } })();
  let ws = null, live = false, tries = 0, ping = null, timer = null;
  const show = (n) => { const e = document.getElementById("on"); if (e) e.textContent = n; };
  async function open() {
    clearTimeout(timer); if (ws || document.visibilityState === "hidden") return;
    let sock; try { sock = ws = new WebSocket(Cluster.matchWs(await Cluster.choose(tries > 0)) + "/ws?watch=1&c=" + cid); } catch { return retry(); }
    sock.onopen = () => { tries = 0; live = true; clearInterval(ping); ping = setInterval(() => { try { sock.send('{"t":"ping"}'); } catch {} }, 50000); };
    sock.onmessage = (e) => { try { const m = JSON.parse(e.data); if (m.t === "online") show(m.n); } catch {} };
    sock.onclose = () => { if (sock !== ws) return; ws = null; live = false; clearInterval(ping); retry(); };
    sock.onerror = () => { try { sock.close(); } catch {} };
  }
  function retry() { tries++; clearTimeout(timer); timer = setTimeout(open, Math.min(60000, 2000 * 2 ** Math.min(tries, 5))); }
  function close() { clearInterval(ping); clearTimeout(timer); const s = ws; ws = null; live = false; if (s) { s.onclose = null; try { s.close(); } catch {} } }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") close(); else { tries = 0; open(); } });
  window.addEventListener("pagehide", close);
  open();
  return { cid, isLive: () => live };
})();
