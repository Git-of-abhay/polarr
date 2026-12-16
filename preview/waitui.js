// Wait module: the searching screen. Rotating status lines, search stages, tips, and one of your own takes to defend.
// Pure display: it never talks to a server. Match decides who you meet; this only keeps you company while it looks.
const Wait = (() => {
  const $ = (id) => document.getElementById(id);
  const SAY = [
    ["Looking for someone who disagrees with you most.", "Checking who hates your favourite things.", "Sharpening your hot takes.", "Hunting your exact opposite."],
    ["Widening the search a little.", "Nobody perfect yet. Looking wider.", "Still hunting. Opposites can be shy."],
    ["Taking the closest opposite available.", "Quiet right now. Still looking.", "Hang tight. Somebody will disagree with you soon."],
  ];
  const TIPS = [
    "Disagree out loud. That is the whole point. Just keep it kind.",
    "Ask why they think that. The best chats start with \"wait, really?\"",
    "Tap the heart on a message you liked. They will see it.",
    "Want to talk again? Give a rose. If they give one back, you are linked.",
    "Stuck? Tap Spark for an opener built from your real disagreements.",
    "Chats are deleted from our server 5 minutes after they end. Saving needs both of you to say yes.",
    "Someone rude? Report takes two taps, and they are blocked for you for good.",
    "Your username is never shown in chat. You are a random alias every time.",
    "Phone numbers and links are stripped from messages. That keeps everyone safe.",
    "Nobody around? After 15 seconds you can loosen your filters, or come back later.",
  ];
  let t0 = 0, timer = null, sayAt = -99, tipAt = -99, lastSay = "", lastTip = -1, defAt = -99, lastDef = -1, stage = -1;
  const pick = (arr, last) => { let i; do { i = Math.random() * arr.length | 0; } while (arr.length > 1 && i === last); return i; };
  const mmss = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  function swap(el, text) { if (!el) return; if (matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = text; return; } el.classList.add("out"); setTimeout(() => { el.textContent = text; el.classList.remove("out"); }, 300); }
  function strongTakes() { // the takes you felt strongly about, from your own swipes
    try { const d = Profile.data, sw = d.swipes, list = PACKS[d.pack].takes; if (!Array.isArray(sw)) return []; return sw.map((v, i) => ({ v, t: list[i] })).filter((x) => x.v !== 0 && x.t); } catch { return []; }
  }
  function render() {
    const s = Math.floor((Date.now() - t0) / 1000), st = s < 6 ? 0 : s < 15 ? 1 : 2;
    $("wtime").textContent = mmss(s);
    if (st !== stage) { stage = st; sayAt = -99; [...$("wstg").children].forEach((e, k) => { e.className = k < st ? "done" : k === st ? "now" : ""; }); }
    if (s - sayAt >= 4) { sayAt = s; const L = SAY[st]; let t; do { t = L[Math.random() * L.length | 0]; } while (L.length > 1 && t === lastSay); lastSay = t; swap($("wst"), t); }
    if (s - tipAt >= 8) { tipAt = s; lastTip = pick(TIPS, lastTip); swap($("wtip"), TIPS[lastTip]); }
    if (s - defAt >= 10) { defAt = s; const T = strongTakes(), box = $("wdef"); box.hidden = !T.length; if (T.length) { lastDef = pick(T, lastDef); const x = T[lastDef]; swap($("wdt"), (x.v > 0 ? "You love: " : "You hate: ") + "\"" + x.t + "\""); } }
  }
  function begin() { end(); t0 = Date.now(); stage = -1; sayAt = tipAt = defAt = -99; lastSay = ""; render(); timer = setInterval(render, 1000); }
  function end() { clearInterval(timer); timer = null; }
  document.addEventListener("screen", (e) => { if (e.detail === "s-wait") begin(); else end(); });
  return { reset: () => { stage = -1; sayAt = -99; t0 = Date.now(); render(); } }; // called when filters are loosened: the stages start over
})();
