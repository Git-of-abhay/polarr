// Stats module: a private counter and streak. Lives only in this browser; nothing is sent anywhere.
const Stats = (() => {
  const KEY = "pl_stats", day = (d = new Date()) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const prev = (s) => { const [y, m, d] = s.split("-").map(Number); return day(new Date(y, m - 1, d - 1)); };
  const get = () => { try { return { chats: 0, streak: 0, best: 0, last: "", ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { chats: 0, streak: 0, best: 0, last: "" }; } };
  const put = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
  const current = (s) => (s.last === day() || s.last === prev(day()) ? s.streak : 0); // a streak lapses if you skip a whole day
  function record() { // called once per real conversation
    const s = get(), t = day();
    if (s.last !== t) { s.streak = s.last === prev(t) ? s.streak + 1 : 1; s.last = t; }
    s.chats++; s.best = Math.max(s.best, s.streak); put(s); render();
  }
  function render() {
    const s = get(), set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
    set("stChats", s.chats); set("stStreak", current(s) + (current(s) === 1 ? " day" : " days")); set("stBest", s.best + (s.best === 1 ? " day" : " days"));
  }
  document.addEventListener("screen", (e) => { if (e.detail === "s-home") render(); });
  render();
  return { record, render };
})();
