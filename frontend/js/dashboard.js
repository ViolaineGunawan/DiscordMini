// dashboard.js
/* ==========================================================
   Discord Mini — Dashboard Admin
   - Room data: localStorage
   - Admin chat: Server API + BroadcastChannel sync
   - Message actions: Select / Edit / Delete
   - Room management: description, photo, status, metadata
   - Admin account settings
   ========================================================== */

(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const KEY_ADMIN = "discordmini:admin";
  const KEY_PICK = "discordmini:adminRoom";
  const MAX_BYTES = 25 * 1024 * 1024;
  const MAX_PHOTO = 8 * 1024 * 1024;

  const CID = window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random();

  const uid = () => window.crypto && crypto.randomUUID
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random();

  /* ---------- Admin guard ---------- */
  let admin = null;

  try {
    admin = JSON.parse(sessionStorage.getItem(KEY_ADMIN) || "null");
  } catch (_) {}

  // // if (!admin || typeof admin.user !== "string" || !admin.user) {
  //   location.replace("login.html");
  //   return;
  // }
  if (!admin || typeof admin.user !== "string" || !admin.user || !(admin.expiresAt > Date.now())) {
    try { sessionStorage.removeItem(KEY_ADMIN); } catch (_) {}
    location.replace("login.html");
    return;
  }

  const USERNAME = admin.user;
  let NAME = (typeof admin.name === "string" && admin.name)
    ? admin.name
    : admin.user;

  /* ---------- Helpers ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function hash(s) {
    let h = 0;
    for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0;
    return h;
  }

  function avatar(nm) {
    const a = el("span", "avatar", initialsOf(nm));
    const [a1, a2] = avatarPair(nm);

    a.style.setProperty("--a1", a1);
    a.style.setProperty("--a2", a2);
    a.setAttribute("aria-hidden", "true");
    return a;
  }

  const fmtTime = (ts) => new Date(ts).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });

  const fmtDate = (ts) => ts
    ? new Date(ts).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false
      })
    : "—";

  function fmtSize(b) {
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
    return (b / 1024 / 1024).toFixed(1) + " MB";
  }

  function kindOf(f) {
    const t = (f.type || "").toLowerCase();
    const n = (f.name || "").toLowerCase();

    if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(t)) return "image";
    if (t.startsWith("audio/")) return "audio";

    if (!t) {
      if (/\.(png|jpe?g|gif|webp|avif|bmp)$/.test(n)) return "image";
      if (/\.(mp3|m4a|wav|ogg|oga|opus|aac|flac|weba)$/.test(n)) return "audio";
    }

    return "file";
  }

  /* ---------- Toast ---------- */
  const toastEl = $("#toast");
  let toastTimer;

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800);
  }

  /* ---------- Room data ---------- */
  const ADMIN_POOL = [
    "aurora.adm", "kenzo_adm", "sari.mod", "bayu_adm",
    "tia.adm", "fajar_mod", "nadia-adm", "rio.mod"
  ];

  const MEMBER_POOL = [
    ...SAMPLE_USERS,
    "ayu_lestari", "gilang.p", "nova_k", "reza-m", "salsa.b",
    "taufik_r", "vina.s", "yoga_d", "zahra.n", "hendra_w",
    "intan.p", "joko_s", "kirana.a", "lukman_h"
  ];

  const GRADS = [
    ["#cfe6ff", "#e3d4ff"],
    ["#ffd3e6", "#ffe6c9"],
    ["#c9f3e4", "#cfe6ff"],
    ["#e3d4ff", "#ffd3e6"],
    ["#ffe6c9", "#c9f3e4"],
    ["#d8c8ff", "#cfe6ff"]
  ];

  function ensureMeta(r) {
    r.admins = [NAME];
    if (!Array.isArray(r.members)) r.members = [];
    if (typeof r.desc !== "string") r.desc = "";
    if (typeof r.active !== "boolean") r.active = true;
    if (!Number.isFinite(r.createdAt)) r.createdAt = 0;
    if (!Number.isFinite(r.updatedAt)) r.updatedAt = 0;
    if (typeof r.updatedBy !== "string") r.updatedBy = "";
  }

  ROOMS.forEach(ensureMeta);

  function persist() {
    ROOMS.forEach(ensureMeta);

    try {
      localStorage.setItem(ROOMS_KEY, JSON.stringify(ROOMS));
    } catch (_) {
      toast("Changes could not be saved (browser storage is full or blocked).");
    }
  }

  const roomById = (id) => ROOMS.find((r) => r.id === id) || null;
  const sortedRooms = () => [...ROOMS].sort((a, b) => (b.active !== false) - (a.active !== false));

  /* ---------- State ---------- */
  let currentId = null;
  const current = () => roomById(currentId);
  const store = new Map();
  const channels = new Map();

  let chatToken = null, chatRoomId = null;

  const serverId = (id) => {
    const m = /^srv-(\d+)/.exec(String(id));
    return m ? Number(m[1]) : null;
  };

  const pick = (o, ...keys) => {
    for (const k of keys) {
      if (o && o[k] !== undefined && o[k] !== null) return o[k];
    }
    return undefined;
  };

  // Helper untuk tag ID member
  const shortTag = (t) => String(t || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 8);
  const tagOf = (o) => shortTag(o && (o.sender_tag || o.tag || o.client_id));
  const labelOf = (nm, tag) => (tag ? nm + " - ID:" + tag : nm);

  const timeOf = (v) => {
    if (!v) return 0;
    const s = /([zZ]|[+-]\d\d:?\d\d)$/.test(String(v)) ? String(v) : v + "Z";
    return Date.parse(s) || 0;
  };

  let chatMembers = new Map();

function closeChatSocket() {
  const ws = DiscordApi.socket;

  if (ws) {
    try {
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: "leave",
            data: {}
          }));
        }

        ws.close(1000, "Switching room");
      }
    } catch (e) {
      console.warn("Error closing chat socket:", e);
    }

    if (DiscordApi.socket === ws) {
      DiscordApi.socket = null;
    }
  }

  chatToken = null;
  chatRoomId = null;
  chatMembers = new Map();
}

let connectionVersion = 0;
let connectQueue = Promise.resolve();

function disconnectChat() {
  connectionVersion++;
  closeChatSocket();
}

  // Daftar member asli dari server menggantikan member dummy
function syncMembers(r) {
  const list = [...chatMembers.values()]
    .filter((m) => m.name.toLowerCase() !== USERNAME.toLowerCase());

  // Daftar member tidak memasukkan admin.
  r.members = list.map((m) => m.name);
  r.memberTags = list.map((m) => m.tag);

  // Jumlah room tetap menghitung admin.
  r.n = chatMembers.size;

  if (current() === r) {
    renderInfo();
    updateOnline();
  }
}

  // Notifikasi sistem di dalam chat
  function addNote(text) {
    const n = el("div", "note");
    n.append(el("span", null, text));
    stream.append(n);

    if (pinned) toBottom();
  }
function requestCallStatus() {
  const ws = DiscordApi.socket;

  if (!ws || ws.readyState !== WebSocket.OPEN) return;

  ws.send(JSON.stringify({
    type: "call_get",
    data: {}
  }));
}

