// Profile module: preferences + 10 swipes. Saved locally always; synced to the profile service when signed in.
const Profile = (() => {
  const API = /^(localhost|127\.)/.test(location.hostname) ? "http://localhost:8802" : "https://polarr-profile.abcodeforces.workers.dev";
  const KEY = "pl_profile", G = { Man: "m", Woman: "f", Skip: "" }, W = { Women: "f", Men: "m", Anyone: "any" }, M = { Mild: "mild", Strong: "strong", Exact: "exact" };
  const NAME = { m: "Men", f: "Women", any: "Anyone" }, MNAME = { mild: "Mild", strong: "Strong", exact: "Exact" };
  const PK = { Core: "core", "Food fights": "food", "Life choices": "life", "Pop and play": "fun" };
  const LANG = { any: "Any language", en: "English", hi: "Hindi", bn: "Bengali", ta: "Tamil", te: "Telugu", mr: "Marathi", ur: "Urdu", es: "Spanish", fr: "French", de: "German", pt: "Portuguese", ar: "Arabic", ru: "Russian", ja: "Japanese", zh: "Chinese", id: "Indonesian", tr: "Turkish" };
  let p = { v: 2, me: "", want: "any", mode: "exact", sets: {}, pack: "core", lang: [], near: false, swipes: null, auto: true }, tmp = [];
  try { Object.assign(p, JSON.parse(localStorage.getItem(KEY) || "{}")); } catch {}
  if (!p.autoNext) { p.autoNext = 1; p.auto = true; } // auto-next became the default; applies once, then your choice sticks
  if (!p.sets) p.sets = {}; if (Array.isArray(p.swipes) && p.swipes.length === 10 && !p.sets.core) p.sets.core = p.swipes; // saved before packs existed
  if (!PK_OK(p.pack)) p.pack = "core"; if (!Array.isArray(p.lang)) p.lang = [];
  function PK_OK(x) { return ["core", "food", "life", "fun"].includes(x); }
  const mirror = () => { p.swipes = p.sets[p.pack] || null; }; mirror(); // match.js reads swipes: always the active pack's
  const tok = () => { try { return localStorage.getItem("pl_token"); } catch { return null; } };
  const persist = () => { mirror(); try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} };
  const seg = (label) => document.querySelector('.seg[aria-label="' + label + '"]');
  const pick = (label, map) => { const b = [...seg(label).children].find((x) => x.getAttribute("aria-pressed") === "true"); return map[b.textContent.trim()]; };
  const press = (label, map, val) => [...seg(label).children].forEach((b) => b.setAttribute("aria-pressed", map[b.textContent.trim()] === val));

  async function push() {
    const t = tok(); if (!t) return;
    try { await fetch(API + "/profile", { method: "PUT", headers: { "content-type": "application/json", authorization: "Bearer " + t }, body: JSON.stringify(p) }); } catch {}
  }
  const api = {
    get data() { return p; },
    get ready() { return Array.isArray(p.sets[p.pack]) && p.sets[p.pack].length === 10; },
    readPrefs() {
      p.me = pick("I am", G); p.want = pick("I want to meet", W); p.mode = pick("How opposite", M); p.pack = pick("Hot takes pack", PK) || "core";
      const l1 = document.getElementById("lang1").value, l2 = document.getElementById("lang2").value; p.lang = [...new Set([l1, l2].filter((x) => x && x !== "any"))];
      p.near = !!document.getElementById("near").checked; persist(); push(); api.prefButtons();
    },
    prefButtons() { // "Your hot takes" the first time for a pack, "Save and continue" once it already has takes
      const t = document.getElementById("prefGoT"), r = document.getElementById("redoBtn"); if (!t) return;
      t.textContent = api.ready ? "Save and continue" : "Your hot takes"; r.hidden = !api.ready;
    },
    swipe(i, r) { tmp[i] = r === "h" ? -1 : r === "m" ? 0 : 1; },
    finish() { if (tmp.length === 10 && tmp.every((x) => x !== undefined)) { p.sets[p.pack] = tmp.slice(); tmp = []; persist(); push(); } },
    setAuto(v) { p.auto = !!v; persist(); push(); },
    applyToForm() {
      press("I am", G, p.me); press("I want to meet", W, p.want); press("How opposite", M, p.mode); press("Hot takes pack", PK, p.pack);
      for (const id of ["lang1", "lang2"]) { const e = document.getElementById(id); if (!e.options.length) for (const [k, v] of Object.entries(LANG)) e.add(new Option(v, k)); }
      document.getElementById("lang1").value = p.lang[0] || "any"; document.getElementById("lang2").value = p.lang[1] || "any"; document.getElementById("near").checked = !!p.near; api.prefButtons();
      document.querySelectorAll('.seg[aria-label="Hot takes pack"] button').forEach((b) => { b.onclick = () => { p.pack = PK[b.textContent.trim()]; persist(); api.prefButtons(); }; }); // switching pack updates the button right away
    },
    render() {
      const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
      set("dMeet", NAME[p.want] || "Anyone"); set("dPack", (Object.entries(PK).find(([, v]) => v === p.pack) || ["Core"])[0]); set("dOpp", MNAME[p.mode] || "Exact"); set("dTakes", api.ready ? "10 saved" : "Not yet");
      const a = document.getElementById("auto"); if (a) a.checked = !!p.auto;
    },
    async load() { // pull the saved profile after sign-in; server copy fills gaps, local edits win
      const t = tok(); if (!t) return;
      try {
        const r = await fetch(API + "/profile", { headers: { authorization: "Bearer " + t } }); if (!r.ok) return;
        const s = (await r.json()).profile; if (!s) return;
        if (s.sets && Object.keys(s.sets).length) { p = { ...p, ...s, sets: { ...s.sets, ...p.sets } }; } if (api.ready && !(s.sets && s.sets[p.pack])) push();
        persist(); api.render();
      } catch {}
    },
  };
  document.addEventListener("screen", (e) => { if (e.detail === "s-pref") api.applyToForm(); if (e.detail === "s-home") api.render(); });
  api.render(); api.load();
  return api;
})();
