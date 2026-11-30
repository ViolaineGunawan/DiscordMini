// rooms.js
/* ==========================================================
   Discord Mini — data room bersama (dipakai index.html & room.html)

   Setiap room punya `photo`. Saat ini memakai foto placeholder.
   Nanti admin cukup mengisi `photo` dengan URL foto yang diunggah,
   mis. photo: "/uploads/gaming-night.jpg".
   Jika foto gagal dimuat, kotak menampilkan huruf pertama nama room.
   ========================================================== */

const ROOMS = [
  { id: "general-lounge", name: "General Lounge",    g: ["#cfe6ff", "#e3d4ff"], n: 142 },
  { id: "gaming-night",   name: "Gaming Night",      g: ["#d8c8ff", "#ffd3e6"], n: 98 },
  { id: "music-corner",   name: "Music Corner",      g: ["#ffd3e6", "#ffe6c9"], n: 76 },
  { id: "study-hall",     name: "Study Hall",        g: ["#c9f3e4", "#cfe6ff"], n: 64 },
  { id: "dev-talk",       name: "Dev Talk",          g: ["#cfe6ff", "#c9f3e4"], n: 57 },
  { id: "anime-club",     name: "Anime Club",        g: ["#ffd3e6", "#d8c8ff"], n: 88 },
  { id: "art-design",     name: "Art & Design",      g: ["#e3d4ff", "#c9f3e4"], n: 41 },
  { id: "movie-club",     name: "Movie Club",        g: ["#ffe6c9", "#ffd3e6"], n: 52 },
  { id: "fitness-crew",   name: "Fitness Crew",      g: ["#c9f3e4", "#fff1c9"], n: 33 },
  { id: "language-swap",  name: "Language Exchange", g: ["#cfe6ff", "#d8c8ff"], n: 47 },
  { id: "photo-walk",     name: "Photo Walk",        g: ["#e3d4ff", "#cfe6ff"], n: 29 },
  { id: "late-night",     name: "Late Night Talks",  g: ["#d8c8ff", "#cfe6ff"], n: 71 },
].map((r) => ({ ...r, photo: r.photo || "https://picsum.photos/seed/dm-" + r.id + "/240/240" }));

function getRoom(id) {
  return ROOMS.find((r) => r.id === id) || null;
}

function formatNumber(n) {
  return n.toLocaleString("en-US");
}

// Isi kotak thumbnail (.thumb) dengan foto room
const ICON_GROUP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16.3 14.1c.5-.1.9-.1 1.2-.1 2.5 0 4.5 2 4.5 5"/></svg>';

function fillThumb(box, room) {
  box.style.setProperty("--g1", room.g[0]);
  box.style.setProperty("--g2", room.g[1]);
  const fallback = () => {
    const s = document.createElement("span");
    s.className = "initial";
    s.innerHTML = ICON_GROUP; // static icon
    box.replaceChildren(s);
  };
  if (!room.photo) { fallback(); return; }
  const img = new Image();
  img.alt = "";
  img.decoding = "async";
  img.referrerPolicy = "no-referrer";
  img.addEventListener("error", fallback, { once: true });
  img.src = room.photo;
  box.replaceChildren(img);
}
// function fillThumb(box, room) {
//   box.style.setProperty("--g1", room.g[0]);
//   box.style.setProperty("--g2", room.g[1]);
//     if (!room.photo) {
//     const s = document.createElement("span");
//     s.className = "initial";
//     s.textContent = [...room.name][0];
//     box.replaceChildren(s);
//     return;
//   }
//   const img = new Image();
//   img.alt = "";
//   img.decoding = "async";
//   img.referrerPolicy = "no-referrer";
//   img.addEventListener("error", () => {
//     const s = document.createElement("span");
//     s.className = "initial";
//     s.textContent = [...room.name][0];
//     box.replaceChildren(s);
//   }, { once: true });
//   img.src = room.photo;
//   box.replaceChildren(img);
// }

// Validasi username (dipakai popup Join & halaman room)
const NAME_RE = /^[\p{L}\p{N}._-]+$/u;
function validateUsername(v) {
  if (!v) return "Username cannot be empty.";
  if (/\s/.test(v)) return "Username cannot contain spaces.";
  if (v.length < 3) return "Username must be at least 3 characters.";
  if (v.length > 20) return "Username cannot exceed 20 characters.";
  if (!NAME_RE.test(v)) return "Only letters, numbers, periods, underscores, and hyphens are allowed.";
  return "";
}

// Anggota contoh (dummy) untuk simulasi panggilan
const SAMPLE_USERS = ["mira_", "dimas.k", "luna-s", "rafi_ap", "bima_w", "citra.n"];

