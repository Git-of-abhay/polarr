// PWA module: install prompt, offline notice, and in-page alerts. There is no push server, so alerts only fire while the app is open in a tab or window.
const Pwa = (() => {
  const $ = (id) => document.getElementById(id);
  let deferred = null;
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; if ($("installBtn")) $("installBtn").hidden = false; });
  window.addEventListener("appinstalled", () => { deferred = null; if ($("installBtn")) $("installBtn").hidden = true; toast("Installed. Find Polarr on your home screen."); });
  window.addEventListener("offline", () => toast("You're offline. Chat needs a connection."));
  window.addEventListener("online", () => toast("Back online."));
  const supported = () => "Notification" in window;
  function renderAlerts() { const b = $("alertBtn"); if (!b) return; b.hidden = !supported(); b.setAttribute("aria-pressed", String(supported() && Notification.permission === "granted" && localStorage.getItem("pl_alerts") === "1")); }
  async function toggleAlerts() {
    if (!supported()) return;
    if (localStorage.getItem("pl_alerts") === "1") { localStorage.setItem("pl_alerts", "0"); renderAlerts(); toast("Alerts off."); return; }
    const p = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (p === "granted") { localStorage.setItem("pl_alerts", "1"); toast("Alerts on while Polarr is open."); } else toast("Your browser blocked notifications.");
    renderAlerts();
  }
  function notify(title, body) { // only when the tab is in the background and alerts are on
    if (!supported() || Notification.permission !== "granted" || localStorage.getItem("pl_alerts") !== "1" || !document.hidden) return;
    try { new Notification(title, { body, icon: "assets/icon-192.png", tag: "polarr" }); } catch {}
  }
  document.addEventListener("screen", (e) => { if (e.detail === "s-home") renderAlerts(); });
  renderAlerts();
  return { install() { if (deferred) { deferred.prompt(); deferred = null; $("installBtn").hidden = true; } }, toggleAlerts, notify };
})();
