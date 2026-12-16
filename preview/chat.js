// Chat module: the live conversation. Talks only to the chat service, using the ticket the match service issued.
const Chat = (() => {
  const $ = (id) => document.getElementById(id);
  const SS = { get: (k) => { try { return sessionStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch {} }, del: (k) => { try { sessionStorage.removeItem(k); } catch {} } };
  let cl = 0, saveMine = false, saveTheirs = false, saving = false, chatId = "", wipeArmed = null, replyTo = null, ws = null, ticket = null, roseMine = false, roseTheirs = false, linked = false, nid = 0,  peer = { alias: "", pid: "" }, over = false, tries = 0, autoT = null, typT = 0, typHide = null, reportArmed = null, dead = false;

  let topics = [], t0 = 0, counted = false;
  const takes = () => (typeof PACKS !== "undefined" && typeof Profile !== "undefined" ? PACKS[Profile.data.pack] || PACKS.core : { takes: [] }).takes;
  function setClash(clash, opposite) { // what you two disagree on, in the words of the pack you both picked
    const T = takes(); topics = (clash || []).map((i) => T[i]).filter(Boolean);
    $("clashT").textContent = opposite === null ? "Different packs, so no clash line. Ask them anything." : topics.slice(0, 3).join(" / ") || "Almost nothing. Brave.";
  }
  const mmss = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function recap() { // numbers come from what is on screen, so a reload does not lose them. null = too short to bother.
    const q = (sel) => log().querySelectorAll(sel).length, mine = q(".m.me"), theirs = q(".m:not(.me)"); if (mine + theirs < 2) return null;
    return { who: peer.alias, opp: $("oppT").textContent, len: mmss(Date.now() - t0), msgs: mine + " sent, " + theirs + " received", hearts: q('.m:not(.me) .hb[aria-pressed="true"]') + " given, " + q(".m.me .hx:not([hidden])") + " received",
      rose: linked ? "Linked. You both gave one." : roseMine ? "You gave one. They didn't." : roseTheirs ? "They gave you one. You didn't." : "None", topics: topics.slice(0, 4) };
  }
  function showRecap(r) {
    const set = (id, v) => { $(id).textContent = v; };
    set("rcWho", "With " + r.who); set("rcOpp", r.opp); set("rcLen", r.len); set("rcMsg", r.msgs); set("rcHrt", r.hearts); set("rcRose", r.rose);
    set("rcClash", r.topics.length ? r.topics.join(" / ") : "Nothing in particular."); set("rcNote", /^Linked/.test(r.rose) ? "You're linked. Find them under Linked on Home." : "No link was made. A link needs a rose from both of you during the chat.");
    go("s-recap");
  }
  function count() { if (counted) return; counted = true; if (log().querySelectorAll(".m").length >= 2 && typeof Stats !== "undefined") Stats.record(); }
  const log = () => $("log");
  function line(text, cls, seq, hm, ht, re) { // a message bubble; messages from them get a heart button, messages from me show a heart when they liked it
    const d = document.createElement("div"); d.className = cls; const t = document.createElement("span"); t.className = "t"; t.textContent = text;
    if (re) { const src = log().querySelector('.m[data-seq="' + re + '"] .t'), q = document.createElement("button"); q.type = "button"; q.className = "q"; q.setAttribute("aria-label", "Jump to the message this replies to");
      q.textContent = src ? src.textContent.slice(0, 90) : "Earlier message"; q.onclick = () => { const o = log().querySelector('.m[data-seq="' + re + '"]'); if (o) { o.scrollIntoView({ block: "center" }); o.classList.add("flash"); setTimeout(() => o.classList.remove("flash"), 1200); } }; d.append(q); }
    d.append(t); if (seq) d.dataset.seq = seq;
    const rb = document.createElement("button"); rb.type = "button"; rb.className = "rb"; rb.setAttribute("aria-label", "Reply to this message"); rb.innerHTML = '<svg class="i"><use href="#reply"/></svg>';
    rb.onclick = () => { const q = Number(d.dataset.seq); if (!q) { toast("One moment, still sending."); return; } replyTo = { seq: q, text: t.textContent.slice(0, 90) }; $("rtxt").textContent = "Replying to: " + replyTo.text; $("rbar").hidden = false; $("msg").focus(); }; d.append(rb);
    if (cls.includes("me")) { const x = document.createElement("span"); x.className = "hx"; x.hidden = !ht; x.setAttribute("role", "img"); x.setAttribute("aria-label", "They hearted this"); x.innerHTML = '<svg class="i"><use href="#heart"/></svg>'; d.append(x); }
    else { const b = document.createElement("button"); b.type = "button"; b.className = "hb"; b.setAttribute("aria-label", "Heart this message"); b.setAttribute("aria-pressed", hm ? "true" : "false"); b.innerHTML = '<svg class="i"><use href="#heart"/></svg>';
      b.onclick = () => { const on = b.getAttribute("aria-pressed") !== "true", q = Number(d.dataset.seq); if (!q) return; b.setAttribute("aria-pressed", on); sendRaw({ t: "heart", seq: q, on }); }; d.append(b); }
    log().append(d); log().scrollTop = 1e9; return d;
  }
  const mark = (seq, on) => { const d = log().querySelector('.m[data-seq="' + seq + '"]'); if (!d) return; const x = d.querySelector(".hx"); if (x) x.hidden = !on; };
  const transcript = () => [...log().querySelectorAll(".m")].map((d) => ({ me: d.classList.contains("me"), text: (d.querySelector(".t") || {}).textContent || "" }));
  function saveUI() { const b = $("saveBtn"); if (!b) return; $("saveT").textContent = saving ? "Saving. Tap to stop" : saveMine ? "Waiting for them" : saveTheirs ? "Allow saving" : "Save chat"; b.disabled = !saving && saveMine; b.classList.toggle("on", !saving && saveTheirs && !saveMine); }
  function startSaving() { saving = true; saveMine = saveTheirs = true; saveUI(); if (typeof Chats !== "undefined") Chats.start(chatId, peer.alias, transcript()); }
  function roseUI() { const b = $("roseBtn"); if (!b) return; b.disabled = linked || roseMine; b.classList.toggle("on", roseTheirs && !roseMine && !linked); $("roseT").textContent = linked ? "Linked" : roseMine ? "Rose given" : roseTheirs ? "Rose them back" : "Give a rose"; }
  const sys = (t) => { const d = document.createElement("div"); d.className = "note"; d.textContent = t; log().append(d); log().scrollTop = 1e9; };
  function setInput(on) { $("msg").disabled = !on; $("msg").placeholder = on ? "Say something they'll disagree with" : "This chat has ended"; }
  function reset() { const ab = $("autobar"); if (ab) ab.hidden = true; counted = false; topics = []; t0 = Date.now(); $("rsheet").hidden = true; log().textContent = ""; over = false; dead = false; tries = 0; clearTimeout(autoT); roseMine = roseTheirs = linked = false; roseUI(); saveMine = saveTheirs = saving = false; saveUI(); clearTimeout(wipeArmed); wipeArmed = null; $("wipeT").textContent = "Wipe now"; replyTo = null; $("rbar").hidden = true; $("typing").hidden = true; setInput(true); clearTimeout(reportArmed); reportArmed = null; }

  function open(m) {
    reset(); ticket = m.ticket; peer = { alias: m.alias, pid: m.pid }; chatId = "c" + Date.now().toString(36); cl = m.cluster || 0;
    setClash(m.clash, m.opposite); SS.set("pl_room", JSON.stringify({ at: t0, cl, cid: chatId, ticket, alias: m.alias, pid: m.pid, opposite: m.opposite, clash: m.clash }));
    sys("Matched with " + m.alias + ". Say hi."); connect();
  }
  function resume() { // reload during a chat: come back to the same room
    const raw = SS.get("pl_room"); if (!raw) return false;
    let r; try { r = JSON.parse(raw); } catch { SS.del("pl_room"); return false; }
    try { const body = JSON.parse(atob(r.ticket.split(".")[0].replace(/-/g, "+").replace(/_/g, "/"))); if (body.exp < Date.now()) { SS.del("pl_room"); return false; } } catch { SS.del("pl_room"); return false; }
    reset(); ticket = r.ticket; peer = { alias: r.alias, pid: r.pid }; chatId = r.cid || "c" + Date.now().toString(36); cl = r.cl || 0;
    $("alias").textContent = r.alias; $("oppT").textContent = r.opposite === null ? "Different packs, no score" : r.opposite + "% opposite"; $("oppBar").style.width = (r.opposite || 0) + "%"; t0 = r.at || Date.now();
    setClash(r.clash, r.opposite);
    go("s-chat"); connect(); return true;
  }
  function connect() {
    if (dead) return; ws = new WebSocket(Cluster.chatWs(cl) + "/ws?k=" + encodeURIComponent(ticket)); const me = ws;
    me.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } on(m); };
    me.onopen = () => { tries = 0; };
    me.onclose = () => { if (me !== ws || over || dead) return; if (++tries > 6) { sys("Lost the connection. Leave and find someone new."); return; } if (tries === 1) sys("Reconnecting"); setTimeout(connect, 800 * tries); };
  }
  function on(m) {
    if (m.t === "init") {
      log().querySelectorAll(".m").forEach((x) => x.remove());
      for (const h of m.history) line(h.text, "m" + (h.me ? " me" : ""), h.seq, h.hm, h.ht, h.re);
      roseMine = !!m.roseMine; roseTheirs = !!m.roseTheirs; roseUI(); if (m.mutual) mutual(m.mutual, true);
      saveMine = !!m.saveMine; saveTheirs = !!m.saveTheirs; if (saveMine && saveTheirs) startSaving(); else saveUI();
      if (m.ended) finish("This chat has ended."); else if (!m.peerOnline) sys(peer.alias + " hasn't joined yet.");
    } else if (m.t === "msg") { $("typing").hidden = true; line(m.text, "m", m.seq, false, false, m.re); if (typeof Pwa !== "undefined") Pwa.notify("New message", peer.alias + " wrote to you."); if (saving && typeof Chats !== "undefined") Chats.append(chatId, false, m.text); }
    else if (m.t === "sent") { const d = log().querySelector('.m.me[data-id="' + m.id + '"]'); if (d) { d.dataset.seq = m.seq; delete d.dataset.id; if (typeof m.text === "string") { const t = d.querySelector(".t"); if (t && t.textContent !== m.text) { t.textContent = m.text; sys("Links and phone numbers are removed from messages."); } } } }
    else if (m.t === "heart") mark(m.seq, m.on)
    else if (m.t === "rose_sent") { roseMine = true; roseUI(); sys("You gave " + peer.alias + " a rose. If they give one back, you're linked."); }
    else if (m.t === "rose_in") { roseTheirs = true; roseUI(); sys(peer.alias + " gave you a rose. Give one back to link up."); }
    else if (m.t === "mutual") mutual(m.ticket, false)
    else if (m.t === "save_wait") { saveMine = true; saveUI(); sys("You asked to save this chat. Nothing is saved unless " + peer.alias + " agrees too.") }
    else if (m.t === "save_in") { saveTheirs = true; saveUI(); sys(peer.alias + " would like to save this chat on their device. Tap Allow saving if you're OK with that.") }
    else if (m.t === "save_on") { startSaving(); sys("You both agreed. This chat is now being saved on each of your devices only.") }
    else if (m.t === "save_off") { saving = false; saveMine = saveTheirs = false; saveUI(); sys("Saving stopped. What was already saved stays on each device until it's deleted.") }
    else if (m.t === "typing") { $("typing").hidden = false; clearTimeout(typHide); typHide = setTimeout(() => $("typing").hidden = true, 1800); }
    else if (m.t === "peer_left") finish(peer.alias + " left.");
    else if (m.t === "peer_offline") sys(peer.alias + " lost connection. Waiting a moment.");
    else if (m.t === "peer_online") sys(peer.alias + " is here.");
    else if (m.t === "ended") finish("This chat has ended.");
    else if (m.t === "slow") toast("Slow down a little.");
    else if (m.t === "full") toast("This chat reached its message limit.");
    else if (m.t === "purged") { log().querySelectorAll(".m").forEach((x) => x.remove()); finish("This conversation was deleted from the server and the chat ended."); }
  }
  function mutual(tk, quiet) { // both gave a rose: the room hands each of us the same signed proof, the social service makes the link
    if (linked) return; linked = true; roseMine = roseTheirs = true; roseUI();
    if (!quiet) sys("You both gave a rose. You're linked!"); if (typeof Social !== "undefined") Social.claim(tk);
  }
  function finish(text) {
    if (over) return; over = true; count(); SS.del("pl_room"); setInput(false); $("typing").hidden = true; sys(text);
    const bar = $("autobar"), txt = $("autotxt"), btn = $("autoBtn"), next = () => { clearTimeout(autoT); bar.hidden = true; if ($("s-chat").classList.contains("on")) go("s-wait"); };
    const idle = () => { clearTimeout(autoT); txt.textContent = "Chat over."; btn.textContent = "Find next"; btn.onclick = next; };
    bar.hidden = false;
    if (typeof Profile !== "undefined" && Profile.data.auto) { let n = 3; btn.textContent = "Stay here"; btn.onclick = idle; const tick = () => { if (n <= 0) return next(); txt.textContent = "Finding your next opposite in " + n + "..."; n--; autoT = setTimeout(tick, 1000); }; tick(); }
    else idle();
  }
  const sendRaw = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
  return {
    open, resume,
    send() { const t = $("msg").value.trim(); if (!t || over) return; if (!ws || ws.readyState !== 1) { toast("Not connected yet."); return; } const id = ++nid; const re = replyTo ? replyTo.seq : 0; sendRaw({ t: "msg", text: t.slice(0, 1000), id, re }); const d = line(t.slice(0, 1000), "m me", 0, false, false, re); d.dataset.id = id; if (saving && typeof Chats !== "undefined") Chats.append(chatId, true, t.slice(0, 1000)); replyTo = null; $("rbar").hidden = true; $("msg").value = ""; },
    save() {
      if (over) { toast("This chat already ended."); return; }
      if (saving) { sendRaw({ t: "save_off" }); return; }
      if (!saveMine) sendRaw({ t: "save_on" });
    },
    cancelReply() { replyTo = null; $("rbar").hidden = true; },
    rose() { if (!roseMine && !linked) sendRaw({ t: "rose" }); },
    typing() { const n = Date.now(); if (n - typT > 1500) { typT = n; sendRaw({ t: "typing" }); } },
    leave() { count(); dead = true; clearTimeout(autoT); const ab = $("autobar"); if (ab) ab.hidden = true; const w = ws; if (w && w.readyState === 0) w.addEventListener("open", () => { try { w.send(JSON.stringify({ t: "leave" })); w.close(); } catch {} }); /* still connecting: say goodbye the moment it opens */ else { sendRaw({ t: "leave" }); try { w && w.close(); } catch {} } ws = null; over = true; SS.del("pl_room"); },
    exit() { const r = recap(); this.leave(); if (r) showRecap(r); else go("s-home"); }, // Back button: a short recap, then home
    spark() { // puts a conversation starter in the box. It never sends it for you.
      if (over) return; const g = ["What's a small thing that annoys you way too much?", "What's a hot take you'd defend to the end?", "Best meal you've ever had?", "What's something everyone loves that you don't get?", "What would you do with a free Tuesday?"];
      const T = topics.length ? topics[(Math.random() * topics.length) | 0] : null, pool = T ? ['Defend this one: "' + T + '"', 'I think "' + T + '" is wrong. Convince me.', '"' + T + '": how strongly do you mean it, 1 to 10?'] : g;
      $("msg").value = pool[(Math.random() * pool.length) | 0]; $("msg").focus();
    },
    report(reason) { // the flag opens a reason sheet; picking a reason sends the report. '' = cancel.
      if (over) { toast("This chat already ended."); return; }
      if (reason === undefined) { $("rsheet").hidden = !$("rsheet").hidden; return; }
      $("rsheet").hidden = true; if (!reason) return;
      try { const k = JSON.parse(localStorage.getItem("pl_block") || "[]"); k.push(peer.pid); localStorage.setItem("pl_block", JSON.stringify([...new Set(k)].slice(-60))); } catch {}
      sendRaw({ t: "report", reason }); dead = true; try { ws && ws.close(); } catch {} ws = null; over = true; SS.del("pl_room"); toast("Reported and blocked. You won't be matched again."); go("s-wait");
    },
    purge() { // deletes the server copy for both people and ends the chat. Two taps.
      if (!wipeArmed) { wipeArmed = setTimeout(() => { wipeArmed = null; $("wipeT").textContent = "Wipe now"; }, 4000); $("wipeT").textContent = "Sure? Ends chat"; return; }
      clearTimeout(wipeArmed); wipeArmed = null; $("wipeT").textContent = "Wipe now"; sendRaw({ t: "purge" });
    },
  };
})();
