// rooms.js
/* ==========================================================
   Discord Mini — shared room data
   Used by index.html, room.html, call.html, and dashboard.html.

   Room data can be loaded from localStorage or the backend.
   ========================================================== */

const ROOMS = [
  { id: "general-lounge", name: "General Lounge", g: ["#cfe6ff", "#e3d4ff"], n: 142 },
  { id: "gaming-night", name: "Gaming Night", g: ["#d8c8ff", "#ffd3e6"], n: 98 },
  { id: "music-corner", name: "Music Corner", g: ["#ffd3e6", "#ffe6c9"], n: 76 },
  { id: "study-hall", name: "Study Hall", g: ["#c9f3e4", "#cfe6ff"], n: 64 },
  { id: "dev-talk", name: "Dev Talk", g: ["#cfe6ff", "#c9f3e4"], n: 57 },
  { id: "anime-club", name: "Anime Club", g: ["#ffd3e6", "#d8c8ff"], n: 88 },
  { id: "art-design", name: "Art & Design", g: ["#e3d4ff", "#c9f3e4"], n: 41 },
  { id: "movie-club", name: "Movie Club", g: ["#ffe6c9", "#ffd3e6"], n: 52 },
  { id: "fitness-crew", name: "Fitness Crew", g: ["#c9f3e4", "#fff1c9"], n: 33 },
  { id: "language-swap", name: "Language Exchange", g: ["#cfe6ff", "#d8c8ff"], n: 47 },
  { id: "photo-walk", name: "Photo Walk", g: ["#e3d4ff", "#cfe6ff"], n: 29 },
  { id: "late-night", name: "Late Night Talks", g: ["#d8c8ff", "#cfe6ff"], n: 71 },
].map((r) => ({
  ...r,
  photo: r.photo || "https://picsum.photos/seed/dm-" + r.id + "/240/240",
}));

function getRoom(id) {
  return ROOMS.find((r) => r.id === id) || null;
}

function formatNumber(n) {
  return n.toLocaleString("en-US");
}

/* ==========================================================
   Room thumbnail
   ========================================================== */

const ICON_GROUP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16.3 14.1c.5-.1.9-.1 1.2-.1 2.5 0 4.5 2 4.5 5"/></svg>';

function fillThumb(box, room) {
  box.style.setProperty("--g1", room.g[0]);
  box.style.setProperty("--g2", room.g[1]);

  const fallback = () => {
    const s = document.createElement("span");
    s.className = "initial";
    s.innerHTML = ICON_GROUP;
    box.replaceChildren(s);
  };

  if (!room.photo) {
    fallback();
    return;
  }

  const img = new Image();
  img.alt = "";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", fallback, { once: true });
  img.src = room.photo;
  box.replaceChildren(img);
}

/* ==========================================================
   Username validation
   Used by Join popup and room page.
   ========================================================== */

const NAME_RE = /^[\p{L}\p{N}._-]+$/u;

function validateUsername(v) {
  if (!v) return "Username cannot be empty.";
  if (/\s/.test(v)) return "Username cannot contain spaces.";
  if (v.length < 3) return "Username must be at least 3 characters.";
  if (v.length > 20) return "Username cannot exceed 20 characters.";

  if (!NAME_RE.test(v)) {
    return "Only letters, numbers, periods, underscores, and hyphens are allowed.";
  }

  return "";
}

/* ==========================================================
   Sample users
   Used for simulated calls.
   ========================================================== */

const SAMPLE_USERS = [
  "mira_",
  "dimas.k",
  "luna-s",
  "rafi_ap",
  "bima_w",
  "citra.n",
];

/* ==========================================================
   Avatar initials and colors
   Used by call page.
   ========================================================== */

const AVATAR_PAIRS = [
  ["#cfe6ff", "#e3d4ff"],
  ["#ffd3e6", "#ffe6c9"],
  ["#c9f3e4", "#cfe6ff"],
  ["#e3d4ff", "#ffd3e6"],
  ["#ffe6c9", "#c9f3e4"],
  ["#d8c8ff", "#cfe6ff"],
];

function avatarPair(n) {
  let h = 0;

  for (const c of n) {
    h = (h * 31 + c.codePointAt(0)) >>> 0;
  }

  return AVATAR_PAIRS[h % AVATAR_PAIRS.length];
}

function initialsOf(n) {
  const parts = n.split(/[._-]+/).filter(Boolean);
  const first = (s) => [...s][0] || "";

  const out = parts.length >= 2
    ? first(parts[0]) + first(parts[1])
    : [...n].slice(0, 2).join("");

  return out.toUpperCase();
}

/* ==========================================================
   Saved room data
   Admin-managed rooms are stored in localStorage.

   Data is shared between landing page, room chat,
   call page, and dashboard.

   When backend is ready, replace localStorage
   with server-managed room data.
   ========================================================== */

const ROOMS_KEY = "discordmini:rooms";

