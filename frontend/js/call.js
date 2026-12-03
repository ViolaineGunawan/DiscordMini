// call.js
/* ==========================================================
   Discord Mini — Real Group Voice Call
   - WebSocket signaling
   - WebRTC mesh audio
   - Host End Call, participant Leave Call
   - Explicit action: start / join
   ========================================================== */

(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const el = {
    rThumb: $("rThumb"),
    rName: $("rName"),
    rMembers: $("rMembers"),
    totalOnline: $("totalOnline"),
    bigAv: $("bigAv"),
    bigName: $("bigName"),
    meStatus: $("meStatus"),
    wave: $("wave"),
    muteBtn: $("muteBtn"),
    muteLabel: $("muteLabel"),
    endBtn: $("endBtn"),
    endLabel: $("endLabel"),
    inList: $("inList"),
    inCount2: $("inCount2"),
    callList: $("callList"),
    callingCount2: $("callingCount2"),
    timerText: $("timerText"),
    menu: $("menu"),
    toast: $("toast")
  };

  const params = new URLSearchParams(location.search);
  const roomId = Number(params.get("id"));
  const action = params.get("action");

  const room = typeof getRoom === "function"
    ? getRoom(params.get("id"))
    : null;

  let username = params.get("u") || "";

  try {
    const session = JSON.parse(
      sessionStorage.getItem("discordmini:session") || "{}"
    );
    username = username || session.username || session.name || "";
  } catch (_) {}

  username = String(username).trim();
  const fromAdmin = params.get("from") === "admin";

  if (
    !room ||
    !Number.isInteger(roomId) ||
    roomId <= 0 ||
    !username ||
    !["start", "join"].includes(action)
  ) {
    alert("Room, username, atau aksi panggilan tidak valid.");
    history.back();
    return;
  }

  let socket = null;
  let callInfo = null;
  let clientId = null;
  let isHost = false;
  let callConnected = false;
  let callEnded = false;
  let leaving = false;
  let operationSent = false;
  let startedAt = null;
  let timerInterval = null;

  let localStream = null;
  let audioContext = null;
  let analyser = null;
  let animationFrame = null;
  let waveformSource = null;

  let muted = false;
  let micAvailable = false;

  const participants = new Map();
  const peerConnections = new Map();
  const pendingCandidates = new Map();
  const remoteAudioElements = new Map();
const remoteAudioAnalyzers = new Map();
let remoteAnimationFrame = null;
  const STUN_SERVERS = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" }
    ]
  };

  function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function showToast(message) {
    if (!el.toast) {
      console.log(message);
      return;
    }

    el.toast.textContent = message;
    el.toast.classList.add("show");

    clearTimeout(showToast.timeout);

    showToast.timeout = setTimeout(() => {
      el.toast.classList.remove("show");
    }, 2500);
  }

  function send(type, data = {}) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    socket.send(JSON.stringify({ type, data }));
    return true;
  }

  function formatDuration(milliseconds) {
    const total = Math.max(0, Math.floor(milliseconds / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");

    return hours > 0
      ? String(hours).padStart(2, "0") + ":" + mm + ":" + ss
      : mm + ":" + ss;
  }

  function parseTimestamp(value) {
    if (value == null || value === "") return null;

    if (typeof value === "number" || /^\d+$/.test(String(value))) {
      const number = Number(value);
      if (!Number.isFinite(number)) return null;
      return number < 1e12 ? number * 1000 : number;
    }

    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function updateTimer() {
    if (!startedAt || !el.timerText) return;

    el.timerText.textContent = formatDuration(
      Date.now() - startedAt
    );
  }

  function startTimer(timestamp) {
    const parsed = parseTimestamp(timestamp);
    console.log("Timer timestamp:", timestamp);
console.log("Timer selisih:", Date.now() - parsed);
    if (!parsed) return;

    startedAt = parsed;

    clearInterval(timerInterval);
    updateTimer();

    timerInterval = setInterval(updateTimer, 500);
  }

  function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    startedAt = null;

    if (el.timerText) {
      el.timerText.textContent = "00:00";
    }
  }

  function setRoomInformation() {
    if (el.rName) {
      el.rName.textContent = room.name || room.nama_room || "Room";
    }

    if (el.rMembers) {
      el.rMembers.textContent = "Voice Channel";
    }

    if (el.bigName) el.bigName.textContent = username;

    if (el.bigAv) {
      el.bigAv.textContent = username.charAt(0).toUpperCase();
    }

    if (el.meStatus) {
      el.meStatus.textContent = "Connecting...";
    }
  }

  function updateCallButtons() {
    if (el.endLabel) {
      el.endLabel.textContent = isHost ? "End Call" : "Leave Call";
    }
  }

  function updateParticipantCount() {
    const count = participants.size;

    if (el.inCount2) {
      el.inCount2.textContent = count;
    }

    if (el.rMembers) {
      el.rMembers.textContent = count + " in call";
    }

    if (el.totalOnline) {
      el.totalOnline.textContent = count;
    }

    if (el.callingCount2) {
      el.callingCount2.textContent = "0";
    }
  }

  function updateLocalStatus() {
    if (!el.meStatus) return;

    if (!micAvailable) {
      el.meStatus.textContent = "Microphone unavailable";
    } else if (muted) {
      el.meStatus.textContent = "Muted";
    } else {
      el.meStatus.textContent = "Connected";
    }
  }

  /* ==========================================================
     PARTICIPANT RENDERING
     Menggunakan class dari call.css:
     .urow, .avatar, .uinfo, .eq, .mic-off, .empty-row
     ========================================================== */

  function renderParticipants() {
  if (!el.inList) return;

  const memberList = Array.from(participants.values());

  if (memberList.length === 0) {
    el.inList.innerHTML = `
      <li class="empty-row">
        No participants in this call yet.
      </li>
    `;
  } else {
    el.inList.innerHTML = memberList.map((person) => {
      const personName = String(person.username || "Guest");
      const name = escapeHTML(personName);

      const initial = escapeHTML(
        personName.charAt(0).toUpperCase()
      );

      const self =
        String(person.client_id) === String(clientId);

      const personId = escapeHTML(String(person.client_id));

      // Status mute berlaku untuk semua peserta.
      const isMuted = Boolean(person.muted);

      const status = isMuted ? "Muted" : "In call";

      return `
        <li class="urow" data-client-id="${personId}">
          <div class="avatar">
            ${initial}
          </div>

          <div class="uinfo">
            <b>
              ${name}${self ? " (You)" : ""}
            </b>

            <small class="${isMuted ? "bad" : ""}">
              ${status}
            </small>
          </div>

          ${
            isMuted
              ? `
                <span class="mic-off" title="Microphone muted">
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="1" y1="1" x2="23" y2="23"></line>
                    <path d="M9 9v3a3 3 0 0 0 5.12 2.12"></path>
                    <path d="M15 9.34V5a3 3 0 0 0-5.94-.6"></path>
                    <path d="M17 16.95A7 7 0 0 1 5 12v-2"></path>
                    <path d="M19 10v2a7 7 0 0 1-.13 1.35"></path>
                    <line x1="12" y1="19" x2="12" y2="23"></line>
                    <line x1="8" y1="23" x2="16" y2="23"></line>
                  </svg>
                </span>
              `
              : `
                <div class="eq" aria-label="Audio indicator">
                  <i></i>
                  <i></i>
                  <i></i>
                  <i></i>
                </div>
              `
          }
        </li>
      `;
    }).join("");
  }

  if (el.callList) {
    el.callList.innerHTML = `
      <li class="empty-row">
        All available participants are shown here.
      </li>
    `;
  }

  updateParticipantCount();
}

function addParticipant(id, name, isMuted = false) {
  if (id == null) return;

  const key = String(id);
  const existing = participants.get(key);

  participants.set(key, {
    client_id: key,
    username: name || existing?.username || "Guest",
    muted: Boolean(isMuted)
  });

  renderParticipants();
}

  function removeParticipant(id) {
    if (id == null) return;

    participants.delete(String(id));

    closePeerConnection(String(id));

    renderParticipants();
  }

  /* ---------- MICROPHONE ---------- */

  async function initializeMicrophone() {
    if (
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      showToast("Browser tidak mendukung akses mikrofon.");
      updateLocalStatus();
      return;
    }

    try {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });

      micAvailable = true;

      localStream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });

      setupWaveform();

    } catch (error) {
      console.error("Microphone error:", error);

      micAvailable = false;

      showToast(
        "Mikrofon tidak tersedia. Kamu tetap bisa mendengarkan."
      );
    }

    updateLocalStatus();
  }

  function setupWaveform() {
    if (!localStream || !el.wave) return;

    if (!el.wave.querySelector("i")) {
      const fragment = document.createDocumentFragment();

      for (let i = 0; i < 35; i++) {
        fragment.appendChild(document.createElement("i"));
      }

      el.wave.appendChild(fragment);
    }

    const bars = Array.from(el.wave.querySelectorAll("i"));

    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) return;

    try {
      audioContext = new AudioContextClass();

      analyser = audioContext.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.75;

      waveformSource =
        audioContext.createMediaStreamSource(localStream);

      waveformSource.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);

      function draw() {
        if (!analyser || !el.wave || callEnded) return;

        animationFrame = requestAnimationFrame(draw);

        if (audioContext && audioContext.state === "suspended") {
          return;
        }

        analyser.getByteFrequencyData(data);

        const average = data.reduce(
          (sum, value) => sum + value,
          0
        ) / Math.max(1, data.length);

        const level = muted ? 0 : average / 255;

        bars.forEach((bar, index) => {
          const value = data[index % data.length] / 255;

          const height = muted
            ? 0.05
            : Math.max(
                0.05,
                Math.min(1, value * 2.5 + level * 0.25)
              );

          bar.style.transform = `scaleY(${height})`;
        });

      if (el.bigAv) {
  el.bigAv.classList.toggle(
    "speaking",
    !muted && level > 0.08
  );
}

setParticipantSpeaking(
  clientId,
  !muted && level > 0.08
);
      }

      draw();

    } catch (error) {
      console.error("Waveform initialization failed:", error);
    }
  }

  async function resumeAudioContext() {
    if (audioContext && audioContext.state === "suspended") {
      try {
        await audioContext.resume();
      } catch (error) {
        console.warn("AudioContext resume failed:", error);
      }
    }
  }

  function toggleMute() {
  muted = !muted;

  if (localStream) {
    localStream.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
  }

  if (el.muteLabel) {
    el.muteLabel.textContent = muted ? "Unmute" : "Mute";
  }

  if (el.muteBtn) {
    el.muteBtn.classList.toggle("muted", muted);
  }

  // Update status diri sendiri secara langsung.
  if (clientId != null && participants.has(String(clientId))) {
    participants.set(String(clientId), {
      ...participants.get(String(clientId)),
      muted
    });
  }

  // Kirim perubahan status ke backend.
  const sent = send("call_mute", {
    muted
  });

  if (!sent && callConnected) {
    showToast("Gagal menyinkronkan status microphone.");
  }

  resumeAudioContext();

  updateLocalStatus();
  renderParticipants();
}
/* ---------- PARTICIPANT VOICE ACTIVITY ---------- */