function updateCallState(data) {
  if (!data || !data.host_id) {
    callState = null;
  } else {
    const participants = Array.isArray(data.participants)
      ? data.participants
      : [];

    callState = {
      hostId: String(data.host_id),
      hostName: data.host_name || "",
      startedAt: Number(data.started_at) || Date.now(),
      members: Object.fromEntries(
        participants.map((id) => [String(id), true])
      )
    };
  }

  refreshCall();
}
  /* ---------- WebSocket ---------- */
  function bindSocket(r) {
    const ws = DiscordApi.socket;
    if (!ws) return;

    ws.onmessage = (e) => {
      let d;

      try {
        d = JSON.parse(e.data);
      } catch (_) {
        return;
      }

      const p = (d && d.data) || {};
if (d.type === "call_status") {
  updateCallState(p);
  return;
}

if (d.type === "call_started") {
  updateCallState(p);
  return;
}

if (d.type === "call_ended") {
  updateCallState(null);
  return;
}

if (d.type === "call_participant_joined" ||
    d.type === "call_participant_left") {
  requestCallStatus();
  return;
}
      // Ambil objek room terbaru agar tidak memakai objek lama setelah edit.
      const room = roomById(chatRoomId) || r;

      console.log("[admin ws]", d);

      if (d.type === "member_joined" && p.username) {
        const tag = tagOf(p);

        chatMembers.set(p.client_id, {
          name: p.username,
          tag
        });

        syncMembers(room);

        if (
          currentId === room.id &&
          p.username.toLowerCase() !== USERNAME.toLowerCase()
        ) {
          addNote("@" + labelOf(p.username, tag) + " joined");
        }

      } else if (d.type === "member_left") {
        const old = chatMembers.get(p.client_id);

        chatMembers.delete(p.client_id);
        syncMembers(room);

        const who = (old && old.name) || p.username;

        if (who && currentId === room.id) {
          addNote(
            "@" + labelOf(who, old ? old.tag : tagOf(p)) + " left"
          );
        }

      } else if (d.type === "new_message" || d.type === "message") {
  const uname = String(p.username || "unknown");
  if (uname.toLowerCase() === USERNAME.toLowerCase()) return;
  const sid = pick(p, "pesan_id", "message_id", "id");
  const id = "srv-" + sid;
  if (messagesOf(room).some((x) => x.id === id || x.id.startsWith(id + "-f"))) return;

const text = pick(p, "isi_pesan", "text") || "";
const tag = tagOf(p);

const base = {
  cid: "srv-" + uname + tag,
  name: uname,
  tag: tag,
  ts: timeOf(pick(p, "waktu_pesan", "created_at")) || Date.now()
};
  const files = DiscordApi.fileList(p);
  const items = files.length
    ? files.map((f, i) => ({ ...base, id: id + (i ? "-f" + i : ""), text: i === 0 ? text : "", file: true, ...f }))
    : [{ ...base, id, text, file: false }];

  items.forEach((m) => {
    messagesOf(room).push(m);
    if (currentId === room.id) addMessage(m);
  });
} else if (d.type === "message_edited") {
        const id = "srv-" + pick(p, "pesan_id", "message_id", "id");
        const text = pick(p, "isi_pesan", "text") || "";

        storeEdit(room.id, id, text, null);

        if (currentId === room.id) {
          MsgActions.applyEdit(id, text, null);
        }

      } else if (d.type === "message_deleted") {
        const id = "srv-" + pick(p, "pesan_id", "message_id", "id");

        storeDelete(room.id, [id], null);

        if (currentId === room.id) {
          MsgActions.applyDelete([id], null);
        }
      }
    };

    ws.onclose = () => {
      if (chatRoomId === r.id) {
        chatToken = null;
        toast("Connection to the server was lost. Reselect the room to reconnect.");
      }
    };
  }

  let connectPromise = null;
  let connectingFor = null;

async function doConnect(r, version) {
  // Tutup koneksi room sebelumnya sebelum membuka koneksi baru.
  closeChatSocket();

  try {
    const joined = await DiscordApi.joinRoom(r.id, USERNAME);

    const ws = joined.socket || DiscordApi.socket;

    // Abaikan hasil koneksi yang sudah tidak relevan.
    // Contohnya admin sudah memilih room lain atau logout.
    if (
      version !== connectionVersion ||
      currentId !== r.id
    ) {
      if (ws) {
        try {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
              type: "leave",
              data: {}
            }));
          }

          ws.close(1000, "Connection no longer needed");
        } catch (_) {}
      }

      if (DiscordApi.socket === ws) {
        DiscordApi.socket = null;
      }

      return false;
    }

    chatToken = joined.client_token;
    chatRoomId = r.id;

    chatMembers = new Map(
      (joined.members || []).map((m) => [
        m.client_id,
        {
          name: m.username,
          tag: tagOf(m)
        }
      ])
    );

    bindSocket(r);
// Ambil status call terbaru dari backend saat admin masuk room.
requestCallStatus();
    return true;

  } catch (e) {
    if (version === connectionVersion) {
      chatToken = null;
      chatRoomId = null;
      chatMembers = new Map();

      toast(
        DiscordApi.errorMessage((e && e.code) || "UNKNOWN")
      );
    }

    return false;
  }
}

