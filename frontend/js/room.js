// room.js
/* ==========================================================
   Discord Mini — Room Chat
   Pesan antar-tab disinkronkan lewat BroadcastChannel.
   Pesan antar-browser menggunakan WebSocket dari backend.
   ========================================================== */
(async () => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const KEY_SESSION = "discordmini:session";
  const MAX_BYTES = 25 * 1024 * 1024; // 25 MB
  const CID = (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random();

  const newId = () => (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : String(Date.now()) + Math.random();

  /* ---------- Siapa & room mana ---------- */
  const params = new URLSearchParams(location.search);
  let room = getRoom(params.get("id"));

  if (!room) {
    try {
      await loadRoomsFromApi();
    } catch (_) {}

    room = getRoom(params.get("id"));
  }

  let name = "";

  try {
    const s = JSON.parse(sessionStorage.getItem(KEY_SESSION) || "null");

    if (s && room && s.room === room.id) {
      name = s.username || "";
    }
  } catch (_) {}

  if (!name) name = params.get("u") || "";

  // Tanpa room / username valid → kembali ke daftar room
  if (!room || validateUsername(name)) {
    location.replace("../index.html");
    return;
  }

  const refreshKey =
  "discordmini:refreshRoomAfterCall:" + room.id;

  if (sessionStorage.getItem(refreshKey) === "1") {
    sessionStorage.removeItem(refreshKey);
    location.reload();
    return;
  }

  try {
    sessionStorage.setItem(
      KEY_SESSION,
      JSON.stringify({ room: room.id, username: name })
    );
  } catch (_) {}

  history.replaceState(
    null,
    "",
    location.pathname + "?id=" + encodeURIComponent(room.id)
  );

  document.title = room.name + " — Discord Mini";

  /* ---------- Join ke room ---------- */
  let joined;

  try {
    joined = await DiscordApi.joinRoom(room.id, name);
  } catch (e) {
    const code = (e && e.code) || "UNKNOWN";

    location.replace(
      "../index.html?join_error=" +
      encodeURIComponent(code) +
      "&room=" +
      encodeURIComponent(room.id)
    );

    return;
  }

  try {
    sessionStorage.setItem(
      DiscordApi.keys.token,
      joined.client_token
    );

    sessionStorage.setItem(
      DiscordApi.keys.user,
      joined.username
    );
  } catch (_) {}

  /* ---------- Elemen ---------- */
  const chat = $("#chat");
  const stream = $("#stream");
  const composer = $("#composer");
  const msg = $("#msg");
  const sendBtn = $("#send");
  const fileInput = $("#file");
  const pendingBox = $("#pending");
  const toastEl = $("#toast");
  const infoModal = $("#infoModal");

  /* ---------- Helpers ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);

    if (cls) n.className = cls;
    if (text != null) n.textContent = text;

    return n;
  }

  const shortTag = (t) =>
    String(t || "")
      .replace(/[^A-Za-z0-9_-]/g, "")
      .slice(0, 8);

  const labelOf = (nm, tag) =>
    tag ? nm + " - ID:" + tag : nm;

  const PAIRS = [
    ["#cfe6ff", "#e3d4ff"],
    ["#ffd3e6", "#ffe6c9"],
    ["#c9f3e4", "#cfe6ff"],
    ["#e3d4ff", "#ffd3e6"],
    ["#ffe6c9", "#c9f3e4"],
    ["#d8c8ff", "#cfe6ff"]
  ];

  function hash(s) {
    let h = 0;

    for (const c of s) {
      h = (h * 31 + c.codePointAt(0)) >>> 0;
    }

    return h;
  }

  function initials(n) {
    const parts = n.split(/[._-]+/).filter(Boolean);
    const first = (s) => [...s][0] || "";

    const out = parts.length >= 2
      ? first(parts[0]) + first(parts[1])
      : [...n].slice(0, 2).join("");

    return out.toUpperCase();
  }

  function fmtTime(ts) {
    return new Date(ts).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    });
  }

  function fmtSize(b) {
    if (b < 1024) return b + " B";

    if (b < 1024 * 1024) {
      return Math.round(b / 1024) + " KB";
    }

    return (b / 1024 / 1024).toFixed(1) + " MB";
  }

 function kindOf(f) {
  const t = String(f.type || f.mime || "")
    .toLowerCase()
    .split(";")[0]
    .trim();

  const n = String(f.name || f.fname || "")
    .toLowerCase();

  if (
    t.startsWith("image/") ||
    /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(n)
  ) {
    return "image";
  }

  if (
    t.startsWith("audio/") ||
    /\.(mp3|m4a|wav|ogg|oga|opus|aac|flac|weba)$/i.test(n)
  ) {
    return "audio";
  }

  return "file";
}

  let toastTimer;

  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
    }, 2600);
  }

  /* ---------- Scroll ---------- */
  let pinned = true;

  chat.addEventListener("scroll", () => {
    pinned =
      chat.scrollHeight -
      chat.scrollTop -
      chat.clientHeight < 90;
  }, { passive: true });

  function toBottom() {
    chat.scrollTop = chat.scrollHeight;
    pinned = true;
  }

  /* ---------- Render pesan ---------- */
  const ICON_FILE =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';

  const ICON_DL =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';

  function imageDownloadName(m) {
  let filename = String(m.fname || "image").trim() || "image";

  const mime = String(m.mime || "")
    .toLowerCase()
    .split(";")[0]
    .trim();

  const extensions = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/bmp": ".bmp",
    "image/svg+xml": ".svg"
  };

  // Kalau nama sudah punya ekstensi, jangan tambahkan lagi.
  if (/\.[a-z0-9]{2,5}$/i.test(filename)) {
    return filename;
  }

  return filename + (extensions[mime] || "");
}
 /* ---------- Media node & download lampiran ---------- */

function mediaNode(m, kind) {
  // Lampiran dari server
  if (m.fileId != null) {
    const token = joined.client_token;

    // Kartu sementara sambil mengambil file asli
    const placeholder = el("a", "filecard");
    placeholder.href = "#";

    const ico = el("span", "f-ico");
    ico.innerHTML = ICON_FILE;

    const txt = el("span", "f-text");
    txt.append(
      el("b", null, m.fname || "file"),
      el("small", null, m.size ? fmtSize(m.size) : "")
    );

    const dl = el("span", "f-dl");
    dl.innerHTML = ICON_DL;

    placeholder.append(ico, txt, dl);

    DiscordApi.downloadFile(m.fileId, token)
      .then(async (blob) => {
        // Baca MIME dari respons download.
let mime = String(
  (blob.type && blob.type !== "application/octet-stream")
    ? blob.type
    : (m.mime || blob.type || "")
)
  .toLowerCase()
  .split(";")[0]
  .trim();

        // Jika server mengirim octet-stream, periksa isi file.
        if (!mime || mime === "application/octet-stream") {
          const bytes = new Uint8Array(
            await blob.slice(0, 16).arrayBuffer()
          );

          if (
            bytes[0] === 0x89 &&
            bytes[1] === 0x50 &&
            bytes[2] === 0x4E &&
            bytes[3] === 0x47
          ) {
            mime = "image/png";
          } else if (
            bytes[0] === 0xFF &&
            bytes[1] === 0xD8 &&
            bytes[2] === 0xFF
          ) {
            mime = "image/jpeg";
          } else if (
            bytes[0] === 0x47 &&
            bytes[1] === 0x49 &&
            bytes[2] === 0x46
          ) {
            mime = "image/gif";
          } else if (
            bytes[0] === 0x52 &&
            bytes[1] === 0x49 &&
            bytes[2] === 0x46 &&
            bytes[3] === 0x46 &&
            bytes[8] === 0x57 &&
            bytes[9] === 0x45 &&
            bytes[10] === 0x42 &&
            bytes[11] === 0x50
          ) {
            mime = "image/webp";
          } else if (
            bytes[0] === 0x42 &&
            bytes[1] === 0x4D
          ) {
            mime = "image/bmp";
          }
        }

        const url = URL.createObjectURL(
          mime && mime !== blob.type
            ? new Blob([blob], { type: mime })
            : blob
        );

        // FOTO: tampilkan preview seperti Admin.
        if (mime.startsWith("image/")) {
          const a = el("a", "media-link");

          a.href = url;
          a.download = imageDownloadName({
            ...m,
            mime
          });

          const img = new Image();
          img.alt = m.fname || "Image";
          img.decoding = "async";
          img.src = url;

          img.addEventListener("load", () => {
            if (pinned) toBottom();
          });

          a.append(img);
          placeholder.replaceWith(a);
          return;
        }

        // AUDIO
        if (mime.startsWith("audio/")) {
          const w = el("div", "audio");
          const au = document.createElement("audio");

          au.controls = true;
          au.preload = "metadata";
          au.src = url;

          w.append(
            au,
            el("p", "fname", m.fname || "Audio")
          );

          placeholder.replaceWith(w);
          return;
        }

        // FILE BIASA
        placeholder.addEventListener("click", (ev) => {
          ev.preventDefault();

          const a = document.createElement("a");
          a.href = url;
          a.download = m.fname || "file";

          document.body.append(a);
          a.click();
          a.remove();
        });
      })
      .catch((e) => {
        console.error("Attachment preview failed:", e);
        toast("Could not load attachment.");
      });

    return placeholder;
  }

  // Lampiran lokal / BroadcastChannel
  if (m.url) {
    if (kind === "image") {
      const a = el("a", "media-link");

      a.href = m.url;
      a.download = imageDownloadName(m);

      const img = new Image();
      img.alt = m.fname || "Image";
      img.decoding = "async";
      img.src = m.url;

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

      w.append(
        au,
        el("p", "fname", m.fname || "Audio")
      );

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


  /* ---------- Tambah pesan ke chat ---------- */
  function addMessage(m) {
     if (m.id && stream.querySelector('.msg[data-id="' + CSS.escape(String(m.id)) + '"]')) return;
    const mine = m.cid === CID;

    const kind = m.file
      ? kindOf({ type: m.mime, name: m.fname })
      : "text";

    const row = el(
      "div",
      "msg" + (mine ? " me" : "")
    );

    row.dataset.id = m.id || newId();
    row.dataset.name = m.name;
    row.dataset.tag = m.tag || "";

    const av = el(
      "span",
      "avatar",
      initials(m.name)
    );

    const [a1, a2] = PAIRS[
      hash(m.name) % PAIRS.length
    ];

    av.style.setProperty("--a1", a1);
    av.style.setProperty("--a2", a2);
    av.setAttribute("aria-hidden", "true");

    const col = el("div", "col");

    const bubble = el(
      "div",
      "bubble" + (kind !== "text" ? " media" : "")
    );

    if (kind !== "text") {
      bubble.append(mediaNode(m, kind));
    }

    if (m.text) {
      bubble.append(
        el(
          "div",
          kind === "text" ? "txt" : "caption",
          m.text
        )
      );
    }

    const brow = el("div", "brow");

    brow.append(bubble);

    col.append(
      el("p", "who", labelOf(m.name, m.tag)),
      brow,
      el("p", "time", fmtTime(m.ts))
    );

    row.append(av, col);
    stream.append(row);

    if (mine) {
      MsgActions.decorate(row, {
        editable: !!m.text
      });
    }

    if (m.edited) {
      MsgActions.markEdited(row);
    }

    if (mine || pinned) {
      toBottom();
    }
  }

  /* ---------- System note ---------- */
  function addNote(text) {
    const n = el("div", "note");

    n.append(el("span", null, text));
    stream.append(n);

    if (pinned) toBottom();
  }

  /* ---------- Header & hitungan ---------- */
  const tagOf = (o) =>
    shortTag(o && (
      o.sender_tag ||
      o.tag ||
      o.client_id
    ));

  const myTag = tagOf(joined);

  const members = new Map();

  ((joined && joined.members) || []).forEach((m) => {
    members.set(m.client_id, {
      name: m.username,
      tag: tagOf(m)
    });
  });

  if (!members.size) {
    members.set(
      joined.client_id || "me",
      { name, tag: myTag }
    );
  }

  function saveMembers() {
    try {
      sessionStorage.setItem(
        "discordmini:members:" + room.id,

        JSON.stringify(
          [...members.entries()].map(([id, m]) => ({
            name: m.name,
            tag: m.tag,
            me: id === joined.client_id
          }))
        )
      );
    } catch (_) {}
  }

/* ---------- Global & Room Online Counts ---------- */

let refreshingGlobalOnline = false;

async function refreshGlobalOnlineCount() {
  if (
    refreshingGlobalOnline ||
    document.visibilityState === "hidden"
  ) {
    return;
  }

  refreshingGlobalOnline = true;

  try {
    // Ambil jumlah online terbaru dari API.
    await loadRoomsFromApi();

    let total = 0;

    for (const r of ROOMS) {
      if (r.active === false) continue;

      // Room yang sedang dibuka menggunakan data
      // anggota realtime dari WebSocket.
      const count = String(r.id) === String(room.id)
        ? members.size
        : Number(r.n) || 0;

      total += Math.max(0, count);
    }

    // Update total online pada header Discord Mini.
    const totalEl = $("#totalOnline");

    if (totalEl) {
      totalEl.textContent = formatNumber(total);
    }

  } catch (err) {
    console.warn(
      "Global online count refresh failed:",
      err
    );

  } finally {
    refreshingGlobalOnline = false;
  }
}

function updateCounts() {
  const roomCount = members.size;

  // Jumlah anggota room saat ini.
  $("#rMembers").textContent = formatNumber(roomCount);

  saveMembers();

  // Perbarui total online global.
  refreshGlobalOnlineCount();

  if (infoModal.classList.contains("open")) {
    renderInfoModal();
  }
}

  fillThumb($("#rThumb"), room);
  $("#rName").textContent = room.name;

  updateCounts();
  /* ---------- Global online auto refresh ---------- */

// Refresh setiap 3 detik.
const globalOnlineTimer = setInterval(() => {
  refreshGlobalOnlineCount();
}, 3000);

// Refresh ketika tab kembali aktif.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshGlobalOnlineCount();
  }
});

  /* ---------- Helper response backend ---------- */
  const pick = (o, ...keys) => {
    for (const k of keys) {
      if (
        o &&
        o[k] !== undefined &&
        o[k] !== null
      ) {
        return o[k];
      }
    }

    return undefined;
  };

  // Waktu tanpa zona dianggap UTC
  const timeOf = (v) => {
    if (!v) return 0;

    const s = /([zZ]|[+-]\d\d:?\d\d)$/.test(String(v))
      ? String(v)
      : v + "Z";

    return Date.parse(s) || 0;
  };

 
  /* ---------- WebSocket realtime dari server ---------- */
let ws = DiscordApi.socket;
let callState = null;
let callUiReady = false;

  function attachSocketHandlers(socket) {
  if (!socket) return;
  socket.onmessage = (e) => {
      let d;

      try {
        d = JSON.parse(e.data);
      } catch (_) {
        return;
      }

      const p = (d && d.data) || {};

 
      // Member bergabung
      if (d.type === "member_joined" && p.username) {
        const clientId = pick(p, "client_id", "cid");

        if (clientId) {
          members.set(clientId, {
            name: p.username,
            tag: tagOf(p)
          });
        }

        addNote(
          "@" + labelOf(p.username, tagOf(p)) + " joined"
        );

        updateCounts();
      }

      // Member keluar
      else if (d.type === "member_left") {
        const clientId = pick(p, "client_id", "cid");
        const username = String(
          pick(p, "username", "name") || ""
        ).toLowerCase();

        const tag = tagOf(p);
        let removed = false;

        // Hapus berdasarkan client ID
        if (clientId && members.has(clientId)) {
          members.delete(clientId);
          removed = true;
        }

        // Fallback jika client ID tidak dikirim server
        if (!removed) {
          for (const [id, member] of members.entries()) {
            const sameTag =
              tag && member.tag && member.tag === tag;

            const sameName =
              username &&
              member.name.toLowerCase() === username;

            if (sameTag || sameName) {
              members.delete(id);
              removed = true;
              break;
            }
          }
        }

        if (removed) {
          updateCounts();

          const who = pick(p, "username", "name");

          if (who) {
            addNote(
              "@" + labelOf(who, tag) + " left"
            );
          }
        }

        console.log("[room member_left]", {
          payload: p,
          removed,
          remaining: members.size
        });
      }

      // Pesan baru dari server
      else if (
        d.type === "new_message" ||
        d.type === "message"
      ) {
        const sid = pick(p, "pesan_id", "message_id", "id");
        const id = "srv-" + sid;

        if (
          stream.querySelector(
            '.msg[data-id="' + CSS.escape(id) + '"]'
          )
        ) return;

        const htag = shortTag(
          pick(p, "sender_tag", "tag")
        );

        if (htag && htag === myTag) return;

        const uname = String(p.username || "unknown");
        const text = pick(p, "isi_pesan", "text") || "";

        const base = {
          cid: "srv-" + uname + htag,
          name: uname,
          tag: htag,
          ts: timeOf(
            pick(p, "waktu_pesan", "created_at")
          ) || Date.now()
        };

        const files = DiscordApi.fileList(p);

        if (!files.length) {
          addMessage({
            ...base,
            id,
            text,
            file: false
          });
        } else {
          files.forEach((f, i) => {
            addMessage({
              ...base,
              id: id + (i ? "-f" + i : ""),
              text: i === 0 ? text : "",
              file: true,
              ...f
            });
          });
        }
      }

      // Pesan diedit
      else if (d.type === "message_edited") {
        MsgActions.applyEdit(
          "srv-" + pick(
            p,
            "pesan_id",
            "message_id",
            "id"
          ),
          pick(p, "isi_pesan", "text") || "",
          p.username
        );
      }

      // Pesan dihapus
      else if (d.type === "message_deleted") {
        MsgActions.applyDelete(
          [
            "srv-" + pick(
              p,
              "pesan_id",
              "message_id",
              "id"
            )
          ],
          null
        );
      }

           

      // Status panggilan dari backend
else if (d.type === "call_status") {
  const participants = Array.isArray(p.participants)
    ? [...p.participants]
    : [];

  if (
    p &&
    p.host_id != null &&
    participants.length > 0
  ) {
    callState = {
      hostId: p.host_id,
      participants
    };
  } else {
    callState = null;
  }

  console.log("[call_status]", {
    callState,
    roomId: room.id
  });

  if (callUiReady) refreshCall();
}

      // Panggilan dimulai
      else if (d.type === "call_started") {
        const participants = Array.isArray(p.participants)
          ? [...p.participants]
          : [];

        if (
          p.host_id != null &&
          !participants.some((item) =>
            String(
              typeof item === "object"
                ? item.client_id
                : item
            ) === String(p.host_id)
          )
        ) {
          participants.push(p.host_id);
        }

        callState = p.host_id != null
          ? {
              hostId: p.host_id,
              participants
            }
          : null;

        if (callUiReady) refreshCall();
      }

      // Peserta bergabung
      else if (d.type === "call_participant_joined") {
        if (callState) {
          const id = pick(p, "client_id", "cid");

          if (id != null) {
            const exists = callState.participants.some((item) =>
              String(
                typeof item === "object"
                  ? item.client_id
                  : item
              ) === String(id)
            );

            if (!exists) {
              callState.participants.push(id);
            }
          }

          if (callUiReady) refreshCall();
        }
      }

    // Peserta keluar
else if (d.type === "call_participant_left") {
  if (callState) {
    const id = pick(p, "client_id", "cid");

    if (id != null) {
      callState.participants = callState.participants.filter((item) => {
        const participantId = typeof item === "object"
          ? item.client_id
          : item;

        return String(participantId) !== String(id);
      });
    }

    if (callState.participants.length === 0) {
      callState = null;
    }

    if (callUiReady) refreshCall();
  }
}      // Panggilan berakhir
      else if (d.type === "call_ended") {
        callState = null;

        if (callUiReady) refreshCall();
      }

      
    };
  }

  attachSocketHandlers(ws);

  let reconnecting = false;

async function reconnectChatSocket() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: "call_get"
    }));
    return;
  }

  if (reconnecting) return;

  reconnecting = true;

  try {
    const rejoined = await DiscordApi.joinRoom(
      room.id,
      name
    );

    console.log("[reconnect] join result", {
      clientId: rejoined.client_id,
      socketState: rejoined.socket
        ? rejoined.socket.readyState
        : "no socket",
      tokenReceived: !!rejoined.client_token
    });

    joined.client_token = rejoined.client_token;

    ws = rejoined.socket || DiscordApi.socket;

    attachSocketHandlers(ws);

    console.log("[reconnect] handler attached", {
      socketState: ws ? ws.readyState : "no socket"
    });

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: "call_get"
      }));
    }

  } catch (e) {
    console.error("Chat reconnect failed:", e);
    toast("Connection lost. Please refresh the page.");

  } finally {
    reconnecting = false;
  }
}
  /* ---------- BroadcastChannel antar-tab ---------- */
  const bc = "BroadcastChannel" in window
    ? new BroadcastChannel("discordmini:" + room.id)
    : null;

  function post(d) {
    try {
      if (bc) {
        bc.postMessage(d);
      }
    } catch (_) {
      toast("Message could not be sent to other tabs.");
    }
  }

  if (bc) {
    bc.onmessage = (e) => {
      const d = e.data;

      if (!d || typeof d !== "object" || d.cid === CID) {
        return;
      }

      if (
        typeof d.name !== "string" ||
        validateUsername(d.name)
      ) {
        return;
      }

      if (d.t === "msg") {
          if (ws && ws.readyState === WebSocket.OPEN) return;
        const hasFile = d.file instanceof Blob;

        addMessage({
          id: typeof d.id === "string"
            ? d.id
            : undefined,

          cid: d.cid,
          name: d.name,
          ts: Number(d.ts) || Date.now(),

          text: typeof d.text === "string"
            ? d.text.slice(0, 2000)
            : "",

          file: hasFile,

          fname: String(d.fname || "file").slice(0, 120),
          size: hasFile ? d.file.size : 0,
          mime: String(d.mime || ""),

          url: hasFile
            ? URL.createObjectURL(d.file)
            : ""
        });
      }

      else if (d.t === "edit") {
        if (
          typeof d.id === "string" &&
          typeof d.text === "string"
        ) {
          MsgActions.applyEdit(
            d.id,
            d.text.slice(0, 2000),
            d.name
          );
        }
      }

      else if (d.t === "del") {
        if (Array.isArray(d.ids)) {
          MsgActions.applyDelete(
            d.ids.filter(
              (x) => typeof x === "string"
            ),
            d.name
          );
        }
      }
    };
  }

  /* ---------- ID pesan server ---------- */
  const serverId = (id) => {
    const m = /^srv-(\d+)$/.exec(String(id));

    return m ? Number(m[1]) : null;
  };

  /* ---------- Edit & delete message ---------- */
  MsgActions.init({
    stream,
    chat,
    toast,

    onEdit: async (id, text) => {
      post({
        t: "edit",
        cid: CID,
        name,
        id,
        text
      });

      const sid = serverId(id);

      if (sid === null) return;

      try {
        await DiscordApi.editMessage(
          sid,
          text,
          joined.client_token
        );
      } catch (e) {
        toast(
          DiscordApi.errorMessage(
            (e && e.code) || "UNKNOWN"
          )
        );
      }
    },

    onDelete: async (ids) => {
      post({
        t: "del",
        cid: CID,
        name,
        ids
      });

      const sids = ids
        .map(serverId)
        .filter((x) => x !== null);

      if (!sids.length) return;

      try {
        await DiscordApi.deleteMessages(
          sids,
          joined.client_token
        );
      } catch (e) {
        toast(
          DiscordApi.errorMessage(
            (e && e.code) || "UNKNOWN"
          )
        );
      }
    }
  });

  try {
    const hist = await DiscordApi.getMessages(
      room.id,
      joined.client_token,
      50
    );

    for (const h of hist.items) {

      // Pesan yang sudah dihapus
      if (
        pick(
          h,
          "status_dihapus",
          "is_deleted",
          "deleted"
        )
      ) {
        addNote("This message was deleted");
        continue;
      }

      const id = pick(
        h,
        "pesan_id",
        "message_id",
        "id"
      );

      const uname = String(
        pick(
          h,
          "username",
          "sender_username",
          "pengirim"
        ) || "unknown"
      );

      const text =
        pick(h, "isi_pesan", "text", "content") || "";

      const ts =
        timeOf(
          pick(
            h,
            "waktu_pesan",
            "created_at",
            "waktu_dibuat"
          )
        ) || Date.now();

      const edited = pick(
        h,
        "waktu_diubah",
        "edited_at"
      );

      // Ambil daftar file dalam riwayat
const files = DiscordApi.fileList(h);
  
      const htag = shortTag(
        pick(h, "sender_tag", "tag")
      );

      const mine = htag && myTag
        ? htag === myTag
        : uname.trim().toLowerCase() ===
          name.trim().toLowerCase();

      const base = {
        cid: mine
          ? CID
          : "srv-" + uname + htag,

        name: uname,
        tag: htag,
        ts,
        edited: !!edited
      };

      // Tidak ada teks maupun lampiran
      if (!text && !files.length) {
        addNote(
          "@" + uname + " sent an attachment"
        );

        continue;
      }

      // Pesan teks biasa
      if (!files.length) {
        addMessage({
          ...base,
          id: "srv-" + id,
          text,
          file: false
        });
      }

      // Pesan yang memiliki lampiran
      else {
 
files.forEach((f, i) => {
  addMessage({
    ...base,

    id:
      "srv-" +
      id +
      (i ? "-f" + i : ""),

    text: i === 0 ? text : "",

    file: true,

    // Gunakan nama properti hasil DiscordApi.fileList()
    fileId: f.fileId,
    fname: f.fname || "file",
    size: f.size || 0,
    mime: f.mime || ""
  });
});

      }
    }

  } catch (err) {
    console.error("History failed:", err);

    toast("Could not load message history.");
  }

  addNote(
    "You joined as @" + labelOf(name, myTag)
  );

  toBottom();

  /* ---------- Input & lampiran ---------- */
    /* ---------- Input & lampiran ---------- */
  let pending = [];
  let previewUrls = [];

  function refresh() {
    sendBtn.disabled = !(
      msg.value.trim() || pending.length
    );
  }

  function fit() {
    msg.style.height = "auto";
    msg.style.height = Math.min(msg.scrollHeight, 120) + "px";
  }

  function clearPreviewUrls() {
    previewUrls.forEach((url) => URL.revokeObjectURL(url));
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

    fileInput.value = "";

    if (!selected.length) return;

    let added = 0;

    selected.forEach((file) => {
      if (file.size > MAX_BYTES) {
        toast(file.name + " exceeds the 25 MB limit.");
        return;
      }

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
  let sending = false;

  async function submit() {
    const text = msg.value.trim();

    if ((!text && pending.length === 0) || sending) {
      return;
    }

    sending = true;
    sendBtn.disabled = true;

    const files = [...pending];

    try {
      const res = await DiscordApi.sendMessage(
        room.id,
        text,
        files,
        joined.client_token
      );

      const sid = pick(
        res,
        "pesan_id",
        "message_id",
        "id"
      );

      const id = sid != null
        ? "srv-" + sid
        : newId();

      const ts = Date.now();

      // Pesan teks tanpa lampiran
      if (files.length === 0) {
        const message = {
          id,
          cid: CID,
          name,
          tag: myTag,
          ts,
          text,
          file: false
        };

        post({
          t: "msg",
          ...message
        });

        addMessage(message);
      }

      // Pesan dengan satu atau banyak lampiran
      else {
        files.forEach((file, index) => {
          const fileId = id + (index ? "-f" + index : "");
          const fileText = index === 0 ? text : "";

          // Broadcast File asli agar tab lain bisa menerima lampiran
          post({
            t: "msg",
            id: fileId,
            cid: CID,
            name,
            ts,
            text: fileText,
            file,
            fname: file.name,
            size: file.size,
            mime: file.type
          });

          // Render lampiran di chat saat ini
          addMessage({
            id: fileId,
            cid: CID,
            name,
            tag: myTag,
            ts,
            text: fileText,
            file: true,
            fname: file.name,
            size: file.size,
            mime: file.type,
            url: URL.createObjectURL(file)
          });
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
      sending = false;
      refresh();
    }
  }

  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    submit();
  });

  msg.addEventListener("input", () => {
    fit();
    refresh();
  });

  msg.addEventListener("keydown", (e) => {
    // Desktop: Enter kirim, Shift+Enter baris baru.
    // HP: Enter tetap membuat baris baru.
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.isComposing &&
      !matchMedia("(pointer: coarse)").matches
    ) {
      e.preventDefault();
      submit();
    }
  });

 /* ---------- Panggilan suara ---------- */
const callBtn = $("#callBtn");
const callTime = $("#callTime");
const callDot = $("#callDot");
const callModal = $("#callModal");
const callDialog = callModal.querySelector(".dialog");
let callLastFocus = null;


function callCountText(s) {
  const participants = s && Array.isArray(s.participants)
    ? s.participants
    : [];

  return " · " + participants.length + " people in the call";
}


function getClientName(clientId) {
  const member = members.get(clientId);
  return member ? member.name : "";
}

function refreshCall() {
  const live = !!callState;

  callBtn.classList.toggle("live", live);
  callTime.hidden = !live;
  callDot.hidden = !live;

  if (live) {
    callTime.textContent = "In call";

    callBtn.setAttribute(
      "aria-label",
      "Join ongoing call"
    );

    callBtn.title = "Join call";
  } else {
    callTime.textContent = "";

    callBtn.setAttribute(
      "aria-label",
      "Start voice call"
    );

    callBtn.title = "Voice call";
  }

  if (callModal.classList.contains("open")) {
    fillCallDialog();
  }
}

function fillCallDialog() {
  const live = !!callState;


  const hostName = live
    ? (getClientName(callState.hostId) || "another member")
    : "";


  $("#cTitle").textContent = live
    ? "Join call?"
    : "Start call?";

  $("#cDesc").textContent = live
    ? "A call in " + room.name + " has started" +
      (hostName ? " by @" + hostName : "") +
      ". Join as @" + name + "?"
    : "Start a voice call in " + room.name +
      " and room members will be notified. Make sure your microphone is ready.";

  $("#cLive").hidden = !live;

  if (live) {
    $("#cTime").textContent = "Ongoing";
    $("#cCount").textContent = callCountText(callState);
  }
}

function setBgInert(on) {
  $(".app").inert = on;
}

function openCall() {
  if (callModal.classList.contains("open")) return;

  // Minta status terbaru dari backend.
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: "call_get"
    }));
  }

  callLastFocus = callBtn;

  const yesBtn = $("#cYes");
  yesBtn.disabled = false;
  yesBtn.textContent = "Yes";

  fillCallDialog();

  callModal.inert = false;
  callModal.setAttribute("aria-hidden", "false");
  callModal.classList.add("open");

  document.documentElement.classList.add("modal-open");
  setBgInert(true);

  requestAnimationFrame(() => {
    yesBtn.focus();
  });
}