function setParticipantSpeaking(id, speaking) {
  if (id == null || !el.inList) return;

  const rows = el.inList.querySelectorAll(".urow");

  rows.forEach((row) => {
    if (row.dataset.clientId === String(id)) {
      row.classList.toggle("talking", speaking);
    }
  });
}

function setupRemoteAudioAnalysis(peerId, stream) {
  if (!stream) return;

  const AudioContextClass =
    window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) return;

  try {
    if (!audioContext) {
      audioContext = new AudioContextClass();
    }

    const old = remoteAudioAnalyzers.get(String(peerId));

    if (old) {
      try {
        old.source.disconnect();
        old.analyser.disconnect();
      } catch (_) {}

      remoteAudioAnalyzers.delete(String(peerId));
    }

    const analyser = audioContext.createAnalyser();

    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.75;

    const source =
      audioContext.createMediaStreamSource(stream);

    source.connect(analyser);

    remoteAudioAnalyzers.set(String(peerId), {
      analyser,
      source,
      data: new Uint8Array(analyser.fftSize)
    });

    monitorRemoteParticipants();

  } catch (error) {
    console.error("Remote audio analysis error:", error);
  }
}

function monitorRemoteParticipants() {
  if (remoteAnimationFrame) return;

  function monitor() {
    remoteAnimationFrame = null;

    if (callEnded || leaving) return;

    remoteAudioAnalyzers.forEach((item, peerId) => {
      const { analyser, data } = item;

      analyser.getByteTimeDomainData(data);

      let sum = 0;

      for (let i = 0; i < data.length; i++) {
        const normalized = (data[i] - 128) / 128;
        sum += normalized * normalized;
      }

      const volume = Math.sqrt(sum / data.length);

      setParticipantSpeaking(
        peerId,
        volume > 0.035
      );
    });

    if (remoteAudioAnalyzers.size > 0) {
      remoteAnimationFrame = requestAnimationFrame(monitor);
    }
  }

  remoteAnimationFrame = requestAnimationFrame(monitor);
}
  /* ---------- WEBRTC ---------- */

  function createPeerConnection(peerId) {
    peerId = String(peerId);

    if (peerConnections.has(peerId)) {
      return peerConnections.get(peerId);
    }

    const pc = new RTCPeerConnection(STUN_SERVERS);

    peerConnections.set(peerId, pc);
    pendingCandidates.set(peerId, []);

    if (localStream) {
      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });
    } else {
      pc.addTransceiver("audio", {
        direction: "recvonly"
      });
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate) return;

      send("webrtc_ice_candidate", {
        target_id: peerId,
        candidate: event.candidate.toJSON()
      });
    };

    pc.ontrack = (event) => {
      attachRemoteAudio(peerId, event.streams[0]);
    };

    pc.onconnectionstatechange = () => {
      if (
        pc.connectionState === "failed" ||
        pc.connectionState === "closed"
      ) {
        closePeerConnection(peerId);
      }
    };

    return pc;
  }

  function attachRemoteAudio(peerId, stream) {
    if (!stream) return;

    let audio = remoteAudioElements.get(peerId);

    if (!audio) {
      audio = document.createElement("audio");

      audio.autoplay = true;
      audio.playsInline = true;
      audio.dataset.peerId = peerId;
      audio.style.display = "none";

      document.body.appendChild(audio);

      remoteAudioElements.set(peerId, audio);
    }

    audio.srcObject = stream;
setupRemoteAudioAnalysis(peerId, stream);
    audio.play().catch((error) => {
      console.warn("Autoplay blocked:", error);

      showToast(
        "Klik halaman untuk mengaktifkan audio peserta lain."
      );
    });
  }

  function closePeerConnection(peerId) {
    peerId = String(peerId);

    const pc = peerConnections.get(peerId);

    if (pc) {
      pc.ontrack = null;
      pc.onicecandidate = null;

      pc.close();

      peerConnections.delete(peerId);
    }

    pendingCandidates.delete(peerId);

    const audio = remoteAudioElements.get(peerId);

    if (audio) {
      audio.pause();
      audio.srcObject = null;
      audio.remove();

      remoteAudioElements.delete(peerId);
    }
    const remoteAnalyzer =
  remoteAudioAnalyzers.get(peerId);

if (remoteAnalyzer) {
  try {
    remoteAnalyzer.source.disconnect();
    remoteAnalyzer.analyser.disconnect();
  } catch (_) {}

  remoteAudioAnalyzers.delete(peerId);
}

setParticipantSpeaking(peerId, false);
  }

  async function flushPendingCandidates(peerId, pc) {
    const candidates =
      pendingCandidates.get(String(peerId)) || [];

    for (const candidate of candidates) {
      try {
        await pc.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch (error) {
        console.warn("ICE candidate error:", error);
      }
    }

    pendingCandidates.set(String(peerId), []);
  }

  async function createOffer(peerId) {
    try {
      const pc = createPeerConnection(peerId);

      const offer = await pc.createOffer();

      await pc.setLocalDescription(offer);

      send("webrtc_offer", {
        target_id: String(peerId),
        offer: {
          type: pc.localDescription.type,
          sdp: pc.localDescription.sdp
        }
      });

    } catch (error) {
      console.error("Create offer error:", error);

      showToast("Gagal membuat koneksi ke peserta.");
    }
  }

  async function handleOffer(data) {
    const peerId = data.from_id;

    if (peerId == null || !data.offer) return;

    try {
      const pc = createPeerConnection(peerId);

      await pc.setRemoteDescription(
        new RTCSessionDescription(data.offer)
      );

      await flushPendingCandidates(peerId, pc);

      const answer = await pc.createAnswer();

      await pc.setLocalDescription(answer);

      send("webrtc_answer", {
        target_id: String(peerId),
        answer: {
          type: pc.localDescription.type,
          sdp: pc.localDescription.sdp
        }
      });

    } catch (error) {
      console.error("Handle offer error:", error);

      showToast("Gagal menerima koneksi peserta.");
    }
  }

  async function handleAnswer(data) {
    const peerId = data.from_id;

    if (peerId == null || !data.answer) return;

    const pc = peerConnections.get(String(peerId));

    if (!pc) return;

    try {
      await pc.setRemoteDescription(
        new RTCSessionDescription(data.answer)
      );

      await flushPendingCandidates(peerId, pc);

    } catch (error) {
      console.error("Handle answer error:", error);
    }
  }

  async function handleIceCandidate(data) {
    const peerId = data.from_id;
    const candidate = data.candidate;

    if (peerId == null || !candidate) return;

    const key = String(peerId);
    const pc = peerConnections.get(key);

    if (!pc || !pc.remoteDescription) {
      if (!pendingCandidates.has(key)) {
        pendingCandidates.set(key, []);
      }

      pendingCandidates.get(key).push(candidate);

      return;
    }

    try {
      await pc.addIceCandidate(
        new RTCIceCandidate(candidate)
      );

    } catch (error) {
      console.warn("Add ICE candidate error:", error);
    }
  }

  /* ---------- PARTICIPANTS ---------- */

function synchronizeParticipants(ids, peers = []) {
  participants.clear();

  if (clientId != null) {
    participants.set(String(clientId), {
      client_id: String(clientId),
      username,
      muted
    });
  }

  peers.forEach((peer) => {
    if (peer && peer.client_id != null) {
      addParticipant(
        peer.client_id,
        peer.username,
        peer.muted
      );
    }
  });

  if (Array.isArray(ids)) {
    ids.forEach((item) => {
      const id =
        typeof item === "object" && item !== null
          ? item.client_id
          : item;

      if (id == null) return;

      if (!participants.has(String(id))) {
        const peer = peers.find(
          (p) => String(p.client_id) === String(id)
        );

        addParticipant(
          id,
          peer ? peer.username : "Participant",
          peer ? peer.muted : false
        );
      }
    });
  }

  renderParticipants();
}

  async function joinExistingCall(data) {
    isHost = String(data.host_id) === String(clientId);
    callConnected = true;

    startTimer(data.started_at);

    synchronizeParticipants(
      data.participants || [],
      data.peers || []
    );

    updateCallButtons();
    updateLocalStatus();

    for (const peer of data.peers || []) {
      if (peer.client_id != null) {
        await createOffer(peer.client_id);
      }
    }
  }

  function startNewCall(data) {
    isHost = String(data.host_id) === String(clientId);
    callConnected = true;

    startTimer(data.started_at);

    synchronizeParticipants(
      data.participants || [clientId],
      data.peers || []
    );

    updateCallButtons();
    updateLocalStatus();

    showToast("Voice call started.");
  }

  /* ---------- SOCKET ---------- */

  async function connectCallSocket() {
    try {
      callInfo = await DiscordApi.joinRoom(
        roomId,
        username,
        { separate: true }
      );

      socket = callInfo.socket;
      clientId = callInfo.client_id;

      if (!socket) {
        throw new Error("WebSocket tidak tersedia.");
      }

      socket.addEventListener(
        "message",
        handleSocketMessage
      );

      socket.addEventListener("close", () => {
        if (!leaving && !callEnded) {
          showToast("Koneksi ke server terputus.");
          cleanup();
        }
      });

      socket.addEventListener("error", () => {
        if (!leaving && !callEnded) {
          showToast("Terjadi masalah pada koneksi server.");
        }
      });

      return true;

    } catch (error) {
      console.error("WebSocket connection error:", error);

      showToast("Gagal terhubung ke server.");

      return false;
    }
  }

  function requestCallStatus() {
    send("call_get");
  }

  function performRequestedAction(data) {
    if (operationSent || leaving || callEnded) return;

    const active = data && data.host_id != null;

    if (action === "start") {
      if (active) {
        showToast(
          "Call sudah dimulai oleh anggota lain. Kembali ke room dan pilih Join Call."
        );

        setTimeout(() => {
          finishCallPage("Call is already active.");
        }, 1200);

        return;
      }

      operationSent = send("call_start");

      if (!operationSent) {
        showToast("Gagal memulai panggilan. Coba lagi.");
      }

      return;
    }

    if (action === "join") {
      if (!active) {
        showToast(
          "Belum ada panggilan aktif di room ini."
        );

        setTimeout(() => {
          finishCallPage("No active call found.");
        }, 1200);

        return;
      }

      operationSent = send("call_join");

      if (!operationSent) {
        showToast("Gagal bergabung ke panggilan. Coba lagi.");
      }
    }
  }

  function handleSocketMessage(event) {
    let message;

    try {
      message = JSON.parse(event.data);
    } catch (_) {
      return;
    }

    const data = message.data || {};

    switch (message.type) {
      case "call_status":
        performRequestedAction(data);
        break;

case "call_started":
  if (String(data.host_id) === String(clientId)) {
    startNewCall(data);
  } else if (!callConnected) {
    showToast("Voice call started. You can join the call.");
  }
  break;

      case "call_joined":
        joinExistingCall(data);
        break;
      case "call_already_joined":
        isHost = String(data.host_id) === String(clientId);
        callConnected = true;

        startTimer(data.started_at);

        synchronizeParticipants(
          data.participants || [],
          data.peers || []
        );

        updateCallButtons();
        updateLocalStatus();
        break;
      case "call_participant_joined":
        addParticipant(
          data.client_id,
          data.username
        );
        break;

      case "call_participant_left":
        removeParticipant(data.client_id);
        break;
case "call_participant_mute_changed": {
  const participantId = String(data.client_id);

  const participant = participants.get(participantId);

  if (participant) {
    participants.set(participantId, {
      ...participant,
      muted: Boolean(data.muted)
    });

    renderParticipants();
  }

  break;
}
            case "call_left":
        sessionStorage.setItem(
          "discordmini:refreshRoomAfterCall:" + roomId,
          "1"
        );

        finishCallPage("You left the call.");
        break;

      case "call_ended":
        sessionStorage.setItem(
          "discordmini:refreshRoomAfterCall:" + roomId,
          "1"
        );

        callEnded = true;

        finishCallPage(
          data.reason === "host_disconnected"
            ? "Host disconnected. The call has ended."
            : "The call has ended."
        );
        break;

      case "webrtc_offer":
        handleOffer(data);
        break;

      case "webrtc_answer":
        handleAnswer(data);
        break;

      case "webrtc_ice_candidate":
        handleIceCandidate(data);
        break;

      case "call_error":
        if (data.code === "CALL_ALREADY_ACTIVE") {
          showToast(
            "Call sudah aktif. Kembali ke room untuk bergabung."
          );

          setTimeout(() => {
            finishCallPage("Call is already active.");
          }, 1200);

          break;
        }

        if (data.code === "CALL_NOT_FOUND") {
          showToast(
            "Panggilan sudah berakhir atau tidak ditemukan."
          );

          setTimeout(() => {
            finishCallPage("Call not found.");
          }, 1200);

          break;
        }

        showToast(
          data.message || "Call operation failed."
        );
        break;

      case "error":
        showToast(data.message || "Server error.");
        break;
    }
    
  }

  /* ---------- CLEANUP / END / LEAVE ---------- */

  function cleanup() {
    stopTimer();

    if (animationFrame) {
      cancelAnimationFrame(animationFrame);
      animationFrame = null;
    }

    if (localStream) {
      localStream.getTracks().forEach((track) => {
        track.stop();
      });

      localStream = null;
    }

    if (waveformSource) {
      try {
        waveformSource.disconnect();
      } catch (_) {}

      waveformSource = null;
    }

    if (audioContext) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }

    analyser = null;

    for (const peerId of Array.from(peerConnections.keys())) {
      closePeerConnection(peerId);
    }

    participants.clear();

    if (el.wave) {
      el.wave.style.setProperty("--wave-level", "0");

      el.wave.querySelectorAll("i").forEach((bar) => {
        bar.style.transform = "scaleY(0.05)";
      });
    }

    if (el.bigAv) {
      el.bigAv.classList.remove("speaking");
    }
    if (remoteAnimationFrame) {
  cancelAnimationFrame(remoteAnimationFrame);
  remoteAnimationFrame = null;
}

remoteAudioAnalyzers.clear();
  }

  function finishCallPage(message) {
    if (leaving && !callEnded) return;

    

    leaving = true;
    callEnded = true;

    cleanup();

    showToast(message);

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }

    setTimeout(() => {
      history.back();
    }, 1200);
  }

  async function endOrLeaveCall() {
    if (leaving) return;

    await resumeAudioContext();

    if (!callConnected) {
      leaving = true;

      cleanup();

      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }

      history.back();

      return;
    }

    const sent = isHost
      ? send("call_end")
      : send("call_leave");

        if (!sent) {
      showToast(
        "Koneksi terputus. Tidak dapat mengirim permintaan."
      );

      return;
    }

    sessionStorage.setItem(
      "discordmini:refreshRoomAfterCall:" + roomId,
      "1"
    );

    leaving = true;

    cleanup();

    setTimeout(() => {
      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }

      history.back();
    }, 500);
  }

  /* ---------- UI EVENTS ---------- */

  if (el.muteBtn) {
    el.muteBtn.addEventListener("click", async () => {
      await resumeAudioContext();
      toggleMute();
    });
  }

  if (el.endBtn) {
    el.endBtn.addEventListener(
      "click",
      endOrLeaveCall
    );
  }

  document.addEventListener(
    "click",
    resumeAudioContext,
    { once: true }
  );

  /* ---------- PAGE EXIT ---------- */

  window.addEventListener("pagehide", () => {
    if (leaving) return;

    leaving = true;

    cleanup();

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }
  });

  /* ---------- INITIALIZE ---------- */

  async function initialize() {
    setRoomInformation();
    updateCallButtons();

    await initializeMicrophone();

    const connected = await connectCallSocket();

    if (!connected) {
      cleanup();
      return;
    }

    requestCallStatus();
  }

  initialize();

})();