async function connectChat(r) {
  if (!r) return false;

  // Setiap permintaan pindah room memiliki versi sendiri.
  const version = ++connectionVersion;

  // Jika sudah terhubung ke room yang sama, tidak perlu
  // membuat koneksi baru.
  if (
    chatRoomId === r.id &&
    chatToken &&
    DiscordApi.socket &&
    DiscordApi.socket.readyState === WebSocket.OPEN
  ) {
    return true;
  }

  // Semua perpindahan room dijalankan secara berurutan.
  const task = connectQueue
    .catch(() => false)
    .then(async () => {
      // Permintaan lama dilewati jika admin sudah memilih room lain.
      if (
        version !== connectionVersion ||
        currentId !== r.id
      ) {
        return false;
      }

      return doConnect(r, version);
    });

  connectQueue = task;

  return task;
}

  /* ---------- Header ---------- */
  function updateOnline() {
    const total = ROOMS
      .filter((r) => r.active !== false)
      .reduce((s, r) => s + r.n, 0);

    $("#totalOnline").textContent = formatNumber(total);
  }

  $("#logout").addEventListener("click", () => {
    disconnectChat();

    try {
      sessionStorage.removeItem(KEY_ADMIN);
      sessionStorage.removeItem(KEY_PICK);
    } catch (_) {}

    location.href = "login.html";
  });

  /* ==========================================================
     Panel 1 — Room rail
     ========================================================== */
  const railList = $("#railList");

  function renderRail() {
    railList.replaceChildren(...sortedRooms().map((r) => {
      const on = r.active !== false;
      const li = el("li");
      const b = el("button", "rail-btn");

      b.type = "button";
      b.dataset.id = r.id;
      b.title = r.name + (on ? "" : " (inactive)");
      b.setAttribute("aria-label", r.name + (on ? ", active" : ", inactive"));
      b.setAttribute("aria-current", String(r.id === currentId));

      const t = el("div", "thumb");
      t.setAttribute("aria-hidden", "true");
      fillThumb(t, r);

      const dot = el("span", "rail-dot " + (on ? "on" : "off"));
      dot.setAttribute("aria-hidden", "true");

      b.append(t, dot);
      li.append(b);

      return li;
    }));
  }

  railList.addEventListener("click", (e) => {
    const b = e.target.closest(".rail-btn");
    if (b) select(b.dataset.id);
  });

  /* ==========================================================
     Panel 2 — Room information
     ========================================================== */
  function personRow(nm, isAdmin, tag) {
    const li = el("li", "prow");

    li.append(
      avatar(nm),
      el("b", null, labelOf(nm, tag))
    );

    if (isAdmin) {
      li.append(el("span", "badge", "Admin"));
    }

    return li;
  }

  function renderInfo() {
    const r = current();
    if (!r) return;

    fillThumb($("#iThumb"), r);
    $("#iName").textContent = r.name;

    const on = r.active !== false;
    const st = $("#iStatus");

    st.className = "status-pill " + (on ? "on" : "off");
    st.textContent = on ? "Active" : "Inactive";

    $("#iDesc").textContent = r.desc || "No description yet.";
    $("#iCount").textContent = r.n + " members";

    $("#adminList").replaceChildren(
      ...r.admins.map((n) => personRow(n, true))
    );

    $("#memCount").textContent = r.members.length;

    $("#memList").replaceChildren(...(
      r.members.length
        ? r.members.map((n, i) =>
            personRow(n, false, (r.memberTags || [])[i])
          )
        : [
            el("li", "none-row", "There are no members in this room yet.")
          ]
    ));

    fillThumb($("#cThumb"), r);
    $("#cName").textContent = r.name;
    $("#cMembers").textContent = r.n;
  }

    /* ==========================================================
     Panel 3 — Chat
     ========================================================== */
  const chat = $("#chat");
  const stream = $("#stream");
  const msg = $("#msg");
  const sendBtn = $("#send");
  const fileInput = $("#file");
  const pendingBox = $("#pending");

  let pinned = true;

  chat.addEventListener("scroll", () => {
    pinned = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90;
  }, { passive: true });

  function toBottom() {
    chat.scrollTop = chat.scrollHeight;
    pinned = true;
  }

  const ICON_FILE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';

  const ICON_DL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';
