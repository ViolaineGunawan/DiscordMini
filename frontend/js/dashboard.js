// dashboard.js
/* ==========================================================
   Discord Mini — Dashboard Admin
   - Data room disimpan di localStorage ("discordmini:rooms") dan
     dipakai juga oleh landing page / room chat / call.
   - Chat admin tersambung ke tab peserta (browser yang sama) lewat
     BroadcastChannel. Untuk chat antar-perangkat sungguhan, ganti
     bagian channel dengan WebSocket / backend.
   - Daftar admin & members masih data contoh (dummy).
   ========================================================== */
(() => {
  "use strict";

  const $ = (s) => document.querySelector(s);
  const KEY_ADMIN = "discordmini:admin";
  const KEY_PICK = "discordmini:adminRoom";
  const MAX_BYTES = 25 * 1024 * 1024;   // lampiran chat
  const MAX_PHOTO = 8 * 1024 * 1024;    // foto room
  const CID = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();

  /* ---------- Guard: wajib sudah login ---------- */
  let admin = null;
  try { admin = JSON.parse(sessionStorage.getItem(KEY_ADMIN) || "null"); } catch (_) {}
  if (!admin || typeof admin.user !== "string" || !admin.user) { location.replace("login.html"); return; }
  const NAME = admin.user;

  /* ---------- Helpers ---------- */
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function hash(s) { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; }
  function avatar(nm) {
    const a = el("span", "avatar", initialsOf(nm));
    const [a1, a2] = avatarPair(nm);
    a.style.setProperty("--a1", a1); a.style.setProperty("--a2", a2);
    a.setAttribute("aria-hidden", "true");
    return a;
  }
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
  function fmtSize(b) {
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return Math.round(b / 1024) + " KB";
    return (b / 1024 / 1024).toFixed(1) + " MB";
  }
  function kindOf(f) {
    const t = (f.type || "").toLowerCase(), n = (f.name || "").toLowerCase();
    if (/^image\/(png|jpe?g|gif|webp|avif|bmp)$/.test(t)) return "image"; // SVG sengaja dianggap file biasa
    if (t.startsWith("audio/")) return "audio";
    if (!t) {
      if (/\.(png|jpe?g|gif|webp|avif|bmp)$/.test(n)) return "image";
      if (/\.(mp3|m4a|wav|ogg|oga|opus|aac|flac|weba)$/.test(n)) return "audio";
    }
    return "file";
  }

  const toastEl = $("#toast");
  let toastTimer;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2800);
  }

  /* ---------- Data room (admin, members) ---------- */
  const ADMIN_POOL = ["aurora.adm", "kenzo_adm", "sari.mod", "bayu_adm", "tia.adm", "fajar_mod", "nadia-adm", "rio.mod"];
  const MEMBER_POOL = [...SAMPLE_USERS, "ayu_lestari", "gilang.p", "nova_k", "reza-m", "salsa.b", "taufik_r", "vina.s", "yoga_d",
    "zahra.n", "hendra_w", "intan.p", "joko_s", "kirana.a", "lukman_h"]; // 20 nama
  const GRADS = [["#cfe6ff", "#e3d4ff"], ["#ffd3e6", "#ffe6c9"], ["#c9f3e4", "#cfe6ff"], ["#e3d4ff", "#ffd3e6"], ["#ffe6c9", "#c9f3e4"], ["#d8c8ff", "#cfe6ff"]];

  function ensureMeta(r) {
    if (!Array.isArray(r.admins) || r.admins.length < 2) {
      const i = hash(r.id);
      r.admins = [ADMIN_POOL[i % 8], ADMIN_POOL[(i + 3) % 8]];
    }
    if (!Array.isArray(r.members)) {
      const i = hash(r.id + "m"), cnt = 6 + (i % 8);
      r.members = [];
      for (let k = 0; k < cnt; k++) r.members.push(MEMBER_POOL[(i + k * 3) % MEMBER_POOL.length]);
    }
  }
  ROOMS.forEach(ensureMeta);

  function persist() {
    ROOMS.forEach(ensureMeta);
    try { localStorage.setItem(ROOMS_KEY, JSON.stringify(ROOMS)); }
    catch (_) { toast("Changes could not be saved (browser storage is full or blocked)."); }
  }
  const roomById = (id) => ROOMS.find((r) => r.id === id) || null;

  /* ---------- State ---------- */
  let currentId = null;
  const current = () => roomById(currentId);
  const store = new Map();     // roomId -> pesan[]
  const channels = new Map();  // roomId -> BroadcastChannel

  /* ---------- Header ---------- */
  function updateOnline() { $("#totalOnline").textContent = formatNumber(ROOMS.reduce((s, r) => s + r.n, 0)); }
  $("#logout").addEventListener("click", () => {
    try { sessionStorage.removeItem(KEY_ADMIN); sessionStorage.removeItem(KEY_PICK); } catch (_) {}
    location.href = "login.html";
  });

  /* ==========================================================
     Panel 1 — rail room
     ========================================================== */
  const railList = $("#railList");
  function renderRail() {
    railList.replaceChildren(...ROOMS.map((r) => {
      const li = el("li");
      const b = el("button", "rail-btn");
      b.type = "button";
      b.dataset.id = r.id;
      b.title = r.name;
      b.setAttribute("aria-label", r.name);
      b.setAttribute("aria-current", String(r.id === currentId));
      const t = el("div", "thumb"); t.setAttribute("aria-hidden", "true");
      fillThumb(t, r);
      b.append(t);
      li.append(b);
      return li;
    }));
  }
  railList.addEventListener("click", (e) => {
    const b = e.target.closest(".rail-btn");
    if (b) select(b.dataset.id);
  });

  /* ==========================================================
     Panel 2 — informasi room
     ========================================================== */
  function personRow(nm, isAdmin) {
    const li = el("li", "prow");
    li.append(avatar(nm), el("b", null, nm));
    if (isAdmin) li.append(el("span", "badge", "Admin"));
    return li;
  }
  function renderInfo() {
    const r = current();
    if (!r) return;
    fillThumb($("#iThumb"), r);
    $("#iName").textContent = r.name;
    $("#iCount").textContent = r.members.length + " members";
    $("#adminList").replaceChildren(...r.admins.map((n) => personRow(n, true)));
    $("#memCount").textContent = r.members.length;
    $("#memList").replaceChildren(...(r.members.length ? r.members.map((n) => personRow(n, false)) : [el("li", "none-row", "There are no members in this room yet.")]));
    fillThumb($("#cThumb"), r);
    $("#cName").textContent = r.name;
    $("#cMembers").textContent = r.members.length;
  }

  /* ==========================================================
     Panel 3 — percakapan
     ========================================================== */
  const chat = $("#chat");
  const stream = $("#stream");
  const msg = $("#msg");
  const sendBtn = $("#send");
  const fileInput = $("#file");
  const pendingBox = $("#pending");

  let pinned = true;
  chat.addEventListener("scroll", () => { pinned = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90; }, { passive: true });
  function toBottom() { chat.scrollTop = chat.scrollHeight; pinned = true; }

  const ICON_FILE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>';
  const ICON_DL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>';

  function mediaNode(m, kind) {
    if (kind === "image") {
      const a = el("a", "media-link");
      a.href = m.url; a.target = "_blank"; a.rel = "noopener";
      a.setAttribute("aria-label", "Buka foto " + m.fname);
      const img = new Image();
      img.alt = m.fname; img.decoding = "async"; img.src = m.url;
      img.addEventListener("load", () => { if (pinned) toBottom(); });
      a.append(img);
      return a;
    }
    if (kind === "audio") {
      const w = el("div", "audio");
      const au = document.createElement("audio");
      au.controls = true; au.preload = "metadata"; au.src = m.url;
      w.append(au, el("p", "fname", m.fname));
      return w;
    }
    const a = el("a", "filecard");
    a.href = m.url; a.download = m.fname;
    a.setAttribute("aria-label", "Unduh " + m.fname);
    const ico = el("span", "f-ico"); ico.innerHTML = ICON_FILE;
    const txt = el("span", "f-text");
    txt.append(el("b", null, m.fname), el("small", null, fmtSize(m.size)));
    const dl = el("span", "f-dl"); dl.innerHTML = ICON_DL;
    a.append(ico, txt, dl);
    return a;
  }

  function addMessage(m) {
    const mine = m.cid === CID;
    const kind = m.file ? kindOf({ type: m.mime, name: m.fname }) : "text";
    const row = el("div", "msg" + (mine ? " me" : ""));
    const col = el("div", "col");
    const bubble = el("div", "bubble" + (kind !== "text" ? " media" : ""));
    if (kind !== "text") bubble.append(mediaNode(m, kind));
    if (m.text) bubble.append(el("div", kind === "text" ? "txt" : "caption", m.text));
    col.append(el("p", "who", m.name), bubble, el("p", "time", fmtTime(m.ts)));
    row.append(avatar(m.name), col);
    stream.append(row);
    if (mine || pinned) toBottom();
  }

  const SEED_TEXT = [
    "Halo semuanya, selamat datang di room ini!",
    "Hai! Ada yang bisa dibantu hari ini?",
    "Baru gabung nih, salam kenal ya 👋",
    "Kalau ada pertanyaan, tanya di sini saja.",
    "Siap, terima kasih infonya!",
  ];
  function seedFor(r) {
    const m = r.members;
    const out = [];
    const mk = (n, min, t) => out.push({ cid: "seed-" + n, name: n, ts: Date.now() - min * 60000, text: t, file: false });
    if (m[0]) mk(m[0], 14, SEED_TEXT[0]);
    if (m[1]) mk(m[1], 11, SEED_TEXT[2]);
    out.push({ cid: CID, name: NAME, ts: Date.now() - 8 * 60000, text: "Welcome to " + r.name + "	! If you run into any issues, let the admin know here.", file: false });
    if (m[2]) mk(m[2], 5, SEED_TEXT[4]);
    return out;
  }
  function messagesOf(r) {
    if (!store.has(r.id)) store.set(r.id, seedFor(r));
    return store.get(r.id);
  }

  function renderChat() {
    const r = current();
    if (!r) return;
    stream.replaceChildren();
    const d = el("div", "divider"); d.append(el("span", null, "Today"));
    stream.append(d);
    pinned = true;
    for (const m of messagesOf(r)) addMessage(m);
    toBottom();
  }

  /* ---------- Channel (chat dengan peserta di tab lain) ---------- */
  function openChannel(r) {
    if (channels.has(r.id) || !("BroadcastChannel" in window)) return;
    const bc = new BroadcastChannel("discordmini:" + r.id);
    channels.set(r.id, bc);
    bc.onmessage = (e) => {
      const d = e.data;
      if (!d || typeof d !== "object" || d.cid === CID || d.t !== "msg") return;
      if (typeof d.name !== "string" || validateUsername(d.name)) return;
      const hasFile = d.file instanceof Blob;
      const m = {
        cid: d.cid, name: d.name, ts: Number(d.ts) || Date.now(),
        text: typeof d.text === "string" ? d.text.slice(0, 2000) : "",
        file: hasFile, fname: String(d.fname || "file").slice(0, 120), size: hasFile ? d.file.size : 0, mime: String(d.mime || ""),
        url: hasFile ? URL.createObjectURL(d.file) : "",
      };
      messagesOf(r).push(m);
      if (currentId === r.id) addMessage(m);
    };
  }
  function post(roomId, d) {
    const bc = channels.get(roomId);
    try { if (bc) bc.postMessage(d); } catch (_) { toast("Message could not be delivered."); }
  }

  /* ---------- Input & lampiran ---------- */
  let pending = null;
  let previewUrl = "";
  function refresh() { sendBtn.disabled = !(msg.value.trim() || pending) || !current(); }
  function fit() { msg.style.height = "auto"; msg.style.height = Math.min(msg.scrollHeight, 120) + "px"; }

  function clearPending() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = ""; pending = null;
    pendingBox.hidden = true;
    $("#pThumb").replaceChildren();
    refresh();
  }
  function setPending(f) {
    clearPending();
    pending = f;
    $("#pName").textContent = f.name;
    $("#pSize").textContent = fmtSize(f.size);
    const t = $("#pThumb");
    if (kindOf(f) === "image") {
      previewUrl = URL.createObjectURL(f);
      const img = new Image(); img.alt = ""; img.src = previewUrl;
      t.replaceChildren(img);
    } else t.innerHTML = ICON_FILE;
    pendingBox.hidden = false;
    refresh();
    msg.focus();
  }

  $("#attach").addEventListener("click", () => fileInput.click());
  $("#pRemove").addEventListener("click", () => { clearPending(); msg.focus(); });
  fileInput.addEventListener("change", () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = "";
    if (!f) return;
    if (f.size > MAX_BYTES) { toast("Maximum file size is 25 MB."); return; }
    setPending(f);
  });

  function submitMsg() {
    const r = current();
    const text = msg.value.trim();
    if (!r || (!text && !pending)) return;
    const m = { t: "msg", cid: CID, name: NAME, ts: Date.now(), text };
    if (pending) { m.file = pending; m.fname = pending.name; m.size = pending.size; m.mime = pending.type; }
    post(r.id, m);
    const local = { cid: CID, name: NAME, ts: m.ts, text, file: !!pending, fname: m.fname, size: m.size, mime: m.mime, url: pending ? URL.createObjectURL(pending) : "" };
    messagesOf(r).push(local);
    addMessage(local);
    msg.value = ""; fit();
    clearPending();
    toBottom();
  }
  $("#composer").addEventListener("submit", (e) => { e.preventDefault(); submitMsg(); });
  msg.addEventListener("input", () => { fit(); refresh(); });
  msg.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !matchMedia("(pointer: coarse)").matches) { e.preventDefault(); submitMsg(); }
  });

  /* ==========================================================
     Pilih room
     ========================================================== */
  const dash = $("#dash");
  function select(id) {
    const r = roomById(id);
    if (!r) return;
    currentId = id;
    try { sessionStorage.setItem(KEY_PICK, id); } catch (_) {}
    openChannel(r);
    clearPending();
    dash.classList.remove("show-info");
    renderRail();
    renderInfo();
    renderChat();
    refreshCall();
    refresh();
    const active = railList.querySelector('[aria-current="true"]');
    if (active && active.scrollIntoView) active.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function renderAll() {
    updateOnline();
    dash.classList.toggle("is-empty", ROOMS.length === 0);
    $("#emptyPanel").hidden = ROOMS.length !== 0;
    if (!ROOMS.length) { currentId = null; renderRail(); return; }
    if (!roomById(currentId)) currentId = ROOMS[0].id;
    select(currentId);
  }

  $("#infoBtn").addEventListener("click", () => { dash.classList.add("show-info"); $("#infoBack").focus(); });
  $("#infoBack").addEventListener("click", () => { dash.classList.remove("show-info"); $("#infoBtn").focus(); });

  /* ==========================================================
     Modal (buat/edit, hapus, call)
     ========================================================== */
  let modalEl = null, modalFrom = null;
  function openModal(m, focusEl) {
    modalEl = m; modalFrom = document.activeElement;
    m.inert = false;
    m.setAttribute("aria-hidden", "false");
    m.classList.add("open");
    document.documentElement.classList.add("modal-open");
    $(".app").inert = true;
    requestAnimationFrame(() => focusEl && focusEl.focus());
  }
  function closeModal() {
    if (!modalEl) return;
    modalEl.classList.remove("open");
    modalEl.setAttribute("aria-hidden", "true");
    modalEl.inert = true;
    document.documentElement.classList.remove("modal-open");
    $(".app").inert = false;
    const f = modalFrom; modalEl = null; modalFrom = null;
    if (f && document.contains(f)) f.focus();
  }
  document.addEventListener("click", (e) => {
    if (!modalEl || !modalEl.contains(e.target)) return;
    if (e.target.closest("[data-close]")) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (!modalEl) return;
    if (e.key === "Escape") { closeModal(); return; }
    if (e.key !== "Tab") return;
    const items = [...modalEl.querySelectorAll("button, input")].filter((n) => !n.disabled && !n.hidden && n.type !== "file" && n.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ---------- Buat / edit room ---------- */
  const roomModal = $("#roomModal");
  const rmName = $("#rmName"), rmErr = $("#rmErr"), rmField = rmName.parentElement;
  const rmPreview = $("#rmPreview"), rmFile = $("#rmFile");
  let editing = null;      // room yang sedang diedit (null = buat baru)
  let photoData = null;    // foto baru (data URL)

  const CAMERA = '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.500"/></svg>';
  function setPreview(src, g) {
    rmPreview.style.setProperty("--g1", g[0]); rmPreview.style.setProperty("--g2", g[1]);
    if (src) {
      const img = new Image(); img.alt = ""; img.src = src;
      rmPreview.replaceChildren(img);
    } else {
      const s = el("span"); s.style.cssText = "position:relative;z-index:1;color:#4a5478;display:grid;place-items:center";
      s.innerHTML = CAMERA;
      rmPreview.replaceChildren(s);
    }
  }
  function setRmError(t) {
    rmErr.textContent = t || "";
    rmField.classList.toggle("invalid", !!t);
    rmName.setAttribute("aria-invalid", t ? "true" : "false");
  }

  function openRoomModal(room) {
    editing = room || null;
    photoData = null;
    $("#rmTitle").textContent = room ? "Edit room" : "Create a new room";
    $("#rmLead").textContent = room ? "Edit name or photo of this room." : "Add a name and photo to make this room easy to recognize.";
    $("#rmSave").textContent = room ? "Save" : "Create room";
    rmName.value = room ? room.name : "";
    setRmError("");
    setPreview(room ? room.photo : null, room ? room.g : GRADS[0]);
    openModal(roomModal, rmName);
  }

  // Foto → kotak 240×240 (JPEG) agar ringan disimpan
  function toThumb(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const S = 240, c = document.createElement("canvas");
        c.width = c.height = S;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, S, S);
        const k = Math.max(S / img.width, S / img.height), w = img.width * k, h = img.height * k;
        g.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.86));
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("bad image")); };
      img.src = url;
    });
  }

  $("#rmPick").addEventListener("click", () => rmFile.click());
  rmFile.addEventListener("change", async () => {
    const f = rmFile.files && rmFile.files[0];
    rmFile.value = "";
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(f.type)) { setRmError("Photo format must be JPG, PNG, WEBP, or GIF."); return; }
    if (f.size > MAX_PHOTO) { setRmError("Maximum photo size is 8 MB."); return; }
    try {
      photoData = await toThumb(f);
      setRmError("");
      setPreview(photoData, editing ? editing.g : GRADS[0]);
    } catch (_) { setRmError("Unable to read the photo. Please try another file."); }
  });
  rmName.addEventListener("input", () => { if (rmErr.textContent) setRmError(""); });

  function slug(s) {
    const base = s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
    return base || "room";
  }

  $("#roomForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = rmName.value.trim().replace(/\s+/g, " ");
    if (name.length < 2) { setRmError("Room name must be at least 2 characters."); rmName.focus(); return; }
    if (ROOMS.some((r) => r !== editing && r.name.toLowerCase() === name.toLowerCase())) { setRmError("This room name is already taken."); rmName.focus(); return; }

    if (editing) {
      editing.name = name;
      if (photoData) editing.photo = photoData;
      persist();
      closeModal();
      renderRail(); renderInfo();
      toast("Room updated");
      return;
    }
    let id = slug(name) + "-" + Math.random().toString(36).slice(2, 6);
    while (roomById(id)) id = slug(name) + "-" + Math.random().toString(36).slice(2, 6);
    const room = {
      id, name, n: 0,
      g: GRADS[hash(id) % GRADS.length],
      photo: photoData || "https://picsum.photos/seed/dm-" + id + "/240/240",
      admins: [NAME, "moderator"],
      members: [],
    };
    ROOMS.push(room);
    persist();
    closeModal();
    currentId = id;
    renderAll();
    toast("Room “" + name + "” created");
  });

  $("#addRoom").addEventListener("click", () => openRoomModal(null));
  $("#emptyAdd").addEventListener("click", () => openRoomModal(null));
  $("#editBtn").addEventListener("click", () => { const r = current(); if (r) openRoomModal(r); });

  /* ---------- Hapus room ---------- */
  const delModal = $("#delModal");
  $("#delBtn").addEventListener("click", () => {
    const r = current();
    if (!r) return;
    $("#dlDesc").textContent = "Room “" + r.name + "” will be removed from the list along with its conversation. This action cannot be undone.";
    openModal(delModal, $("#dlNo"));
  });
  $("#dlYes").addEventListener("click", () => {
    const r = current();
    if (!r) return;
    const idx = ROOMS.indexOf(r);
    ROOMS.splice(idx, 1);
    const bc = channels.get(r.id); if (bc) { bc.close(); channels.delete(r.id); }
    store.delete(r.id);
    persist();
    closeModal();
    currentId = ROOMS.length ? ROOMS[Math.min(idx, ROOMS.length - 1)].id : null;
    renderAll();
    toast("Room “" + r.name + "” deleted");
  });

  /* ==========================================================
     Panggilan suara (Start / Join call)
     ========================================================== */
  const callBtn = $("#callBtn"), callTime = $("#callTime"), callDot = $("#callDot"), callModal = $("#callModal");
  let callState = null;

  function refreshCall() {
    const r = current();
    callState = r ? CallStore.get(r.id) : null;
    const live = !!callState;
    callBtn.classList.toggle("live", live);
    callTime.hidden = !live;
    callDot.hidden = !live;
    if (live) {
      const t = formatDuration(Date.now() - callState.startedAt);
      callTime.textContent = t;
      callBtn.setAttribute("aria-label", "Join call, ongoing for " + t);
      callBtn.title = "Join call";
    } else {
      callBtn.setAttribute("aria-label", "Start voice call");
      callBtn.title = "Voice call";
    }
    if (modalEl === callModal) fillCallDialog();
  }
  function fillCallDialog() {
    const r = current();
    if (!r) return;
    const live = !!callState;
    $("#cTitle").textContent = live ? "Join call?" : "Start call?";
    $("#cDesc").textContent = live
      ? "A call in " + r.name + " has started. Join as @" + NAME + "?"
      : "Start a voice call in " + r.name + " and room members will be notified. Make sure your microphone is ready.";
    $("#cLive").hidden = !live;
    if (live) {
      $("#cTime").textContent = formatDuration(Date.now() - callState.startedAt);
      $("#cCount").textContent = " · " + Object.keys(callState.members).length + " people in the call";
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
    try { sessionStorage.setItem("discordmini:session", JSON.stringify({ room: r.id, username: NAME })); } catch (_) {}
    location.href = "call.html?id=" + encodeURIComponent(r.id) + "&u=" + encodeURIComponent(NAME) + "&from=admin";
  });
  setInterval(refreshCall, 1000);
  window.addEventListener("storage", (e) => { const r = current(); if (r && e.key === CallStore.key(r.id)) refreshCall(); });
  window.addEventListener("pageshow", (e) => { if (e.persisted) { $("#cYes").disabled = false; closeModal(); refreshCall(); } });

  /* ---------- Mulai ---------- */
  ROOMS.forEach(openChannel);
  const wanted = new URLSearchParams(location.search).get("room");
  let start = null;
  try { start = sessionStorage.getItem(KEY_PICK); } catch (_) {}
  currentId = roomById(wanted) ? wanted : (roomById(start) ? start : (ROOMS[0] ? ROOMS[0].id : null));
  if (wanted) history.replaceState(null, "", location.pathname);
  renderAll();
  refresh();
})();