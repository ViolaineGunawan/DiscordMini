
/* ==========================================================
   Discord Mini — Admin Sign In

   PENTING: pengecekan login di browser TIDAK aman untuk produksi,
   karena semua kode di sini bisa dibaca siapa saja. Autentikasi yang
   sebenarnya harus dilakukan di server:
     1) isi API_URL dengan endpoint login kamu (POST JSON {username, password}),
     2) server membalas 200 jika benar / 401 jika salah dan mengatur cookie
        sesi (HttpOnly), lalu
     3) hapus DEMO di bawah.
   Sampai API_URL diisi, halaman ini memakai akun DEMO agar bisa dicoba.
   ========================================================== */

(() => {
  "use strict";

  const LOGIN_URL = API_BASE_URL + "/auth/login";
  const DASHBOARD_URL = "dashboard.html";
  const KEY = "discordmini:admin";
  const MAX_TRIES = 5;
  const LOCK_SECONDS = 30;

  const $ = (s) => document.querySelector(s);
  const card = $("#card"), form = $("#loginForm");
  const user = $("#user"), pass = $("#pass");
  const fUser = $("#fUser"), fPass = $("#fPass");
  const err = $("#lErr"), btn = $("#lBtn"), label = $("#lLabel");

  $("#totalOnline").textContent = formatNumber(ROOMS.reduce((s, r) => s + r.n, 0));

  // // Sudah masuk → langsung ke dashboard
  // try {
  //   if (sessionStorage.getItem(KEY)) {
  //     location.replace(DASHBOARD_URL);
  //     return;
  //   }
  // } catch (_) {}
// Sudah masuk → langsung ke dashboard
try {
  const s = JSON.parse(sessionStorage.getItem(KEY) || "null");
  if (s && s.token && s.expiresAt > Date.now()) {
    location.replace(DASHBOARD_URL);
    return;
  }
  sessionStorage.removeItem(KEY);
} catch (_) {}
  /* ---------- Toast ---------- */
  const toastEl = $("#toast");
  let toastTimer;

  function toast(t) {
    toastEl.textContent = t;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 3200);
  }

  /* ---------- Helpers ---------- */
  function setError(msg, which) {
    err.textContent = msg || "";
    fUser.classList.toggle("invalid", which === "user" || which === "both");
    fPass.classList.toggle("invalid", which === "pass" || which === "both");
    user.setAttribute("aria-invalid", String(which === "user" || which === "both"));
    pass.setAttribute("aria-invalid", String(which === "pass" || which === "both"));
  }

  function shake() {
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  }

  function busy(on, text) {
    btn.disabled = on;
    btn.classList.toggle("is-loading", on);
    label.textContent = text || "Sign In";
  }

  // Mengembalikan data login jika benar,
  // null jika salah, atau melempar error jika server bermasalah.
  async function authenticate(username, password) {
    // MODE PALSU: hanya untuk tes tampilan
    if (USE_MOCK) {
      await new Promise((r) => setTimeout(r, 600));

      if (username === "admin" && password === "admin123") {
        return {
          access_token: "mock-token",
          token_type: "bearer",
          expires_in: 3600,
          admin_id: 1,
          username: username
        };
      }

      return null;
    }

    // MODE ASLI: ke backend
    const res = await fetch(LOGIN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });

    if (res.ok) return await res.json();
    if (res.status === 401 || res.status === 403) return null;

    throw new Error("server");
  }

  /* ---------- Lock sementara setelah banyak gagal ---------- */
  let fails = 0;
  let lockTimer = 0;

  function lock() {
    let left = LOCK_SECONDS;
    busy(true);

    const tick = () => {
      if (left <= 0) {
        clearInterval(lockTimer);
        fails = 0;
        setError("");
        busy(false);
        return;
      }

      setError("Too many attempts. Try again in " + left + " seconds.");
      left--;
    };

    tick();
    lockTimer = setInterval(tick, 1000);
  }

  /* ---------- Events ---------- */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (btn.disabled) return;

    const u = user.value.trim();
    const p = pass.value;

    if (!u && !p) {
      setError("Please enter your username and password.", "both");
      shake();
      user.focus();
      return;
    }

    if (!u) {
      setError("Username is required.", "user");
      shake();
      user.focus();
      return;
    }

    if (!p) {
      setError("Password is required.", "pass");
      shake();
      pass.focus();
      return;
    }

    setError("");
    busy(true, "Loading..");

    let result = null;

    try {
      result = await authenticate(u, p);
    } catch (_) {
      busy(false);
      setError("Unable to connect to the server. Please try again later.");
      return;
    }

    if (result) {
      try {
        // sessionStorage.setItem(KEY, JSON.stringify({
        //   user: result.username,
        //   token: result.access_token,
        //   expiresAt: Date.now() + result.expires_in * 1000,
        //   at: Date.now()
        // }));
        sessionStorage.setItem(KEY, JSON.stringify({
  user: result.username,
  name: result.nama_admin || result.username,
  token: result.access_token,
  expiresAt: Date.now() + result.expires_in * 1000,
  at: Date.now()
}));
      } catch (_) {}

      busy(true, "Signing in..");
      location.href = DASHBOARD_URL;
      return;
    }

    // Pesan sengaja umum agar tidak membocorkan mana yang salah
    fails++;
    pass.value = "";
    shake();

    if (fails >= MAX_TRIES) {
      lock();
      return;
    }

    busy(false);
    setError(
      "Incorrect username or password. Attempt " + fails + " of " + MAX_TRIES + ".",
      "both"
    );
    pass.focus();
  });

  user.addEventListener("input", () => {
    if (err.textContent && !btn.disabled) setError("");
  });

  pass.addEventListener("input", () => {
    if (err.textContent && !btn.disabled) setError("");
  });

  // Tampilkan / sembunyikan password
  $("#eye").addEventListener("click", () => {
    const show = pass.type === "password";
    pass.type = show ? "text" : "password";

    $("#eye").setAttribute("aria-label", show ? "Hide password" : "Show password");
    $(".e-show").hidden = show;
    $(".e-hide").hidden = !show;
    pass.focus();
  });

  // Peringatan Caps Lock
  const caps = $("#caps");

  const capsCheck = (e) => {
    caps.hidden = !(e.getModifierState && e.getModifierState("CapsLock"));
  };

  pass.addEventListener("keydown", capsCheck);
  pass.addEventListener("keyup", capsCheck);
  pass.addEventListener("blur", () => {
    caps.hidden = true;
  });

  // Pulihkan tombol jika halaman kembali dari browser cache
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) busy(false);
  });

  user.focus();
})();
