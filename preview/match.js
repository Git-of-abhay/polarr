// Match module: queue, status, and the matched handoff. Talks only to the match service.
const Match = (() => {
  const $ = (id) => document.getElementById(id);
  const ADJ = ["Salty", "Sleepy", "Spicy", "Cranky", "Mellow", "Dizzy", "Feral", "Cosmic", "Grumpy", "Sneaky", "Lucky", "Rusty"], ANI = ["Otter", "Panda", "Falcon", "Gecko", "Moose", "Llama", "Walrus", "Badger", "Koala", "Newt", "Heron", "Lynx"];
  const alias = () => ADJ[Math.random() * ADJ.length | 0] + " " + ANI[Math.random() * ANI.length | 0];
  const tok = () => { try { return localStorage.getItem("pl_token"); } catch { return null; } };
  const getBlock = () => { try { return JSON.parse(localStorage.getItem("pl_block") || "[]"); } catch { return []; } };
  const getAvoid = () => { try { return JSON.parse(localStorage.getItem("pl_avoid") || "[]"); } catch { return []; } };
  let relaxed = false, cur = 0, ws = null, active = false, tries = 0, tick = null, t0 = 0, mine = alias();

  function status(msg) { const e = $("wst"); if (e) e.textContent = msg; }
  function stop() { active = false; clearInterval(tick); if (ws) { try { ws.onclose = null; ws.send(JSON.stringify({ t: "cancel" })); ws.close(); } catch {} ws = null; } }

  function start() {
    stop();
    if (!Profile.ready) { toast("Finish your preferences and 10 takes first."); go("s-pref"); return; }
    if (localStorage.getItem("pl_age") !== "1") { toast("Confirm you are 18+ first."); go("s-pref"); return; }
    if (!tok()) { toast("Sign in as a guest first."); go("s-id"); return; }
    active = true; relaxed = false; tries = 0; t0 = Date.now(); mine = alias(); $("relaxBtn").hidden = true; $("wmeta").textContent = ""; open();
    tick = setInterval(() => { const s = (Date.now() - t0) / 1000; if (s > 15 && !relaxed) $("relaxBtn").hidden = false; status(s < 5 ? "Looking for someone who disagrees with you most." : s < 15 ? "Widening the search a little." : "Still looking. Taking the closest opposite available."); }, 1000);
    status("Looking for someone who disagrees with you most.");
  }
  async function open() {
    const d = Profile.data; cur = await Cluster.choose(tries > 0); if (!active) return; const sock = ws = new WebSocket(Cluster.matchWs(cur) + "/ws");
    ws.onopen = () => ws.send(JSON.stringify({ t: "join", token: tok(), alias: mine, swipes: d.swipes, me: d.me, want: d.want, mode: relaxed ? "mild" : d.mode, pack: d.pack, lang: relaxed ? [] : d.lang, near: relaxed ? false : d.near, avoid: getAvoid(), block: getBlock(), age: true }));
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === "matched") matched(m); else if (m.t === "searching" || m.t === "status") meta(m); else if (m.t === "error") { stop(); toast(m.error); go(/signed/.test(m.error) ? "s-id" : "s-home"); } };
    ws.onclose = () => { if (!active || sock !== ws) return; if (++tries > 4) { stop(); toast("Can't reach matchmaking right now. Try again in a minute."); go("s-home"); } else setTimeout(() => active && open(), 1500 * tries); };
  }
  function meta(m) { // honest wait info: how many are looking, and how long people actually waited lately
    const w = Math.max(0, (m.waiting || 1) - 1), e = $("wmeta"); if (!e) return;
    e.textContent = (w === 0 ? "You're the only one searching right now. " : w + (w === 1 ? " other person is" : " other people are") + " searching. ") + (m.eta !== null && m.eta !== undefined ? "Lately people are matched in " + (m.eta <= 2 ? "just a few seconds." : m.eta < 60 ? "about " + m.eta + " seconds." : "about " + Math.round(m.eta / 60) + " minutes.") : "Still gathering wait data.") + (w === 0 && !relaxed ? " Quiet hours can take a while." : "");
  }
  function relax() { // loosen language, location and how-opposite for this search only; gender choices are never loosened
    if (!active || relaxed) return; relaxed = true; $("relaxBtn").hidden = true; t0 = Date.now(); tries = 0;
    if (ws) { try { ws.onclose = null; ws.close(); } catch {} ws = null; } open(); toast("Loosened: any language, anywhere, mild opposite.");
  }
  function matched(m) {
    stop();
    try { const L = JSON.parse(localStorage.getItem("pl_aliases") || "[]"); L.push({ a: mine, t: Date.now() }); localStorage.setItem("pl_aliases", JSON.stringify(L.slice(-20))); } catch {}
    try { localStorage.setItem("pl_avoid", JSON.stringify([...getAvoid(), m.pid].slice(-5))); } catch {}
    $("alias").textContent = m.alias; $("oppT").textContent = m.opposite === null ? "Different packs, no score" : m.opposite + "% opposite"; $("oppBar").style.width = (m.opposite || 0) + "%";
    const T = (typeof TAKES !== "undefined" ? TAKES : []);
    go("s-chat"); if (typeof Chat !== "undefined") Chat.open({ ...m, cluster: cur }); else { $("log").textContent = ""; toast("Chat is unavailable right now."); }
  }
  async function online() { try { const r = await fetch(Cluster.http(await Cluster.choose()) + "/online"); $("on").textContent = (await r.json()).online; } catch {} }
  online(); setInterval(online, 15000);
  document.addEventListener("screen", (e) => { if (e.detail === "s-wait") start(); else if (e.detail !== "s-chat") stop(); });
  return { start, relax, cancel() { stop(); go("s-home"); } };
})();