(function loadSavedRooms() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOMS_KEY) || "null");
    if (!Array.isArray(saved)) return;

    const names = (a) => (
      Array.isArray(a)
        ? a.filter((x) => typeof x === "string" && !validateUsername(x)).slice(0, 200)
        : undefined
    );

    const ts = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
    const out = [];

    for (const r of saved) {
      if (!r || typeof r.id !== "string" || !/^[a-z0-9-]{1,60}$/.test(r.id)) {
        continue;
      }

      if (typeof r.name !== "string" || !r.name.trim()) {
        continue;
      }

      const okPhoto =
        typeof r.photo === "string" &&
        (
          /^https?:\/\//.test(r.photo) ||
          /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(r.photo)
        );

      const okG =
        Array.isArray(r.g) &&
        r.g.length === 2 &&
        r.g.every((c) => /^#[0-9a-f]{6}$/i.test(c));

      out.push({
        id: r.id,
        name: r.name.trim().slice(0, 40),
        desc: typeof r.desc === "string" ? r.desc.trim().slice(0, 200) : "",
        active: r.active !== false,
        createdAt: ts(r.createdAt),
        updatedAt: ts(r.updatedAt),
        updatedBy: typeof r.updatedBy === "string" ? r.updatedBy.slice(0, 40) : "",
        g: okG ? r.g : ["#cfe6ff", "#e3d4ff"],
        n: Number.isFinite(r.n) ? Math.max(0, Math.floor(r.n)) : 0,
        photo: r.photo === ""
          ? ""
          : (okPhoto ? r.photo : "https://picsum.photos/seed/dm-" + r.id + "/240/240"),
      });
    }

    ROOMS.splice(0, ROOMS.length, ...out);
  } catch (_) {
    /* Corrupted data or blocked storage:
       keep the default room data. */
  }
})();

/* ==========================================================
   Load rooms from backend
   GET /rooms
   ========================================================== */


async function loadRoomsFromApi(adminToken = null) {
  let data;

  if (typeof USE_MOCK !== "undefined" && USE_MOCK) {
    await new Promise((r) => setTimeout(r, 300));

    data = [
      { room_id: 1, nama_room: "Diskusi Informatika", deskripsi: "Tempat diskusi mahasiswa Informatika", status_aktif: true, waktu_dibuat: "2026-11-22T08:30:00Z", waktu_diubah: null, foto_room_url: null },
      { room_id: 2, nama_room: "Ngobrol Santai", deskripsi: "Bebas ngobrol apa saja", status_aktif: true, waktu_dibuat: "2026-11-22T08:30:00Z", waktu_diubah: null, foto_room_url: null },
      { room_id: 3, nama_room: "Tugas Kuliah", deskripsi: "Tanya jawab tugas", status_aktif: true, waktu_dibuat: "2026-11-22T08:30:00Z", waktu_diubah: null, foto_room_url: null },
    ];
  } else {
    // Pakai slash di akhir agar tidak terkena redirect 307 dari FastAPI
    // const res = await fetch(API_BASE_URL + "/rooms/");
    const endpoint = adminToken ? "/admin/rooms/" : "/rooms/";

const res = await fetch(API_BASE_URL + endpoint, {
  headers: adminToken
    ? { Authorization: "Bearer " + adminToken }
    : {},
});
    if (!res.ok) {
      throw new Error("server");
    }

    data = await res.json();
  }

  if (!Array.isArray(data)) {
    throw new Error("Invalid room data");
  }

  const grads = [
    ["#cfe6ff", "#e3d4ff"],
    ["#ffd3e6", "#ffe6c9"],
    ["#c9f3e4", "#cfe6ff"],
    ["#e3d4ff", "#ffd3e6"],
    ["#ffe6c9", "#c9f3e4"],
    ["#d8c8ff", "#cfe6ff"],
  ];

  // Waktu tanpa zona dianggap UTC supaya tidak bergeser
  const timeOf = (v) => {
    if (!v) return 0;
    const s = /([zZ]|[+-]\d\d:?\d\d)$/.test(v) ? v : v + "Z";
    return Date.parse(s) || 0;
  };

  // foto_room_url bisa berupa path relatif (misal /uploads/x.jpg)
  const photoOf = (u) => {
    if (!u) return "";
    if (/^https?:\/\//i.test(u)) return u;
    return API_BASE_URL + (u.startsWith("/") ? "" : "/") + u;
  };

  const rooms = data.map((r) => {
    const id = String(r.room_id);

    return {
      id,
      name: r.nama_room,
      desc: r.deskripsi || "",
      active: r.status_aktif !== false,
      createdAt: timeOf(r.waktu_dibuat),
      updatedAt: timeOf(r.waktu_diubah),
      updatedBy: "",
      g: grads[Number(id) % grads.length] || grads[0],
      n: Math.max(
  0,
  Number(
    r.jumlah_online ??
    r.online_count ??
    r.member_count ??
    r.total_online ??
    0
  ) || 0
),
      photo: photoOf(r.foto_room_url),
    };
  });

  ROOMS.splice(0, ROOMS.length, ...rooms);

  try {
    localStorage.setItem(ROOMS_KEY, JSON.stringify(ROOMS));
  } catch (_) {
    /* Storage unavailable. */
  }
}