// Avatar inisial (dipakai halaman call)
const AVATAR_PAIRS = [
  ["#cfe6ff", "#e3d4ff"], ["#ffd3e6", "#ffe6c9"], ["#c9f3e4", "#cfe6ff"],
  ["#e3d4ff", "#ffd3e6"], ["#ffe6c9", "#c9f3e4"], ["#d8c8ff", "#cfe6ff"],
];
function avatarPair(n) {
  let h = 0;
  for (const c of n) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return AVATAR_PAIRS[h % AVATAR_PAIRS.length];
}
function initialsOf(n) {
  const parts = n.split(/[._-]+/).filter(Boolean);
  const first = (s) => [...s][0] || "";
  const out = parts.length >= 2 ? first(parts[0]) + first(parts[1]) : [...n].slice(0, 2).join("");
  return out.toUpperCase();
}

/* ----------------------------------------------------------
   Room hasil kelola admin (dashboard) disimpan di localStorage
   dan dimuat di sini agar landing page, room chat, dan call
   ikut berubah. Saat backend siap, ganti dengan data dari server.
   ---------------------------------------------------------- */
const ROOMS_KEY = "discordmini:rooms";
(function loadSavedRooms() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOMS_KEY) || "null");
    if (!Array.isArray(saved)) return;
    const names = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === "string" && !validateUsername(x)).slice(0, 200) : undefined);
    const out = [];
    for (const r of saved) {
      if (!r || typeof r.id !== "string" || !/^[a-z0-9-]{1,60}$/.test(r.id)) continue;
      if (typeof r.name !== "string" || !r.name.trim()) continue;
      const okPhoto = typeof r.photo === "string" &&
        (/^https?:\/\//.test(r.photo) || /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(r.photo));
      const okG = Array.isArray(r.g) && r.g.length === 2 && r.g.every((c) => /^#[0-9a-f]{6}$/i.test(c));
      // out.push({
      //   id: r.id,
      //   name: r.name.trim().slice(0, 40),
      //   g: okG ? r.g : ["#cfe6ff", "#e3d4ff"],
      //   n: Number.isFinite(r.n) ? Math.max(0, Math.floor(r.n)) : 0,
      //   photo: okPhoto ? r.photo : "https://picsum.photos/seed/dm-" + r.id + "/240/240",
      //   admins: names(r.admins),
      //   members: names(r.members),
      // });
    
    const ts = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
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
  photo: r.photo === "" ? "" : (okPhoto ? r.photo : "https://picsum.photos/seed/dm-" + r.id + "/240/240"),
  admins: names(r.admins),
  members: names(r.members),
});
    }
    ROOMS.splice(0, ROOMS.length, ...out);
  } catch (_) { /* data rusak / storage diblokir → pakai data awal */ }
})();
  /* ----------------------------------------------------------
   Ambil daftar room dari backend: GET /rooms
   ---------------------------------------------------------- */
async function loadRoomsFromApi() {
  let data;
  if (typeof USE_MOCK !== "undefined" && USE_MOCK) {
    await new Promise((r) => setTimeout(r, 300));
    data = [
      { room_id: 1, nama_room: "Diskusi Informatika", deskripsi: "Tempat diskusi mahasiswa Informatika", status_aktif: true },
      { room_id: 2, nama_room: "Ngobrol Santai", deskripsi: "Bebas ngobrol apa saja", status_aktif: true },
      { room_id: 3, nama_room: "Tugas Kuliah", deskripsi: "Tanya jawab tugas", status_aktif: true },
    ];
  } else {
    const res = await fetch(API_BASE_URL + "/rooms");
    if (!res.ok) throw new Error("server");
    data = await res.json();
  }

  const grads = [["#cfe6ff", "#e3d4ff"], ["#ffd3e6", "#ffe6c9"], ["#c9f3e4", "#cfe6ff"], ["#e3d4ff", "#ffd3e6"], ["#ffe6c9", "#c9f3e4"], ["#d8c8ff", "#cfe6ff"]];
  // const rooms = data
  //   .filter((r) => r.status_aktif !== false)
  //   .map((r) => {
  //     const id = String(r.room_id);
  //     return {
  //       id,
  //       name: r.nama_room,
  //       desc: r.deskripsi || "",
  //       g: grads[Number(id) % grads.length] || grads[0],
  //       n: Number.isFinite(r.jumlah_online) ? r.jumlah_online : 0,
  //       photo: r.foto_url || "",
  //     };
  //   });
const rooms = data.map((r) => {
  const id = String(r.room_id);
  return {
    id,
    name: r.nama_room,
    desc: r.deskripsi || "",
    active: r.status_aktif !== false,
    createdAt: Date.parse(r.dibuat_pada || "") || 0,   // TODO: sesuaikan nama field dengan backend
    updatedAt: Date.parse(r.diubah_pada || "") || 0,   // TODO
    updatedBy: r.diubah_oleh || "",                    // TODO
    g: grads[Number(id) % grads.length] || grads[0],
    n: Number.isFinite(r.jumlah_online) ? r.jumlah_online : 0,
    photo: r.foto_url || "",
  };
});
  ROOMS.splice(0, ROOMS.length, ...rooms);
  try { localStorage.setItem(ROOMS_KEY, JSON.stringify(ROOMS)); } catch (_) {}
}

