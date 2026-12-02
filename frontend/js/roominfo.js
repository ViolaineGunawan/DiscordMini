// roominfo.js
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const params = new URLSearchParams(location.search);
  const room = getRoom(params.get("id"));
  let name = "";

  try {
    const s = JSON.parse(sessionStorage.getItem("discordmini:session") || "null");
    if (s && room && s.room === room.id) name = s.username || "";
  } catch (_) {}

  if (!name) name = params.get("u") || "";

  if (!room || validateUsername(name)) {
    location.replace("../index.html");
    return;
  }

  history.replaceState(null, "", location.pathname + "?id=" + encodeURIComponent(room.id));
  document.title = "Room info · " + room.name + " — Discord Mini";
  $("#backBtn").href = "room.html?id=" + encodeURIComponent(room.id) + "&u=" + encodeURIComponent(name);

  /* ---------- Info room ---------- */
  fillThumb($("#aThumb"), room);
  $("#aName").textContent = room.name;

  const d = $("#aDesc");
  if (room.desc) {
    d.textContent = room.desc;
  } else {
    d.textContent = "No description yet.";
    d.classList.add("none");
  }

  $("#aCreated").textContent = room.createdAt
    ? new Date(room.createdAt).toLocaleString("en-GB", {
        day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit", hour12: false
      })
    : "Unknown";

  /* ---------- Daftar peserta (snapshot dari room.js) ---------- */
  let list = [];

  try {
    list = JSON.parse(sessionStorage.getItem("discordmini:members:" + room.id) || "[]");
  } catch (_) {}

  // Menerima format lama (teks saja) maupun baru ({ name, tag, me })
  list = (Array.isArray(list) ? list : [])
    .map((m) => (typeof m === "string" ? { name: m, tag: "", me: false } : m))
    .filter((m) => m && typeof m.name === "string" && !validateUsername(m.name))
    .map((m) => ({
      name: m.name,
      tag: String(m.tag || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 8),
      me: !!m.me
    }));

  if (!list.some((m) => m.me)) {
    const i = list.findIndex((m) => m.name.toLowerCase() === name.toLowerCase());
    if (i >= 0) list[i].me = true;
    else list.unshift({ name, tag: "", me: true });
  }

  list.sort((a, b) => b.me - a.me);

  function avatar(nm) {
    const a = document.createElement("span");
    a.className = "avatar";
    a.textContent = initialsOf(nm);
    const [a1, a2] = avatarPair(nm);
    a.style.setProperty("--a1", a1);
    a.style.setProperty("--a2", a2);
    a.setAttribute("aria-hidden", "true");
    return a;
  }

  function row(m) {
    const li = document.createElement("li");
    li.className = "urow";

    const info = document.createElement("div");
    info.className = "uinfo";

    const b = document.createElement("b");
    b.textContent = m.name + (m.tag ? " - ID:" + m.tag : "") + (m.me ? " (You)" : "");

    const sm = document.createElement("small");
    sm.textContent = "Online";

    info.append(b, sm);
    li.append(avatar(m.name), info);
    return li;
  }

  $("#mList").replaceChildren(...list.map(row));
  $("#mCount").textContent = list.length;
  $("#aOnline").textContent = formatNumber(list.length);
  $("#totalOnline").textContent = formatNumber(list.length);
})();