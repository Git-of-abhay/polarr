// Social module: links made by a mutual rose. Talks only to the social service.
const Social = (() => {
  const API = /^(localhost|127\.)/.test(location.hostname) ? "http://localhost:8805" : "https://polarr-social.abcodeforces.workers.dev";
  const $ = (id) => document.getElementById(id);
  const tok = () => { try { return localStorage.getItem("pl_token"); } catch { return null; } };
  const call = async (path, method = "GET", body) => { const t = tok(); if (!t) throw new Error("no token"); const r = await fetch(API + path, { method, headers: { authorization: "Bearer " + t, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "failed"); return j; };
  const armed = {};

  async function claim(ticket, attempt = 0) { // both people claim; the first may have to wait a moment for the second
    try {
      const j = await call("/claim", "POST", { ticket });
      if (j.linked) { toast("You're linked. Find them under Linked on Home."); load(); return true; }
      if (attempt < 8) { await new Promise((r) => setTimeout(r, 1500)); return claim(ticket, attempt + 1); }
    } catch (e) { toast("Couldn't finish linking: " + e.message); }
    return false;
  }
  function row(l) {
    const d = document.createElement("div"); d.className = "in row"; d.style.borderTop = "2px solid var(--ink)";
    const w = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span");
    b.textContent = l.username ? "@" + l.username : l.alias || "A guest"; s.className = "mut"; s.textContent = " " + (l.alias ? (l.username ? "met as " + l.alias : "guest") : "found by username") + ", linked " + new Date(l.since).toLocaleDateString();
    w.append(b, document.createElement("br"), s);
    const u = document.createElement("button"); u.className = "sm"; u.textContent = "Unlink";
    u.onclick = async () => {
      if (!armed[l.id]) { armed[l.id] = setTimeout(() => { delete armed[l.id]; u.textContent = "Unlink"; }, 3500); u.textContent = "Sure?"; return; }
      clearTimeout(armed[l.id]); delete armed[l.id];
      try { await call("/links/" + l.id, "DELETE"); toast("Unlinked."); load(); } catch { toast("Couldn't unlink right now."); }
    };
    d.append(w, u); return d;
  }
  async function load() {
    const box = $("llist"); if (!box || !tok()) return;
    try {
      const { links } = await call("/links"); box.textContent = ""; $("lh").textContent = "Linked / " + links.length;
      if (!links.length) { const p = document.createElement("div"); p.className = "in mut"; p.textContent = "Nobody yet. Give a rose in a chat. If they give one back, you're linked."; box.append(p); }
      else links.forEach((l) => box.append(row(l)));
    } catch { /* service down: leave the section as is */ }
  }
  async function request() { // search an exact username and send a request with a short note
    const u = $("fuser").value.trim(), n = $("fnote").value.trim(), m = $("fmsg"), b = $("fsend"); m.textContent = "";
    if (!u) { m.textContent = "Enter their exact username."; return; }
    b.disabled = true;
    try { const j = await call("/requests", "POST", { username: u, note: n }); m.textContent = j.message; $("fuser").value = ""; $("fnote").value = ""; }
    catch (e) { m.textContent = e.message === "no token" ? "Sign in or continue as a guest first." : e.message; }
    b.disabled = false;
  }
  let lastN = -1;
  async function loadRequests() {
    const box = $("rlist"); if (!box || !tok()) return;
    try {
      const { requests } = await call("/requests"); if (lastN >= 0 && requests.length > lastN && typeof Pwa !== "undefined") Pwa.notify("Someone found you", "You have a new request on Polarr."); lastN = requests.length; box.textContent = ""; $("rh").textContent = "Requests / " + requests.length; $("rempty").hidden = requests.length > 0;
      for (const r of requests) {
        const d = document.createElement("div"); d.className = "in row wrap"; d.style.borderTop = "2px solid var(--ink)";
        const w = document.createElement("div"), b = document.createElement("b"), q = document.createElement("span"); b.textContent = r.username ? "@" + r.username + " found you" : "A guest found you"; q.className = "mut"; q.textContent = r.note ? "\u201C" + r.note + "\u201D" : "No note.";
        w.append(b, document.createElement("br"), q);
        const act = (kind, msg) => async () => { try { await call("/requests/" + r.id + "/" + kind, "POST", {}); toast(msg); loadRequests(); load(); } catch { toast("Couldn't do that right now."); } };
        const mk = (label, cls, fn, aria) => { const x = document.createElement("button"); x.className = "sm " + cls; x.textContent = label; if (aria) x.setAttribute("aria-label", aria); x.onclick = fn; return x; };
        d.append(w, mk("Accept", "d", act("accept", "Linked. You can see each other under Linked.")), mk("Ignore", "", act("ignore", "Ignored."), "Ignore this request"), mk("Block", "", act("block", "Blocked. They can't send you requests."), "Block this person"));
        box.append(d);
      }
    } catch { /* service down: leave the section as is */ }
  }
  document.addEventListener("screen", (e) => { if (e.detail === "s-home") { load(); loadRequests(); } });
  setInterval(() => { const h = document.getElementById("s-home"); if (h && h.classList.contains("on")) loadRequests(); }, 45000);
  return { claim, load, request, loadRequests };
})();
