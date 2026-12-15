// Auth module: talks only to the auth service. If it is down, the app still works as an offline guest.
const Auth = (() => {
  const API = /^(localhost|127\.)/.test(location.hostname) ? "http://localhost:8801" : "https://polarr-auth.abcodeforces.workers.dev";
  const $ = (id) => document.getElementById(id);
  let me = null;
  const store = { get: () => { try { return localStorage.getItem("pl_token"); } catch { return null; } }, set: (t) => { try { localStorage.setItem("pl_token", t); } catch {} }, clear: () => { try { localStorage.removeItem("pl_token"); } catch {} } };

  async function call(path, body, tok) {
    const r = await fetch(API + path, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Something went wrong."); return j;
  }
  function show(u) { me = u; const n = u.username || u.label || "guest"; if ($("tag")) $("tag").textContent = n; if ($("gl")) $("gl").textContent = n; typeof Profile !== "undefined" && Profile.load(); }
  const loginMode = () => $("mode").children[1].getAttribute("aria-pressed") === "true";

  return {
    get me() { return me; },
    async guest() {
      try { const have = store.get(), j = await call("/guest", { cf: have ? undefined : await Human.token() }, have); store.set(j.token); show(j); }
      catch (x) { if (x.message !== "Failed to fetch") { toast(x.message); return; } /* the service answered with a real reason (human check, too many guests): say it */ show({ label: "guest_offline" }); toast("Auth is offline. Continuing as a local guest."); }
      go("s-pref");
    },
    async submit() {
      const u = $("au").value.trim(), p = $("ap").value, e = $("aerr"); e.textContent = ""; $("asub").disabled = true;
      try {
        const j = loginMode() ? await call("/login", { username: u, password: p }) : await call("/signup", { username: u, password: p, cf: store.get() ? undefined : await Human.token() }, store.get());
        store.set(j.token); show(j);
        if (j.recoveryCode) { $("rcode").textContent = j.recoveryCode; $("rc").hidden = false; $("acc-form").hidden = true; }
        else { if (typeof Profile !== "undefined") await Profile.load(); go(typeof Profile !== "undefined" && Profile.ready ? "s-home" : "s-pref"); }
      } catch (x) { e.textContent = x.message === "Failed to fetch" ? "Can't reach the sign-in service. Try again, or continue as a guest." : x.message; }
      $("asub").disabled = false;
    },
    recoveryDone() { $("rc").hidden = true; $("acc-form").hidden = false; go("s-pref"); },
    async restore() {
      const t = store.get(); if (!t) return;
      try { const j = await call("/me", undefined, t); if (typeof Chat !== "undefined" && Chat.resume()) { show(j.kind === "user" ? j : { label: "guest_" + j.id.slice(2, 6) }); return; } show(j.kind === "user" ? j : { label: "guest_" + j.id.slice(2, 6) }); go("s-home"); } catch (x) { if (/Not signed|Unknown/.test(x.message)) store.clear(); }
    },
    logout() { store.clear(); try { localStorage.removeItem("pl_profile"); localStorage.removeItem("pl_avoid"); } catch {} me = null; location.reload(); },
  };
})();
Auth.restore();
