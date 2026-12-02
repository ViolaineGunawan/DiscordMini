
/* ==========================================================
   Discord Mini — Home Client + Join Room Popup
   Room data is loaded from rooms.js.
   Online counts are simulated until connected to WebSocket.
   ========================================================== */

// After submitting a username, users are redirected to the room chat.
const ROOM_URL = "pages/room.html?id=";

// Username & room session storage:
// localStorage["discordmini:username"]
// sessionStorage["discordmini:session"]
const KEY_NAME = "discordmini:username";
const KEY_SESSION = "discordmini:session";

/* ---------- Elements ---------- */
const $ = (s) => document.querySelector(s);

const list = $("#rooms");
const input = $("#q");
const clearBtn = $(".clear");
const searchBox = $(".search");
const countEl = $("#count");
const totalEl = $("#totalOnline");
const emptyEl = $("#empty");
const emptyQ = $("#emptyQ");

// Popup
const modal = $("#joinModal");
const dialog = modal.querySelector(".dialog");
const form = $("#joinForm");
const uField = $("#uField");
const uInput = $("#username");
const uCount = $("#uCount");
const uErr = $("#uErr");
const submitBtn = $("#submitBtn");
const submitLabel = $("#submitLabel");

let refs = new Map();
const fmt = formatNumber;

/* ---------- Helpers ---------- */

function el(tag, cls, text) {
  const node = document.createElement(tag);

  if (cls) node.className = cls;
  if (text != null) node.textContent = text;

  return node;
}

// Highlight keywords without innerHTML.
function highlight(text, q) {
  const frag = document.createDocumentFragment();

  if (!q) {
    frag.append(text);
    return frag;
  }

  const lower = text.toLowerCase();
  const needle = q.toLowerCase();

  let i = 0;

  while (true) {
    const at = lower.indexOf(needle, i);

    if (at === -1) {
      frag.append(text.slice(i));
      break;
    }

    if (at > i) {
      frag.append(text.slice(i, at));
    }

    frag.append(
      el("mark", null, text.slice(at, at + needle.length))
    );

    i = at + needle.length;
  }

  return frag;
}

function store(kind, key, value) {
  try {
    (kind === "local" ? localStorage : sessionStorage)
      .setItem(key, value);
  } catch (_) {
    // Storage unavailable.
  }
}

function read(kind, key) {
  try {
    return (kind === "local" ? localStorage : sessionStorage)
      .getItem(key);
  } catch (_) {
    return null;
  }
}

/* ---------- Room list ---------- */

function buildRoom(r, i, q, animate) {
  const li = el(
    "li",
    "room glass" + (animate ? " rise" : "")
  );

  li.style.setProperty("--i", i);

  // Room thumbnail
  const thumb = el("div", "thumb");
  thumb.setAttribute("aria-hidden", "true");
  fillThumb(thumb, r);

  // Room information
  const info = el("div", "info");

  const h3 = el("h3");
  h3.append(highlight(r.name, q));
  info.append(h3);

  // Room description
  if (r.desc) {
    info.append(el("p", "desc", r.desc));
  }

  // Online badge
  const online = el("p", "online-badge");
  const dot = el("i", "pulse");

  dot.setAttribute("aria-hidden", "true");

  const count = el("b", null, fmt(r.n));

  online.append(
    dot,
    count,
    el("span", "lbl", " online")
  );

  // Join button
  const btn = el("button", "btn-join", "Join");

  btn.type = "button";
  btn.setAttribute("aria-label", "Join " + r.name);
  btn.setAttribute("aria-haspopup", "dialog");

  btn.addEventListener("click", () => openJoin(r, btn));

  li.append(thumb, info, online, btn);

  refs.set(r.id, { count });

  return li;
}

function render(animate = false) {
  const q = input.value.trim();

  // Only display active rooms.
  const visible = ROOMS.filter(
    (r) => r.active !== false
  );

  const items = q
    ? visible.filter((r) =>
        r.name.toLowerCase().includes(q.toLowerCase())
      )
    : visible;

  refs = new Map();

  list.replaceChildren(
    ...items.map((r, i) => buildRoom(r, i, q, animate))
  );

  const none = items.length === 0;

  emptyEl.hidden = !none;
  list.hidden = none;

  if (none) {
    emptyQ.textContent = "“" + q + "”";
  }

  countEl.textContent =
    items.length + (items.length === 1 ? " room" : " rooms");

  clearBtn.hidden = !input.value;

  searchBox.classList.toggle(
    "has-value",
    !!input.value
  );
}