function imageDownloadName(m) {
  const name = String(m.fname || "image").trim() || "image";

  if (/\.[a-z0-9]{2,5}$/i.test(name)) return name;

  const mime = String(m.mime || "").toLowerCase().split(";")[0].trim();

  const extensions = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/bmp": ".bmp"
  };

  return name + (extensions[mime] || "");
}   

  /* ---------- Media node & download lampiran ---------- */
  function mediaNode(m, kind) {
    // Lampiran dari server
    if (m.fileId != null) {
      const token = chatToken;

     if (kind === "image") {
  const a = el("a", "media-link");
  a.download = imageDownloadName(m);

  const img = new Image();
  img.alt = m.fname || "Image";
  img.decoding = "async";

  img.addEventListener("load", () => {
    if (pinned) toBottom();
  });

  a.append(img);

  DiscordApi.fileBlobUrl(m.fileId, token)
    .then((u) => {
      img.src = u;
      a.href = u;
    })
    .catch(() => toast("Could not load image."));

  return a;
}

      if (kind === "audio") {
        const w = el("div", "audio");
        const au = document.createElement("audio");

        au.controls = true;
        au.preload = "metadata";

        w.append(au, el("p", "fname", m.fname));

        DiscordApi.fileBlobUrl(m.fileId, token)
          .then((u) => {
            au.src = u;
          })
          .catch(() => toast("Could not load audio."));

        return w;
      }

      const a = el("a", "filecard");
      a.href = "#";

      const ico = el("span", "f-ico");
      ico.innerHTML = ICON_FILE;

      const txt = el("span", "f-text");
      txt.append(
        el("b", null, m.fname),
        el("small", null, m.size ? fmtSize(m.size) : "")
      );

      const dl = el("span", "f-dl");
      dl.innerHTML = ICON_DL;

      a.append(ico, txt, dl);

      a.addEventListener("click", async (ev) => {
        ev.preventDefault();

        try {
          const u = await DiscordApi.fileBlobUrl(m.fileId, token);

          const t = document.createElement("a");
          t.href = u;
          t.download = m.fname;

          document.body.append(t);
          t.click();
          t.remove();
        } catch (e) {
          toast(
            DiscordApi.errorMessage((e && e.code) || "UNKNOWN")
          );
        }
      });

      return a;
    }

    // Lampiran lokal dari Blob / BroadcastChannel
    if (m.url) {
     if (kind === "image") {
  const a = el("a", "media-link");

  a.href = m.url;
  a.download = imageDownloadName(m);

  const img = new Image();
  img.alt = m.fname || "Image";
  img.src = m.url;
  img.decoding = "async";

  img.addEventListener("load", () => {
    if (pinned) toBottom();
  });

  a.append(img);

  return a;
}

      if (kind === "audio") {
        const w = el("div", "audio");
        const au = document.createElement("audio");

        au.controls = true;
        au.preload = "metadata";
        au.src = m.url;

        w.append(au, el("p", "fname", m.fname || "Audio"));
        return w;
      }

      const a = el("a", "filecard");
      a.href = m.url;
      a.download = m.fname || "file";

      const ico = el("span", "f-ico");
      ico.innerHTML = ICON_FILE;

      const txt = el("span", "f-text");
      txt.append(
        el("b", null, m.fname || "File"),
        el("small", null, m.size ? fmtSize(m.size) : "")
      );

      const dl = el("span", "f-dl");
      dl.innerHTML = ICON_DL;

      a.append(ico, txt, dl);
      return a;
    }

    return el("span", "fname", "Attachment unavailable");
  }


  /* ---------- Message rendering ---------- */
  function addMessage(m) {
    const mine = m.cid === CID;
    const kind = m.file ? kindOf({ type: m.mime, name: m.fname }) : "text";
    const row = el("div", "msg" + (mine ? " me" : ""));

    row.dataset.id = m.id;
    row.dataset.name = m.name;

    const col = el("div", "col");
    const bubble = el("div", "bubble" + (kind !== "text" ? " media" : ""));

    if (kind !== "text") bubble.append(mediaNode(m, kind));
    if (m.text) bubble.append(el("div", kind === "text" ? "txt" : "caption", m.text));

    const brow = el("div", "brow");
    brow.append(bubble);
col.append(
  el("p", "who", labelOf(m.name, m.tag)),
  brow,
  el("p", "time", fmtTime(m.ts))
);
    row.append(avatar(m.name), col);
    stream.append(row);

    if (mine) MsgActions.decorate(row, { editable: !!m.text });
    if (m.edited) MsgActions.markEdited(row);
    if (mine || pinned) toBottom();
  }

  /* ---------- Server message history ---------- */
  function messagesOf(r) {
    if (!store.has(r.id)) store.set(r.id, []);
    return store.get(r.id);
  }

  async function loadHistory(r) {
    const list = [];
    const hist = await DiscordApi.getMessages(r.id, chatToken, 50);

    for (const h of hist.items) {
  if (pick(h, "status_dihapus", "is_deleted", "deleted")) continue;
  const sid = pick(h, "pesan_id", "message_id", "id");
  const uname = String(pick(h, "username", "sender_username", "pengirim") || "unknown");
  const text = pick(h, "isi_pesan", "text", "content") || "";
  const files = DiscordApi.fileList(h);
  if (!text && !files.length) continue;

  const tag = tagOf(h);

const base = {
  cid: uname.toLowerCase() === USERNAME.toLowerCase()
    ? CID
    : "srv-" + uname + tag,
  name: uname,
  tag: tag,
  ts: timeOf(pick(h, "waktu_pesan", "created_at")) || Date.now(),
  edited: !!pick(h, "waktu_diubah", "edited_at")
};

  if (!files.length) list.push({ ...base, id: "srv-" + sid, text, file: false });
  else files.forEach((f, i) => list.push({
    ...base, id: "srv-" + sid + (i ? "-f" + i : ""), text: i === 0 ? text : "", file: true, ...f
  }));
}

    store.set(r.id, list);
  }

  async function renderChat() {
    const r = current();
    if (!r) return;

    stream.replaceChildren();

    const d = el("div", "divider");
    d.append(el("span", null, "Today"));
    stream.append(d);

    const ok = await connectChat(r);
    if (current() !== r) return;

    if (ok) {
      syncMembers(r);

      try {
        await loadHistory(r);
      } catch (_) {
        toast("Could not load message history.");
      }
    }

    if (current() !== r) return;

    pinned = true;

    // Tampilkan member yang sudah online ketika admin masuk.
    if (ok) {
      const others = [...chatMembers.values()]
        .filter((m) => m.name.toLowerCase() !== USERNAME.toLowerCase());

      if (others.length) {
        addNote(
          "Online now: " +
          others.map((m) => "@" + labelOf(m.name, m.tag)).join(", ")
        );
      }
    }

    for (const m of messagesOf(r)) addMessage(m);
    toBottom();
  }

  /* ==========================================================
     Message edit / delete synchronization
     ========================================================== */
  function storeEdit(roomId, id, text, name) {
    const m = (store.get(roomId) || []).find(
      (x) => x.id === id && (!name || x.name === name)
    );

    if (m) {
      m.text = text;
      m.edited = true;
    }
  }

  function storeDelete(roomId, ids, name) {
    const list = store.get(roomId);
    if (!list) return;

    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i];
      if (ids.includes(m.id) && (!name || m.name === name)) {
        list.splice(i, 1);
      }
    }
  }

  /* ==========================================================
     BroadcastChannel
     ========================================================== */
  function openChannel(r) {
    if (channels.has(r.id) || !("BroadcastChannel" in window)) return;

    const bc = new BroadcastChannel("discordmini:" + r.id);
    channels.set(r.id, bc);

    bc.onmessage = (e) => {
      const d = e.data;

      if (!d || typeof d !== "object" || d.cid === CID) return;
      if (typeof d.name !== "string" || validateUsername(d.name)) return;

      /* Edit message */
      if (d.t === "edit" && typeof d.id === "string" && typeof d.text === "string") {
        const text = d.text.slice(0, 2000);

        storeEdit(r.id, d.id, text, d.name);

        if (currentId === r.id) {
          MsgActions.applyEdit(d.id, text, d.name);
        }

        return;
      }

      /* Delete messages */
      if (d.t === "del" && Array.isArray(d.ids)) {
        const ids = d.ids.filter((x) => typeof x === "string");

        storeDelete(r.id, ids, d.name);

        if (currentId === r.id) {
          MsgActions.applyDelete(ids, d.name);
        }

        return;
      }

      if (d.t !== "msg") return;

      // Server sudah mengirim pesan lewat WebSocket,
      // jangan terima lagi dari BroadcastChannel.
      if (
        chatRoomId === r.id &&
        DiscordApi.socket &&
        DiscordApi.socket.readyState === WebSocket.OPEN
      ) {
        return;
      }

      if (
        typeof d.id === "string" &&
        messagesOf(r).some((x) => x.id === d.id)
      ) {
        return;
      }

      const hasFile = d.file instanceof Blob;

      const m = {
        id: typeof d.id === "string" ? d.id : uid(),
        cid: d.cid,
        name: d.name,
        ts: Number(d.ts) || Date.now(),
        text: typeof d.text === "string" ? d.text.slice(0, 2000) : "",
        file: hasFile,
        fname: String(d.fname || "file").slice(0, 120),
        size: hasFile ? d.file.size : 0,
        mime: String(d.mime || ""),
        url: hasFile ? URL.createObjectURL(d.file) : ""
      };

      if (messagesOf(r).some((x) => x.id === m.id)) return;

      messagesOf(r).push(m);

      if (currentId === r.id) addMessage(m);
    };
  }

  function post(roomId, d) {
    const bc = channels.get(roomId);

    try {
      if (bc) bc.postMessage(d);
    } catch (_) {
      toast("Message could not be delivered.");
    }
  }

  /* ---------- Initialize message actions ---------- */
  MsgActions.init({
    stream,
    chat,
    toast,

    onEdit: async (id, text) => {
      const r = current();
      if (!r) return;

      storeEdit(r.id, id, text, NAME);
      post(r.id, { t: "edit", cid: CID, name: NAME, id, text });

      const sid = serverId(id);
      if (sid === null || !chatToken) return;

      try {
        await DiscordApi.editMessage(sid, text, chatToken);
      } catch (e) {
        toast(DiscordApi.errorMessage((e && e.code) || "UNKNOWN"));
      }
    },

    onDelete: async (ids) => {
      const r = current();
      if (!r) return;

      storeDelete(r.id, ids, NAME);
      post(r.id, { t: "del", cid: CID, name: NAME, ids });

      const sids = ids.map(serverId).filter((x) => x !== null);
      if (!sids.length || !chatToken) return;

      try {
        await DiscordApi.deleteMessages(sids, chatToken);
      } catch (e) {
        toast(DiscordApi.errorMessage((e && e.code) || "UNKNOWN"));
      }
    }
  });

  /* ==========================================================
     Input & attachments
     ========================================================== */
  

  /* ==========================================================
     Input & attachments — MULTIPLE FILES
     ========================================================== */

  let pending = [];
  let previewUrls = [];

  function refresh() {
    sendBtn.disabled = !(
      msg.value.trim() || pending.length
    ) || !current();
  }

  function fit() {
    msg.style.height = "auto";
    msg.style.height = Math.min(msg.scrollHeight, 120) + "px";
  }

  function clearPreviewUrls() {
    previewUrls.forEach((url) => {
      URL.revokeObjectURL(url);
    });

    previewUrls = [];
  }

  function clearPending() {
    clearPreviewUrls();

    pending = [];

    pendingBox.hidden = true;

    $("#pThumb").replaceChildren();
    $("#pName").textContent = "";
    $("#pSize").textContent = "";

    refresh();
  }

  function renderPending() {
    const thumb = $("#pThumb");

    clearPreviewUrls();
    thumb.replaceChildren();

    // Tata letak preview beberapa file.
    thumb.style.display = "flex";
    thumb.style.flexWrap = "wrap";
    thumb.style.alignItems = "center";
    thumb.style.gap = "8px";

    pending.forEach((file, index) => {
      const item = document.createElement("div");

      item.style.display = "flex";
      item.style.alignItems = "center";
      item.style.gap = "5px";
      item.style.padding = "5px";
      item.style.border = "1px solid rgba(120,130,160,.25)";
      item.style.borderRadius = "9px";
      item.style.maxWidth = "180px";

      const preview = document.createElement("span");

      preview.style.width = "36px";
      preview.style.height = "36px";
      preview.style.flex = "0 0 36px";
      preview.style.display = "grid";
      preview.style.placeItems = "center";
      preview.style.overflow = "hidden";

      if (kindOf(file) === "image") {
        const url = URL.createObjectURL(file);
        previewUrls.push(url);

        const img = new Image();

        img.src = url;
        img.alt = file.name;
        img.style.width = "36px";
        img.style.height = "36px";
        img.style.objectFit = "cover";
        img.style.borderRadius = "6px";

        preview.append(img);
      } else {
        preview.innerHTML = ICON_FILE;
      }

      const info = document.createElement("span");

      info.style.minWidth = "0";
      info.style.display = "flex";
      info.style.flexDirection = "column";
      info.style.overflow = "hidden";

      const filename = document.createElement("b");

      filename.textContent = file.name;
      filename.style.fontSize = "11px";
      filename.style.overflow = "hidden";
      filename.style.textOverflow = "ellipsis";
      filename.style.whiteSpace = "nowrap";

      const filesize = document.createElement("small");

      filesize.textContent = fmtSize(file.size);
      filesize.style.fontSize = "10px";

      info.append(filename, filesize);

      const remove = document.createElement("button");

      remove.type = "button";
      remove.textContent = "×";
      remove.title = "Remove " + file.name;
      remove.setAttribute("aria-label", "Remove " + file.name);

      remove.style.border = "0";
      remove.style.background = "transparent";
      remove.style.cursor = "pointer";
      remove.style.fontSize = "18px";
      remove.style.padding = "0 4px";

      remove.addEventListener("click", () => {
        pending.splice(index, 1);
        renderPending();
      });

      item.append(preview, info, remove);
      thumb.append(item);
    });

    const totalSize = pending.reduce(
      (total, file) => total + file.size,
      0
    );

    $("#pName").textContent =
      pending.length + " file(s) selected";

    $("#pSize").textContent = fmtSize(totalSize);

    pendingBox.hidden = pending.length === 0;

    refresh();
  }

  $("#attach").addEventListener("click", () => {
    fileInput.click();
  });

  $("#pRemove").addEventListener("click", () => {
    clearPending();
    msg.focus();
  });

  fileInput.addEventListener("change", () => {
    const selected = Array.from(fileInput.files || []);

    // Kosongkan agar file yang sama bisa dipilih lagi.
    fileInput.value = "";

    if (!selected.length) return;

    let added = 0;

    selected.forEach((file) => {
      if (file.size > MAX_BYTES) {
        toast(file.name + " exceeds the 25 MB limit.");
        return;
      }

      // Jangan masukkan file yang sama dua kali.
      const duplicate = pending.some((old) =>
        old.name === file.name &&
        old.size === file.size &&
        old.lastModified === file.lastModified
      );

      if (duplicate) return;

      pending.push(file);
      added++;
    });

    if (added > 0) {
      renderPending();
      msg.focus();
    }
  });

  /* ---------- Kirim pesan ---------- */

  let sendingMsg = false;

  async function submitMsg() {
    const r = current();
    const text = msg.value.trim();

    if (
      !r ||
      (!text && pending.length === 0) ||
      sendingMsg
    ) {
      return;
    }

    if (!chatToken) {
      toast("Not connected to this room yet.");
      return;
    }

    sendingMsg = true;
    sendBtn.disabled = true;

    // Salin daftar file sebelum request.
    const files = [...pending];

    try {
      // Kirim seluruh file sekaligus dalam satu request.
      const res = await DiscordApi.sendMessage(
        r.id,
        text,
        files,
        chatToken
      );

      const sid = pick(
        res,
        "pesan_id",
        "message_id",
        "id"
      );

      const id = sid != null
        ? "srv-" + sid
        : uid();

      const ts = Date.now();

      // Pesan tanpa lampiran.
      if (files.length === 0) {
        const local = {
          id,
          cid: CID,
          name: NAME,
          ts,
          text,
          file: false
        };

        post(r.id, {
          t: "msg",
          ...local
        });

        messagesOf(r).push(local);
        addMessage(local);
      }

      // Pesan dengan beberapa lampiran.
      else {
        files.forEach((file, index) => {
          const fileId = id + (index ? "-f" + index : "");

          const local = {
            id: fileId,
            cid: CID,
            name: NAME,
            ts,

            // Teks hanya ditampilkan pada lampiran pertama.
            text: index === 0 ? text : "",

            file: true,
            fname: file.name,
            size: file.size,
            mime: file.type,
            url: URL.createObjectURL(file)
          };

          // Sinkronisasi antar-tab.
          post(r.id, {
            t: "msg",
            ...local
          });

          messagesOf(r).push(local);
          addMessage(local);
        });
      }

      msg.value = "";

      fit();
      clearPending();
      toBottom();

    } catch (e) {
      toast(
        DiscordApi.errorMessage(
          (e && e.code) || "UNKNOWN"
        )
      );

      console.error("Send failed:", e);

    } finally {
      sendingMsg = false;
      refresh();
    }
  }


  $("#composer").addEventListener("submit", (e) => {
    e.preventDefault();
    submitMsg();
  });

  msg.addEventListener("input", () => {
    fit();
    refresh();
  });

  msg.addEventListener("keydown", (e) => {
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing &&
      !matchMedia("(pointer: coarse)").matches
    ) {
      e.preventDefault();
      submitMsg();
    }
  });
    /* ==========================================================
     Select room
     ========================================================== */
  const dash = $("#dash");

  function select(id) {
    const r = roomById(id);
    if (!r) return;

if (currentId !== id) {
  callState = null;
}

currentId = id;
    try {
      sessionStorage.setItem(KEY_PICK, id);
    } catch (_) {}

    openChannel(r);
    clearPending();
    dash.classList.remove("show-info", "no-pick");

    renderRail();
    renderInfo();
    renderChat();
    refreshCall();
    refresh();

    const active = railList.querySelector('[aria-current="true"]');

    if (active && active.scrollIntoView) {
      active.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  /* ---------- Render all ---------- */
  function renderAll() {
    updateOnline();

    const none = ROOMS.length === 0;
    dash.classList.toggle("is-empty", none);
    $("#emptyPanel").hidden = !none;

    if (none || !roomById(currentId)) {
      disconnectChat();
      currentId = null;
      dash.classList.toggle("no-pick", !none);
      renderRail();
      return;
    }

    dash.classList.remove("no-pick");
    select(currentId);
  }

  $("#infoBtn").addEventListener("click", () => {
    dash.classList.add("show-info");
    $("#infoBack").focus();
  });

  $("#infoBack").addEventListener("click", () => {
    dash.classList.remove("show-info");
    $("#infoBtn").focus();
  });

  /* ==========================================================
     Modal system
     ========================================================== */
  let modalEl = null;
  let modalFrom = null;

  function openModal(m, focusEl) {
    modalEl = m;
    modalFrom = document.activeElement;

    m.inert = false;
    m.setAttribute("aria-hidden", "false");
    m.classList.add("open");
    document.documentElement.classList.add("modal-open");
    $(".app").inert = true;

    requestAnimationFrame(() => {
      if (focusEl) focusEl.focus();
    });
  }

  function closeModal() {
    if (!modalEl) return;

    modalEl.classList.remove("open");
    modalEl.setAttribute("aria-hidden", "true");
    modalEl.inert = true;

    document.documentElement.classList.remove("modal-open");
    $(".app").inert = false;

    const f = modalFrom;
    modalEl = null;
    modalFrom = null;

    if (f && document.contains(f)) f.focus();
  }

  document.addEventListener("click", (e) => {
    if (!modalEl || !modalEl.contains(e.target)) return;
    if (e.target.closest("[data-close]")) closeModal();
  });

  document.addEventListener("keydown", (e) => {
    if (!modalEl) return;

    if (e.key === "Escape") {
      closeModal();
      return;
    }

    if (e.key !== "Tab") return;

    const items = [...modalEl.querySelectorAll("button, input, textarea")].filter(
      (n) => !n.disabled && !n.hidden && n.type !== "file" && n.offsetParent !== null
    );

    if (!items.length) return;

    const first = items[0];
    const last = items[items.length - 1];

    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });

  /* ==========================================================
     Create / Edit room
     ========================================================== */
  const roomModal = $("#roomModal");
  const rmName = $("#rmName");
  const rmDesc = $("#rmDesc");
  const rmActive = $("#rmActive");
  const rmDelPhoto = $("#rmDelPhoto");
  const rmErr = $("#rmErr");
  const rmField = rmName.parentElement;
  const rmPreview = $("#rmPreview");
  const rmFile = $("#rmFile");

  let editing = null;

  // undefined = unchanged
  // ""        = remove photo
  // string    = new photo data URL
  let photoChange;
  let activeDraft = true;

  const shownPhoto = () => photoChange !== undefined
    ? photoChange
    : editing ? editing.photo : "";

  function setPreview() {
    fillThumb(rmPreview, {
      name: "",
      g: editing ? editing.g : GRADS[0],
      photo: shownPhoto()
    });

    rmDelPhoto.disabled = !shownPhoto();
  }

  function setActive(on) {
    activeDraft = on;
    rmActive.setAttribute("aria-checked", String(on));
    const pill = $("#rmStatePill");
    pill.className = "status-pill " + (on ? "on" : "off");
    pill.textContent = on ? "Active" : "Inactive";
    $("#rmStateText").textContent = on
      ? "Visible to everyone"
      : "Hidden from the public room list";
  }

  function setRmError(t) {
    rmErr.textContent = t || "";
    rmField.classList.toggle("invalid", !!t);
    rmName.setAttribute("aria-invalid", t ? "true" : "false");
  }

  function openRoomModal(room) {
    editing = room || null;
    photoChange = undefined;

    $("#rmTitle").textContent = room ? "Edit room" : "Create a new room";

    $("#rmLead").hidden = !!room;
    $("#rmSave").textContent = room ? "Save" : "Create";
    rmName.value = room ? room.name : "";
    rmDesc.value = room ? room.desc || "" : "";
    $("#rmMeta").hidden = !room;

    if (room) {
      $("#rmCreated").textContent = fmtDate(room.createdAt);
      $("#rmEdited").textContent = room.updatedAt
        ? fmtDate(room.updatedAt) + (room.updatedBy ? " by @" + room.updatedBy : "")
        : "—";
    }

    setActive(room ? room.active !== false : true);
    setRmError("");
    setPreview();
    openModal(roomModal, rmName);
  }

  /* ---------- Photo thumbnail ---------- */
  function toThumb(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();

      img.onload = () => {
        const S = 240;
        const c = document.createElement("canvas");
        c.width = c.height = S;

        const g = c.getContext("2d");
        g.fillStyle = "#fff";
        g.fillRect(0, 0, S, S);

        const k = Math.max(S / img.width, S / img.height);
        const w = img.width * k;
        const h = img.height * k;

        g.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.86));
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("bad image"));
      };

      img.src = url;
    });
  }

  $("#rmPick").addEventListener("click", () => rmFile.click());

  rmFile.addEventListener("change", async () => {
    const f = rmFile.files && rmFile.files[0];
    rmFile.value = "";

    if (!f) return;

    if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) {
      setRmError("Photo format must be JPG, PNG, WEBP, or GIF.");
      return;
    }

    if (f.size > MAX_PHOTO) {
      setRmError("Maximum photo size is 8 MB.");
      return;
    }

    try {
      photoChange = await toThumb(f);
      setRmError("");
      setPreview();
    } catch (_) {
      setRmError("Unable to read the photo. Please try another file.");
    }
  });

  rmDelPhoto.addEventListener("click", () => {
    photoChange = "";
    setPreview();
  });

  rmActive.addEventListener("click", () => setActive(!activeDraft));

  rmName.addEventListener("input", () => {
    if (rmErr.textContent) setRmError("");
  });

  /* ---------- Room slug ---------- */
  function slug(s) {
    const base = s
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30);

    return base || "room";
  }
  /* ---------- API: upload room photo ---------- */
  // photoChange berisi data URL (hasil toThumb), jadi diubah dulu menjadi file
  async function apiUploadPhoto(roomId, dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const form = new FormData();
    form.append("file", blob, "room.jpg");

    // Jangan isi Content-Type sendiri, browser mengatur boundary multipart
    const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId) + "/photo", {
      method: "POST",
      headers: { Authorization: "Bearer " + (admin.token || "") },
      body: form
    });

    if (!res.ok) {
      let msg = "Photo could not be uploaded.";
      try {
        const d = await res.json();
        if (typeof d.detail === "string") msg = d.detail;
      } catch (_) {}
      throw new Error(msg);
    }

    return res.json();
  }

  /* ---------- API: update room status ---------- */
  async function apiSetStatus(roomId, aktif) {
    const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId) + "/status", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (admin.token || "")
      },
      body: JSON.stringify({ status_aktif: aktif })
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (!res.ok) {
      let msg = "Status could not be saved.";
      try {
        const d = await res.json();
        if (typeof d.detail === "string") msg = d.detail;
        else if (Array.isArray(d.detail) && d.detail[0] && d.detail[0].msg) msg = d.detail[0].msg;
      } catch (_) {}
      throw new Error(msg);
    }
  }
    /* ---------- API: update room ---------- */
  async function apiUpdateRoom(roomId, nama_room, deskripsi) {
    const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId), {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (admin.token || "")
      },
      body: JSON.stringify({ nama_room, deskripsi })
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (!res.ok) {
      let msg = "Could not update the room. Please try again.";
      try {
        const d = await res.json();
        if (typeof d.detail === "string") msg = d.detail;
      } catch (_) {}
      throw new Error(msg);
    }

    return res.json();
  }

  /* ---------- API: remove room photo ---------- */
  async function apiRemovePhoto(roomId) {
    const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId) + "/photo", {
      method: "DELETE",
      headers: { Authorization: "Bearer " + (admin.token || "") }
    });

    if (!res.ok) throw new Error("Photo could not be removed.");
    return res.json();
  }

  /* ---------- API: create room ---------- */
  async function apiCreateRoom(nama_room, deskripsi) {
    const res = await fetch(API_BASE_URL + "/rooms/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (admin.token || "")
      },
      body: JSON.stringify({ nama_room, deskripsi })
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (!res.ok) {
      let msg = "Could not create the room. Please try again.";
      try {
        const d = await res.json();
        if (typeof d.detail === "string") msg = d.detail;
      } catch (_) {}
      throw new Error(msg);
    }

    return res.json();
  }

  /* ---------- Save room ---------- */
  $("#roomForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const name = rmName.value.trim().replace(/\s+/g, " ");
    const desc = rmDesc.value.trim().slice(0, 200);

    if (name.length < 2) {
      setRmError("Room name must be at least 2 characters.");
      rmName.focus();
      return;
    }

    if (ROOMS.some((r) => r !== editing && r.name.toLowerCase() === name.toLowerCase())) {
      setRmError("This room name is already taken.");
      rmName.focus();
      return;
    }

    /* ---------- Edit existing room (backend) ---------- */
    if (editing) {
      const roomId = editing.id;
      const textChanged = editing.name !== name || (editing.desc || "") !== desc;
      const photoChanged = photoChange !== undefined;
      const statusChanged = (editing.active !== false) !== activeDraft;

      if (!textChanged && !photoChanged && !statusChanged) {
        closeModal();
        return;
      }

      const saveBtn = $("#rmSave");
      saveBtn.disabled = true;

      try {
        const problems = [];

        if (textChanged) await apiUpdateRoom(roomId, name, desc);

        if (photoChanged) {
          try {
            if (photoChange === "") await apiRemovePhoto(roomId);
            else await apiUploadPhoto(roomId, photoChange);
          } catch (perr) {
            problems.push(perr && perr.message ? perr.message : "Photo could not be saved.");
          }
        }

        if (statusChanged) {
          try {
            await apiSetStatus(roomId, activeDraft);
          } catch (serr) {
            problems.push(serr && serr.message ? serr.message : "Status could not be saved.");
          }
        }

        // Muat ulang data room dari API.
        await loadRoomsFromApi(admin.token);
        ROOMS.forEach(ensureMeta);
        ROOMS.forEach(openChannel);

        closeModal();
        currentId = roomById(roomId) ? roomId : null;
        renderAll();

        toast(
          problems.length
            ? "Room updated. " + problems.join(". ")
            : "Room updated"
        );

      } catch (err) {
        setRmError(
          err && err.message
            ? err.message
            : "Could not update the room. Please try again."
        );

      } finally {
        saveBtn.disabled = false;
      }

      return;
    }

    /* ---------- Create new room (backend) ---------- */
    const saveBtn = $("#rmSave");
    saveBtn.disabled = true;

    try {
      const created = await apiCreateRoom(name, desc);

      // Foto diunggah terpisah. Kalau gagal, room tetap sudah terbuat.
      let photoFailed = "";

      if (photoChange) {
        try {
          await apiUploadPhoto(created.room_id, photoChange);
        } catch (perr) {
          photoFailed = perr && perr.message
            ? perr.message
            : "Photo could not be uploaded.";
        }
      }

      if (!activeDraft) {
        try {
          await apiSetStatus(created.room_id, false);
        } catch (serr) {
          photoFailed =
            (photoFailed ? photoFailed + " " : "") +
            (serr && serr.message
              ? serr.message
              : "Status could not be saved.");
        }
      }

      await loadRoomsFromApi(admin.token);
      ROOMS.forEach(ensureMeta);
      ROOMS.forEach(openChannel);

      closeModal();
      currentId = String(created.room_id);
      renderAll();

      toast(
        photoFailed
          ? "Room created, but the photo failed: " + photoFailed
          : "Room “" + name + "” created"
      );

    } catch (err) {
      setRmError(
        err && err.message
          ? err.message
          : "Could not create the room. Please try again."
      );

    } finally {
      saveBtn.disabled = false;
    }
  });

  $("#addRoom").addEventListener("click", () => openRoomModal(null));
  $("#emptyAdd").addEventListener("click", () => openRoomModal(null));

  $("#editBtn").addEventListener("click", () => {
    const r = current();
    if (r) openRoomModal(r);
  });

  /* ==========================================================
     Delete room permanently
     ========================================================== */
  const delModal = $("#delModal");

  $("#delBtn").addEventListener("click", () => {
    const r = current();
    if (!r) return;

    $("#dlDesc").textContent =
      "“" + r.name + "” and all of its messages will be permanently deleted. " +
      "This can't be undone. To hide it from users instead, " +
      "set the room to Inactive.";

    openModal(delModal, $("#dlNo"));
  });

  /* ---------- API: delete room ---------- */
  async function apiDeleteRoom(roomId) {
    const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId), {
      method: "DELETE",
      headers: { Authorization: "Bearer " + (admin.token || "") }
    });

    if (res.status === 401 || res.status === 403) {
      throw new Error("Your session has expired. Please sign in again.");
    }

    if (!res.ok) {
      let msg = "Could not delete the room. Please try again.";
      try {
        const d = await res.json();
        if (typeof d.detail === "string") msg = d.detail;
      } catch (_) {}
      throw new Error(msg);
    }
  }

  $("#dlYes").addEventListener("click", async () => {
    const r = current();
    if (!r) return;

    const yes = $("#dlYes");
    yes.disabled = true;

    try {
      await apiDeleteRoom(r.id);

      const bc = channels.get(r.id);

      if (bc) {
        bc.close();
        channels.delete(r.id);
      }

      (store.get(r.id) || []).forEach((m) => {
        if (m.url && m.file) URL.revokeObjectURL(m.url);
      });

      store.delete(r.id);

      try {
        sessionStorage.removeItem(KEY_PICK);
      } catch (_) {}

      await loadRoomsFromApi(admin.token);
      ROOMS.forEach(ensureMeta);

      closeModal();
      currentId = null;
      renderAll();

      toast("Room “" + r.name + "” deleted");

    } catch (err) {
      closeModal();
      toast(
        err && err.message
          ? err.message
          : "Could not delete the room."
      );

    } finally {
      yes.disabled = false;
    }
  });
    /* ==========================================================
     Voice call
     ========================================================== */
  const callBtn = $("#callBtn");
  const callTime = $("#callTime");
  const callDot = $("#callDot");
  const callModal = $("#callModal");

  let callState = null;

  function refreshCall() {
  const r = current();

  if (!r) {
    callState = null;
  }

  const live = !!callState;

  callBtn.classList.toggle("live", live);
  callTime.hidden = !live;
  callDot.hidden = !live;

  if (live) {
    const t = formatDuration(
      Date.now() - callState.startedAt
    );

    callTime.textContent =
      (matchMedia("(max-width: 520px)").matches ? "" : "In call ") + t;

    callBtn.setAttribute(
      "aria-label",
      "Join call, ongoing for " + t
    );

    callBtn.title = "Join call";

  } else {
    callBtn.setAttribute("aria-label", "Start voice call");
    callBtn.title = "Voice call";
  }

  if (modalEl === callModal) {
    fillCallDialog();
  }
}

  function fillCallDialog() {
    const r = current();
    if (!r) return;

    const live = !!callState;

    $("#cTitle").textContent = live ? "Join call?" : "Start call?";

    $("#cDesc").textContent = live
      ? "A call in " + r.name +
        (callState.hostName
          ? " has started by @" + callState.hostName
          : " has started") +
        ". Join as @" + NAME + "?"
      : "Start a voice call in " + r.name +
        " and room members will be notified. " +
        "Make sure your microphone is ready.";

    $("#cLive").hidden = !live;

    if (live) {
      $("#cTime").textContent =
        formatDuration(Date.now() - callState.startedAt);

$("#cCount").textContent =
  " · " + Object.keys(callState.members).length + " people in the call";
    }
  }

  callBtn.addEventListener("click", () => {
    if (!current()) return;

    refreshCall();
    fillCallDialog();
    openModal(callModal, $("#cYes"));
  });

