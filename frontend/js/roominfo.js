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

  // Room information
  fillThumb($("#aThumb"), room);
  $("#aName").textContent = room.name;

  const d = $("#aDesc");
  if (room.desc) {
    d.textContent = room.desc;
  } else {
    d.textContent = "No description yet.";
    d.classList.add("none");
  }

  // TAMBAHKAN DI SINI
  // Created date
  const created = room.createdAt
    ? new Date(room.createdAt).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      })
    : "Unknown";

  $("#aCreated").textContent = created;

  // Daftar peserta dari snapshot yang disimpan room.js



  

  // Daftar peserta dari snapshot yang disimpan room.js
  // Nantinya bisa diganti dengan data server.
  let names = [];

  try {
    names = JSON.parse(sessionStorage.getItem("discordmini:members:" + room.id) || "[]");
  } catch (_) {}

  names = Array.isArray(names)
    ? names.filter((n) => typeof n === "string" && !validateUsername(n))
    : [];

  const me = name.toLowerCase();

  if (!names.some((n) => n.toLowerCase() === me)) names.unshift(name);

  names.sort((a, b) => (b.toLowerCase() === me) - (a.toLowerCase() === me));

  // Avatar peserta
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

  // Participant row
  function row(nm) {
    const li = document.createElement("li");
    li.className = "urow";

    const info = document.createElement("div");
    info.className = "uinfo";

    const b = document.createElement("b");
    b.textContent = nm + (nm.toLowerCase() === me ? " (You)" : "");

    const sm = document.createElement("small");
    sm.textContent = "Online";

    info.append(b, sm);
    li.append(avatar(nm), info);

    return li;
  }

  // Render participant list
  $("#mList").replaceChildren(...names.map(row));
  $("#mCount").textContent = names.length;

  // Online count
  $("#aOnline").textContent = formatNumber(room.n + names.length);
  $("#totalOnline").textContent = formatNumber(
    ROOMS.reduce((s, r) => s + r.n, 0) + names.length
  );
})();