/* ---------- Online counts ---------- */

function updateCounts() {
  let total = 0;

  for (const r of ROOMS) {
    if (r.active !== false) {
      total += Math.max(0, Number(r.n) || 0);
    }
  }

  totalEl.textContent = fmt(total);

  for (const r of ROOMS) {
    const ref = refs.get(r.id);

    if (ref) {
      ref.count.textContent = fmt(r.n);
    }
  }

  if (activeRoom) {
    $("#dOnline").textContent = fmt(activeRoom.n);
  }
}

/* ---------- Refresh online counts ---------- */

let refreshingRooms = false;

async function refreshOnlineCounts() {
  if (refreshingRooms || document.visibilityState === "hidden") {
    return;
  }

  refreshingRooms = true;

  try {
    const previousRooms = new Map(
      ROOMS.map(r => [String(r.id), r])
    );

    await loadRoomsFromApi();

    // Pertahankan referensi room agar popup tidak kehilangan data.
    if (activeRoom) {
      activeRoom = ROOMS.find(
        r => String(r.id) === String(activeRoom.id)
      ) || null;
    }

    render(false);
    updateCounts();
  } catch (err) {
    console.warn("Online count refresh failed:", err);
  } finally {
    refreshingRooms = false;
  }
}

// Refresh setiap 3 detik.
const onlineRefreshTimer = setInterval(
  refreshOnlineCounts,
  3000
);

// Refresh saat pengguna kembali membuka tab.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshOnlineCounts();
  }
});




/* ==========================================================
   Join popup
   ========================================================== */

let activeRoom = null;
let lastFocus = null;
let sending = false;

function setError(msg) {
  uErr.textContent = msg;

  uField.classList.toggle("invalid", !!msg);

  uInput.setAttribute(
    "aria-invalid",
    msg ? "true" : "false"
  );
}

function setBackgroundInert(on) {
  document.querySelectorAll(".wrap, .site-footer")
    .forEach((n) => {
      n.inert = on;
    });
}

function resetSubmit() {
  sending = false;

  submitBtn.classList.remove("is-loading");
  submitBtn.disabled = false;

  submitLabel.textContent = "Join room";
}

function openJoin(room, trigger) {
  activeRoom = room;
  lastFocus = trigger;

  // Room information
  fillThumb($("#dThumb"), room);

  $("#dRoom").textContent = room.name;
  $("#dOnline").textContent = fmt(room.n);

  // Reset popup
  resetSubmit();
  setError("");

  uInput.value = read("local", KEY_NAME) || "";

  uCount.textContent = uInput.value.length + "/20";

  modal.inert = false;

  modal.setAttribute("aria-hidden", "false");
  modal.classList.add("open");

  document.documentElement.classList.add("modal-open");

  setBackgroundInert(true);

  requestAnimationFrame(() => {
    uInput.focus();
    uInput.select();
  });
}

function closeJoin() {
  if (!modal.classList.contains("open")) return;

  modal.classList.remove("open");

  modal.setAttribute("aria-hidden", "true");
  modal.inert = true;

  document.documentElement.classList.remove("modal-open");

  setBackgroundInert(false);

  activeRoom = null;

  if (lastFocus && document.contains(lastFocus)) {
    lastFocus.focus();
  }
}

/* ---------- Join submission ---------- */

// FIX: Do not call DiscordApi.checkJoin() here.
// Joining is handled only by room.js through WebSocket.