$("#cYes").addEventListener("click", () => {
  const r = current();
  if (!r) return;

  $("#cYes").disabled = true;

  const action = callState ? "join" : "start";

  try {
    sessionStorage.setItem("discordmini:session", JSON.stringify({
      room: r.id,
      username: NAME
    }));
  } catch (_) {}

  location.href =
    `call.html?id=${encodeURIComponent(r.id)}` +
    `&u=${encodeURIComponent(NAME)}` +
    `&from=admin` +
    `&action=${action}`;
});

  setInterval(refreshCall, 1000);

  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      $("#cYes").disabled = false;
      closeModal();
      refreshCall();
    }
  });

  /* ==========================================================
     Admin account settings
     ========================================================== */
  const pfModal = $("#profileModal");
  const pfUser = $("#pfUser");
  const pfName = $("#pfName");
  const pfNew = $("#pfNew");
  const pfCur = $("#pfCur");
  const pfErr = $("#pfErr");

  const setPfError = (t) => {
    pfErr.textContent = t || "";
  };

  /* ---------- Update account API ---------- */
  /* ---------- API: admin profile ---------- */
  async function adminRequest(path, body) {
    const res = await fetch(API_BASE_URL + path, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + (admin.token || "")
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      let msg = "";

      try {
        const d = await res.json();

        if (typeof d.detail === "string") {
          msg = d.detail;
        } else if (
          Array.isArray(d.detail) &&
          d.detail[0] &&
          d.detail[0].msg
        ) {
          msg = d.detail[0].msg;
        }
      } catch (_) {}

      throw new Error(
        msg || "Could not update your account. Please try again."
      );
    }

    return res.json();
  }

  /* ---------- Open profile modal ---------- */
  $("#profileBtn").addEventListener("click", () => {
    pfUser.value = USERNAME;
    pfName.value = NAME;
    pfNew.value = "";
    pfCur.value = "";

    setPfError("");
    openModal(pfModal, pfName);
  });

  /* ---------- Save profile ---------- */
  $("#profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();

    const n = pfName.value.trim().replace(/\s+/g, " ");
    const np = pfNew.value;
    const cp = pfCur.value;

    if (n.length < 2) {
      setPfError("Name must be at least 2 characters.");
      pfName.focus();
      return;
    }

    if (np && np.length < 8) {
      setPfError("New password must be at least 8 characters.");
      pfNew.focus();
      return;
    }

    const nameChanged = n !== NAME;

    if (!nameChanged && !np) {
      closeModal();
      return;
    }

    if (np && !cp) {
      setPfError("Enter your current password to change it.");
      pfCur.focus();
      return;
    }

    const btn = $("#pfSave");
    btn.disabled = true;

    let nameSaved = false;

    try {
      if (nameChanged) {
        await adminRequest("/profile/", { nama_admin: n });

        nameSaved = true;
        NAME = n;
        admin.name = n;

        store.forEach((list) => {
          list.forEach((m) => {
            if (m.cid === CID) m.name = n;
          });
        });

        if (current()) renderChat();

        try {
          sessionStorage.setItem(KEY_ADMIN, JSON.stringify(admin));
        } catch (_) {}
      }

      if (np) {
        await adminRequest("/profile/password", {
          current_password: cp,
          new_password: np
        });
      }

      closeModal();

      toast(
        np && nameChanged
          ? "Name and password updated"
          : np
            ? "Password updated"
            : "Name updated"
      );

    } catch (err) {
      const msg = err && err.message
        ? err.message
        : "Could not update your account. Please try again.";

      setPfError(
        nameSaved
          ? "Name saved, but the password was not changed: " + msg
          : msg
      );

    } finally {
      btn.disabled = false;
    }
  });

  /* ==========================================================
     Start
     ========================================================== */
  async function loadProfile() {
    try {
      const res = await fetch(API_BASE_URL + "/profile/", {
        headers: {
          Authorization: "Bearer " + (admin.token || "")
        }
      });

      if (res.status === 401 || res.status === 403) {
        try {
          sessionStorage.removeItem(KEY_ADMIN);
        } catch (_) {}

        location.replace("login.html");
        return;
      }

      if (!res.ok) return;

      const p = await res.json();
      const n = p.display_name || p.nama_admin;

      if (n) {
        NAME = n;
        admin.name = n;

        try {
          sessionStorage.setItem(KEY_ADMIN, JSON.stringify(admin));
        } catch (_) {}
      }

    } catch (_) {}
  }

  /* ==========================================================
     Start
     ========================================================== */
  (async () => {
    await loadProfile();

    try {
      await loadRoomsFromApi(admin.token);

    } catch (err) {
      console.error("Failed to load rooms:", err);

      toast(
        "Could not load rooms from the server. Showing saved data."
      );
    }

    ROOMS.forEach(ensureMeta);
    ROOMS.forEach(openChannel);

    const wanted = new URLSearchParams(location.search).get("room");
    let start = null;

    try {
      start = sessionStorage.getItem(KEY_PICK);
    } catch (_) {}

    // No automatic selection of the first room.
    currentId = roomById(wanted)
      ? wanted
      : roomById(start)
        ? start
        : null;

    if (wanted) {
      history.replaceState(null, "", location.pathname);
    }

    renderAll();
    refresh();
  })();

})();