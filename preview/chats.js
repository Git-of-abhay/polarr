// Chats module: chats you saved ON THIS DEVICE (only possible when both people agreed). Nothing here is ever uploaded.
const Chats = (() => {
  const KEY = "pl_chats", MAXCHATS = 30, MAXMSGS = 3000, $ = (id) => document.getElementById(id);
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
  function write(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); return true; } catch { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, Math.max(1, l.length - 5)))); } catch {} return false; } }
  const armed = {};
  const when = (t) => new Date(t).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
  const text = (c) => "Chat with " + c.peer + ", " + when(c.started) + "\nSaved on your device only.\n\n" + c.msgs.map((m) => (m.me ? "You: " : c.peer + ": ") + m.text).join("\n") + "\n";

  function start(id, peer, msgs) { // begin (or restart) saving a chat with everything said so far
    const l = read().filter((c) => c.id !== id); l.unshift({ id, peer, started: Date.now(), msgs: msgs.slice(-MAXMSGS) }); write(l.slice(0, MAXCHATS)); render();
  }
  function append(id, me, t) { const l = read(), c = l.find((x) => x.id === id); if (!c || c.msgs.length >= MAXMSGS) return; c.msgs.push({ me: !!me, text: t }); write(l); }
  function remove(id) { write(read().filter((c) => c.id !== id)); render(); }
  function download(c) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text(c)], { type: "text/plain" })); a.download = "polarr-chat-" + c.peer.replace(/\W+/g, "-").toLowerCase() + ".txt"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function view(c) {
    const b = $("cvb"); b.textContent = ""; $("cvt").textContent = c.peer + " / " + when(c.started);
    for (const m of c.msgs) { const d = document.createElement("div"); d.className = "m" + (m.me ? " me" : ""); d.style.margin = "6px 0"; d.style.maxWidth = "92%"; d.textContent = m.text; b.append(d); }
    $("cvd").onclick = () => download(c); $("cview").hidden = false; $("cview").scrollIntoView({ block: "nearest" });
  }
  function row(c) {
    const box = document.createElement("div"); box.className = "box cb"; const r = document.createElement("div"); r.className = "in row";
    const w = document.createElement("div"), b = document.createElement("b"), s = document.createElement("span"); b.textContent = c.peer; s.className = "mut"; s.textContent = when(c.started) + ", " + c.msgs.length + " messages"; w.append(b, document.createElement("br"), s);
    const o = document.createElement("button"); o.className = "sm d"; o.textContent = "Open"; o.onclick = () => view(c);
    const d = document.createElement("button"); d.className = "sm"; d.textContent = "Delete"; d.setAttribute("aria-label", "Delete this saved chat");
    d.onclick = () => { if (!armed[c.id]) { armed[c.id] = setTimeout(() => { delete armed[c.id]; d.textContent = "Delete"; }, 3500); d.textContent = "Sure?"; return; } clearTimeout(armed[c.id]); delete armed[c.id]; remove(c.id); toast("Deleted from this device."); };
    r.append(w, o, d); box.append(r); return box;
  }
  function render() {
    const box = $("clist"); if (!box) return; box.textContent = ""; const l = read();
    l.forEach((c) => box.append(row(c))); $("cempty").hidden = l.length > 0;
  }
  const closeView = () => { $("cview").hidden = true; };
  document.addEventListener("screen", (e) => { if (e.detail === "s-chats") render(); });
  render();
  return { start, append, remove, render, closeView };
})();
