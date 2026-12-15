// Human module: Cloudflare Turnstile, loaded only when a site key is set and only when a check is actually needed.
// If the key is empty, or the script is blocked, token() returns null and the server decides whether that is allowed.
const Human = (() => {
  const key = (window.POLARR_CFG || {}).turnstile || "";
  let loading = null;
  const load = () => loading || (loading = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; s.async = true; s.onload = res; s.onerror = () => rej(new Error("blocked"));
    document.head.appendChild(s); setTimeout(() => rej(new Error("timeout")), 8000);
  }));
  async function token() {
    if (!key) return null;
    try { await load(); } catch { return null; }
    return new Promise((res) => {
      const box = document.getElementById("cfbox"); box.textContent = ""; box.hidden = false;
      const done = (t) => { box.hidden = true; res(t); };
      try { window.turnstile.render(box, { sitekey: key, appearance: "interaction-only", callback: done, "error-callback": () => done(null), "timeout-callback": () => done(null), "before-interactive-callback": () => { if (typeof toast === "function") toast("Tick the box to show you are human."); } }); } catch { done(null); }
      setTimeout(() => done(null), 90000); // long enough for a person to find and tick the box
    });
  }
  return { token, get enabled() { return !!key; } };
})();