function closeCall() {
  if (!callModal.classList.contains("open")) return;

  callModal.classList.remove("open");
  callModal.setAttribute("aria-hidden", "true");
  callModal.inert = true;

  document.documentElement.classList.remove("modal-open");
  setBgInert(false);

  callBtn.focus();
}

callBtn.addEventListener("click", openCall);

callUiReady = true;
refreshCall();
// Meminta status panggilan saat halaman room dibuka.
if (ws && ws.readyState === WebSocket.OPEN) {
  ws.send(JSON.stringify({
    type: "call_get"
  }));
}
  /* ---------- Room info popup ---------- */
  function renderInfoModal() {
    fillThumb($("#iThumb"), room);

    $("#iTitle").textContent = room.name;

    $("#iDesc").textContent =
      room.desc || "No description yet.";

    $("#iCount").textContent =
      formatNumber(members.size);

    const rows = [...members.entries()]
      .sort((a, b) =>
        (b[0] === joined.client_id) -
        (a[0] === joined.client_id)
      )
      .map(([id, m]) => {
        const li = el("li");

        const av = el(
          "span",
          "avatar",
          initials(m.name)
        );

        const [a1, a2] = PAIRS[
          hash(m.name) % PAIRS.length
        ];

        av.style.setProperty("--a1", a1);
        av.style.setProperty("--a2", a2);

        av.setAttribute(
          "aria-hidden",
          "true"
        );

        li.append(
          av,

          el(
            "span",
            null,

            labelOf(m.name, m.tag) +
            (id === joined.client_id
              ? " (You)"
              : "")
          )
        );

        return li;
      });

    $("#iList").replaceChildren(...rows);
  }

  function openInfo() {
    renderInfoModal();

    infoModal.inert = false;

    infoModal.setAttribute(
      "aria-hidden",
      "false"
    );

    infoModal.classList.add("open");

    document.documentElement.classList.add(
      "modal-open"
    );

    $(".app").inert = true;
  }

  function closeInfo() {
    if (!infoModal.classList.contains("open")) {
      return;
    }

    infoModal.classList.remove("open");

    infoModal.setAttribute(
      "aria-hidden",
      "true"
    );

    infoModal.inert = true;

    document.documentElement.classList.remove(
      "modal-open"
    );

    $(".app").inert = false;

    $("#infoBtn").focus();
  }

  $("#infoBtn").addEventListener(
    "click",
    openInfo
  );

  infoModal.addEventListener("click", (e) => {
    if (
      e.target === infoModal ||
      e.target.closest("[data-close]")
    ) {
      closeInfo();
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeInfo();
    }
  });

  callModal.addEventListener("click", (e) => {
    if (e.target === callModal ||e.target.closest("[data-close]")) {
      closeCall();
    }
  });

   // Tombol No: tutup popup
  $("#cNo").addEventListener("click", (e) => {
    e.preventDefault();
    closeCall();
  });

  // Tombol Yes: masuk ke halaman panggilan

  // Tombol Yes: masuk ke halaman panggilan sesuai status terbaru.
  $("#cYes").addEventListener("click", (e) => {
    e.preventDefault();

    const yesBtn = $("#cYes");

    if (yesBtn.disabled) return;

    yesBtn.disabled = true;
    yesBtn.textContent = "Connecting...";

    const action = callState ? "join" : "start";

    location.href =
      "../pages/call.html?id=" +
      encodeURIComponent(room.id) +
      "&u=" +
      encodeURIComponent(name) +
      "&action=" +
      encodeURIComponent(action);
  });


  document.addEventListener("keydown", (e) => {
    if (!callModal.classList.contains("open")) {
      return;
    }

    if (e.key === "Escape") {
      closeCall();
      return;
    }

    if (e.key !== "Tab") return;

    const items = [
      ...callDialog.querySelectorAll("button")
    ].filter((n) => !n.disabled);

    const first = items[0];
    const last = items[items.length - 1];

    if (
      e.shiftKey &&
      document.activeElement === first
    ) {
      e.preventDefault();
      last.focus();

    } else if (
      !e.shiftKey &&
      document.activeElement === last
    ) {
      e.preventDefault();
      first.focus();
    }
  });

  /* ---------- Inisialisasi ---------- */
  refreshCall();

  setInterval(refreshCall, 1000);

  window.addEventListener("storage", (e) => {
    if (e.key === CallStore.key(room.id)) {
      refreshCall();
    }
  });

  window.addEventListener("pageshow", async (e) => {
  const refreshKey =
    "discordmini:refreshRoomAfterCall:" + room.id;

  if (sessionStorage.getItem(refreshKey) === "1") {
    sessionStorage.removeItem(refreshKey);
    location.reload();
    return;
  }

  if (e.persisted) {
    $("#cYes").disabled = false;

    closeCall();
    refreshCall();

    await reconnectChatSocket();
  }
});

  // window.addEventListener("pagehide", () => post({ t: "bye", cid: CID, name }));

  window.addEventListener("resize", () => {
    if (pinned) toBottom();
  });

  msg.focus({ preventScroll: true });

})();