form.addEventListener("submit", (e) => {
  e.preventDefault();

  if (sending || !activeRoom) return;

  const name = uInput.value.trim();

  // Validate username locally.
  const err = validateUsername(name);

  if (err) {
    setError(err);

    dialog.classList.remove("shake");

    void dialog.offsetWidth;

    dialog.classList.add("shake");

    uInput.focus();

    return;
  }

  setError("");

  sending = true;

  submitBtn.disabled = true;
  submitBtn.classList.add("is-loading");

  submitLabel.textContent = "Entering room";

  // Save selected room before redirect.
  const room = activeRoom;

  // Save username.
  store("local", KEY_NAME, name);

  // Save session information.
  store(
    "session",
    KEY_SESSION,
    JSON.stringify({
      room: room.id,
      username: name
    })
  );

  // Redirect directly to room page.
  // room.js will perform the actual WebSocket join
  // and handle server-side validation errors.
  location.href =
    ROOM_URL +
    encodeURIComponent(room.id) +
    "&u=" +
    encodeURIComponent(name);
});

/* ---------- Username input ---------- */

uInput.addEventListener("input", () => {
  uCount.textContent = uInput.value.length + "/20";

  if (uErr.textContent) {
    setError("");
  }
});

/* ---------- Popup events ---------- */

// Close: X button, dark background, Escape.
modal.addEventListener("click", (e) => {
  if (
    e.target === modal ||
    e.target.closest("[data-close]")
  ) {
    closeJoin();
  }
});

// Focus trap.
document.addEventListener("keydown", (e) => {
  if (!modal.classList.contains("open")) return;

  if (e.key === "Escape") {
    closeJoin();
    return;
  }

  if (e.key !== "Tab") return;

  const items = [
    ...dialog.querySelectorAll("button, input, a[href]")
  ].filter(
    (n) => n.offsetParent !== null && !n.disabled
  );

  if (!items.length) return;

  const first = items[0];
  const last = items[items.length - 1];

  if (
    e.shiftKey &&
    (
      document.activeElement === first ||
      !dialog.contains(document.activeElement)
    )
  ) {
    e.preventDefault();
    last.focus();

  } else if (
    !e.shiftKey &&
    (
      document.activeElement === last ||
      !dialog.contains(document.activeElement)
    )
  ) {
    e.preventDefault();
    first.focus();
  }
});

// Restore popup state when returning from room.
window.addEventListener("pageshow", (e) => {
  if (e.persisted) {
    resetSubmit();
    closeJoin();
  }
});

/* ---------- Search events ---------- */

input.addEventListener("input", () => {
  render(false);
});

input.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && input.value) {
    input.value = "";
    render(false);
  }
});

function clearSearch() {
  input.value = "";

  render(false);

  input.focus();
}

clearBtn.addEventListener("click", clearSearch);

$("#emptyClear").addEventListener(
  "click",
  clearSearch
);

document.addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    !modal.classList.contains("open") &&
    document.activeElement !== input &&
    !e.metaKey &&
    !e.ctrlKey
  ) {
    e.preventDefault();
    input.focus();
  }
});

/* ---------- Soft parallax ---------- */

let ticking = false;

window.addEventListener(
  "scroll",
  () => {
    if (ticking) return;

    ticking = true;

    requestAnimationFrame(() => {
      document.documentElement.style.setProperty(
        "--sy",
        window.scrollY
      );

      ticking = false;
    });
  },
  { passive: true }
);

/* ---------- Join error from room page ---------- */

function showJoinError() {
  const p = new URLSearchParams(location.search);

  const code = p.get("join_error");

  if (!code) return;

  const room = getRoom(p.get("room"));

  history.replaceState(
    null,
    "",
    location.pathname
  );

  if (!room) return;

  const btn = [
    ...document.querySelectorAll(".btn-join")
  ].find(
    (b) =>
      b.getAttribute("aria-label") ===
      "Join " + room.name
  ) || null;

  openJoin(room, btn);

  setError(DiscordApi.errorMessage(code));

  dialog.classList.remove("shake");

  void dialog.offsetWidth;

  dialog.classList.add("shake");
}

/* ---------- Init ---------- */

$("#year").textContent = new Date().getFullYear();

(async () => {
  countEl.textContent = "Loading rooms…";

  try {
    await loadRoomsFromApi();

  } catch (err) {
    console.error("Failed to load rooms:", err);

    list.replaceChildren();

    countEl.textContent =
      "Could not load rooms. Please try again later.";

    return;
  }

  render(true);

  updateCounts();

  showJoinError();
})();
