// Board module: Lost & Found. Public posts that vanish after 24 hours. Talks only to the board service.
const Board = (() => {
  const API = /^(localhost|127\.)/.test(location.hostname) ? "http://localhost:8807" : "https://polarr-board.abcodeforces.workers.dev";
  const $ = (id) => document.getElementById(id), tok = () => { try { return localStorage.getItem("pl_token"); } catch { return null; } };
  const call = async (path, method = "GET", body) => { const t = tok(); if (!t) throw new Error("Sign in or continue as a guest first."); const r = await fetch(API + path, { method, headers: { authorization: "Bearer " + t, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Something went wrong."); return j; };
  const recent = () => { try { return JSON.parse(localStorage.getItem("pl_aliases") || "[]").filter((x) => Date.now() - x.t < 48 * 3600000); } catch { return []; } };
  const armed = {};
  let posts = [];

  function card(p) {
    const mine = recent().some((x) => x.a.toLowerCase() === p.lost.toLowerCase());
    const d = document.createElement("div"); d.className = "box"; if (mine) d.style.boxShadow = "6px 6px 0 var(--h)";
    const h = document.createElement("h3"); h.textContent = mine ? "Looking for you" : p.from + " is looking for " + p.lost;
    const b = document.createElement("div"); b.className = "in";
    const l1 = document.createElement("b"); l1.textContent = p.from + " is looking for " + p.lost;
    const meta = document.createElement("p"); meta.className = "mut"; meta.style.margin = "4px 0"; meta.textContent = [p.when, p.topic && "about " + p.topic].filter(Boolean).join(", ");
    const msg = document.createElement("p"); msg.style.margin = "4px 0"; msg.textContent = p.msg ? "“" + p.msg + "”" : "";
    const c = document.createElement("p"); c.style.margin = "6px 0"; c.style.font = "700 13px var(--m)"; c.textContent = p.platform + ": @" + p.handle;
    const row = document.createElement("div"); row.style.display = "flex"; row.style.gap = "8px";
    const r = document.createElement("button"); r.className = "sm"; r.textContent = p.mine ? "Delete" : "Report";
    r.onclick = async () => {
      if (!armed[p.id]) { armed[p.id] = setTimeout(() => { delete armed[p.id]; r.textContent = p.mine ? "Delete" : "Report"; }, 3500); r.textContent = "Sure?"; return; }
      clearTimeout(armed[p.id]); delete armed[p.id];
      try { await call("/posts/" + p.id + (p.mine ? "" : "/report"), p.mine ? "DELETE" : "POST", p.mine ? undefined : {}); toast(p.mine ? "Post deleted." : "Reported. Thank you."); load(); } catch (e) { toast(e.message); }
    };
    row.append(r); b.append(l1, meta, msg, c, row); d.append(h, b); return d;
  }
  function render() {
    const box = $("lfList"); if (!box) return; box.textContent = "";
    if (!posts.length) { const e = document.createElement("div"); e.className = "box"; const i = document.createElement("div"); i.className = "in mut"; i.textContent = "No posts right now. Be the first."; e.append(i); box.append(e); }
    else posts.forEach((p) => box.append(card(p)));
    const n = $("lcount"); if (n) n.textContent = posts.length ? "(" + posts.length + ")" : "";
    const hit = posts.some((p) => !p.mine && recent().some((x) => x.a.toLowerCase() === p.lost.toLowerCase())); const bn = $("lfb"); if (bn) bn.hidden = !hit;
    const dl = $("myAliases"); if (dl) { dl.textContent = ""; recent().forEach((x) => { const o = document.createElement("option"); o.value = x.a; dl.append(o); }); }
  }
  async function load() { try { posts = (await call("/posts")).posts; render(); } catch { /* board down: the rest of the app is unaffected */ } }
  async function post(e) {
    e.preventDefault(); const f = e.target, v = (n) => f.elements[n].value.trim(), err = $("lfErr"); err.textContent = ""; $("lfSend").disabled = true;
    try { await call("/posts", "POST", { lost: v("lost"), from: v("from"), platform: v("platform"), handle: v("handle"), topic: v("topic"), when: v("when"), msg: v("msg"), age: f.elements.age.checked }); f.reset(); f.closest("details").open = false; toast("Posted for 24 hours."); await load(); }
    catch (x) { err.textContent = x.message; }
    $("lfSend").disabled = false;
  }
  document.addEventListener("screen", (e) => { if (e.detail === "s-lost" || e.detail === "s-home") load(); });
  return { load, post };
})();
