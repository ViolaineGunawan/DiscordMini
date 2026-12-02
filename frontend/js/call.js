// call.js
/* ==========================================================
   Discord Mini — Real Group Voice Call

   - WebSocket untuk signaling.
   - WebRTC mesh untuk audio antarpeserta.
   - Host pertama menjadi pengendali panggilan.
   - Host End Call: mengakhiri panggilan untuk semua.
   - Peserta biasa Leave Call: hanya keluar sendiri.
   - Timer menggunakan started_at dari backend.
   - Peserta baru menginisiasi koneksi ke peserta yang sudah ada.
   ========================================================== */

(() => {
  "use strict";

  /* ==========================================================
     ELEMENTS
     ========================================================== */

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

  /* ==========================================================
     PAGE INFORMATION
     ========================================================== */

  const params = new URLSearchParams(window.location.search);

  const roomId = Number(params.get("id"));

  const room =
    typeof getRoom === "function"
      ? getRoom(params.get("id"))
      : null;

  let username = params.get("u") || "";

  try {
    const session = JSON.parse(
      sessionStorage.getItem("discordmini:session") || "{}"
    );

    username =
      username ||
      session.username ||
      session.name ||
      "";
  } catch (_) {}

  username = String(username).trim();

  const fromAdmin = params.get("from") === "admin";

  if (!room || !Number.isInteger(roomId) || roomId <= 0 || !username) {
    alert("Room atau username tidak valid.");
    window.history.back();
    return;
  }

  /* ==========================================================
     CALL STATE
     ========================================================== */

  let socket = null;
  let callInfo = null;

  let clientId = null;
  let isHost = false;
  let callConnected = false;
  let callEnded = false;
  let leaving = false;

  let startedAt = null;
  let timerInterval = null;

  let localStream = null;
  let audioContext = null;
  let analyser = null;
  let animationFrame = null;

  let muted = false;
  let micAvailable = false;

  const participants = new Map();
  const peerConnections = new Map();
  const pendingCandidates = new Map();
  const remoteAudioElements = new Map();

  const STUN_SERVERS = {
    iceServers: [
      {
        urls: "stun:stun.l.google.com:19302"
      }
    ]
  };

  /* ==========================================================
     HELPERS
     ========================================================== */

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

    socket.send(JSON.stringify({
      type,
      data
    }));

    return true;
  }

  function formatDuration(milliseconds) {
    const totalSeconds = Math.max(
      0,
      Math.floor(milliseconds / 1000)
    );

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const mm = String(minutes).padStart(2, "0");
    const ss = String(seconds).padStart(2, "0");

    if (hours > 0) {
      return (
        String(hours).padStart(2, "0") +
        ":" + mm +
        ":" + ss
      );
    }

    return mm + ":" + ss;
  }

  function updateTimer() {
    if (!startedAt || !el.timerText) return;

    el.timerText.textContent = formatDuration(
      Date.now() - startedAt
    );
  }

  function startTimer(timestamp) {
    if (!timestamp) return;

    startedAt = Number(timestamp);

    if (!Number.isFinite(startedAt)) {
      startedAt = null;
      return;
    }

    clearInterval(timerInterval);

    updateTimer();

    timerInterval = setInterval(updateTimer, 500);
  }

  function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;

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

    if (el.bigName) {
      el.bigName.textContent = username;
    }

    if (el.bigAv) {
      el.bigAv.textContent = username.charAt(0).toUpperCase();
    }

    if (el.meStatus) {
      el.meStatus.textContent = "Connecting...";
    }
  }

  function updateCallButtons() {
    if (el.endLabel) {
      el.endLabel.textContent = isHost
        ? "End Call"
        : "Leave Call";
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

  function renderParticipants() {
    if (!el.inList) return;

    const items = Array.from(participants.values());

    el.inList.innerHTML = items.map((person) => {
      const name = escapeHTML(person.username);
      const initial = escapeHTML(
        (person.username || "?").charAt(0).toUpperCase()
      );

      const self = person.client_id === clientId;

      return `
        <div class="call-member">
          <div class="call-member-avatar">${initial}</div>
          <div class="call-member-info">
            <span class="call-member-name">${name}${self ? " (You)" : ""}</span>
            <span class="call-member-status">
              ${self ? (muted ? "Muted" : "Connected") : "In call"}
            </span>
          </div>
        </div>
      `;
    }).join("");

    if (el.callList) {
      el.callList.innerHTML = `
        <div class="call-empty">
          All available participants are shown here.
        </div>
      `;
    }

    updateParticipantCount();
  }

  function addParticipant(id, name) {
    if (!id) return;

    participants.set(id, {
      client_id: id,
      username: name || "Guest"
    });

    renderParticipants();
  }

  function removeParticipant(id) {
    participants.delete(id);

    closePeerConnection(id);

    renderParticipants();
  }

  /* ==========================================================
     MICROPHONE
     ========================================================== */

  async function initializeMicrophone() {
    if (!navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia) {
      showToast("Browser tidak mendukung akses mikrofon.");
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
    if (!localStream || !window.AudioContext) return;

    try {
      audioContext = new AudioContext();

      const source = audioContext.createMediaStreamSource(
        localStream
      );

      analyser = audioContext.createAnalyser();
      analyser.fftSize = 64;

      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);

      function draw() {
        if (!analyser || !el.wave) return;

        animationFrame = requestAnimationFrame(draw);

        analyser.getByteFrequencyData(data);

        const average =
          data.reduce((sum, value) => sum + value, 0) /
          data.length;

        const level = muted ? 0 : average / 255;

        el.wave.style.setProperty(
          "--wave-level",
          String(level)
        );
      }

      draw();

    } catch (error) {
      console.error("Waveform error:", error);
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

    updateLocalStatus();
    renderParticipants();
  }

  /* ==========================================================
     WEBRTC PEER CONNECTION
     ========================================================== */

  function createPeerConnection(peerId) {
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

    audio.play().catch((error) => {
      console.warn("Autoplay blocked:", error);
      showToast("Klik halaman untuk mengaktifkan audio peserta lain.");
    });
  }

  function closePeerConnection(peerId) {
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
  }

  async function flushPendingCandidates(peerId, pc) {
    const candidates = pendingCandidates.get(peerId) || [];

    for (const candidate of candidates) {
      try {
        await pc.addIceCandidate(
          new RTCIceCandidate(candidate)
        );
      } catch (error) {
        console.warn("ICE candidate error:", error);
      }
    }

    pendingCandidates.set(peerId, []);
  }

  async function createOffer(peerId) {
    try {
      const pc = createPeerConnection(peerId);

      const offer = await pc.createOffer();

      await pc.setLocalDescription(offer);

      send("webrtc_offer", {
        target_id: peerId,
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

    if (!peerId || !data.offer) return;

    try {
      const pc = createPeerConnection(peerId);

      await pc.setRemoteDescription(
        new RTCSessionDescription(data.offer)
      );

      await flushPendingCandidates(peerId, pc);

      const answer = await pc.createAnswer();

      await pc.setLocalDescription(answer);

      send("webrtc_answer", {
        target_id: peerId,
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

    if (!peerId || !data.answer) return;

    const pc = peerConnections.get(peerId);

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

    if (!peerId || !candidate) return;

    const pc = peerConnections.get(peerId);

    if (!pc || !pc.remoteDescription) {
      if (!pendingCandidates.has(peerId)) {
        pendingCandidates.set(peerId, []);
      }

      pendingCandidates.get(peerId).push(candidate);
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

  /* ==========================================================
     CALL PARTICIPANT MANAGEMENT
     ========================================================== */

  function synchronizeParticipants(ids, peers = []) {
    participants.clear();

    participants.set(clientId, {
      client_id: clientId,
      username
    });

    peers.forEach((peer) => {
      addParticipant(
        peer.client_id,
        peer.username
      );
    });

    if (Array.isArray(ids)) {
      ids.forEach((id) => {
        if (!participants.has(id)) {
          const peer = peers.find(
            (item) => item.client_id === id
          );

          addParticipant(
            id,
            peer ? peer.username : "Participant"
          );
        }
      });
    }

    renderParticipants();
  }

  async function joinExistingCall(data) {
    isHost = false;
    callConnected = true;

    startTimer(data.started_at);

    synchronizeParticipants(
      data.participants,
      data.peers || []
    );

    updateCallButtons();

    if (el.meStatus) {
      el.meStatus.textContent = "Connected";
    }

    // Peserta baru membuat offer ke semua peserta lama.
    for (const peer of data.peers || []) {
      await createOffer(peer.client_id);
    }
  }

  function startNewCall(data) {
    isHost = data.host_id === clientId;
    callConnected = true;

    startTimer(data.started_at);

    synchronizeParticipants(
      data.participants || [clientId]
    );

    updateCallButtons();

    if (el.meStatus) {
      el.meStatus.textContent = "Connected";
    }

    showToast("Voice call started.");
  }

  /* ==========================================================
     CALL INITIALIZATION
     ========================================================== */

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

      socket.addEventListener("message", handleSocketMessage);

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

        if (data && data.host_id) {
          send("call_join");
        } else {
          send("call_start");
        }

        break;

      case "call_started":

        if (data.host_id === clientId) {
          startNewCall(data);
        }

        break;

      case "call_joined":

        joinExistingCall(data);

        break;

      case "call_already_joined":

        isHost = data.host_id === clientId;
        callConnected = true;

        startTimer(data.started_at);

        synchronizeParticipants(data.participants || []);

        updateCallButtons();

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

      case "call_left":

        leaving = true;
        finishCallPage("You left the call.");
        break;

      case "call_ended":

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
          requestCallStatus();
          break;
        }

        showToast(
          data.message || "Call operation failed."
        );

        break;

      case "error":

        showToast(
          data.message || "Server error."
        );

        break;
    }
  }

  /* ==========================================================
     CALL END / LEAVE
     ========================================================== */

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

    if (audioContext) {
      audioContext.close().catch(() => {});
      audioContext = null;
    }

    for (const peerId of Array.from(peerConnections.keys())) {
      closePeerConnection(peerId);
    }

    participants.clear();

    if (el.wave) {
      el.wave.style.setProperty("--wave-level", "0");
    }
  }

  function finishCallPage(message) {
    if (leaving) return;

    leaving = true;
    callEnded = true;

    cleanup();

    showToast(message);

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }

    setTimeout(() => {
      if (fromAdmin) {
        window.history.back();
      } else {
        window.history.back();
      }
    }, 1200);
  }

  async function endOrLeaveCall() {
    if (leaving) return;

    if (!callConnected) {
      leaving = true;
      cleanup();

      if (socket) {
        DiscordApi.closeSocket(socket, true);
      }

      window.history.back();
      return;
    }

    if (isHost) {
      send("call_end");
    } else {
      send("call_leave");
    }

    leaving = true;

    cleanup();

    // Beri kesempatan pesan terakhir dikirim ke server.
    setTimeout(() => {
      if (socket && socket.readyState !== WebSocket.CLOSED) {
        socket.close();
      }

      window.history.back();
    }, 300);
  }

  /* ==========================================================
     UI EVENTS
     ========================================================== */

  if (el.muteBtn) {
    el.muteBtn.addEventListener("click", toggleMute);
  }

  if (el.endBtn) {
    el.endBtn.addEventListener("click", endOrLeaveCall);
  }

  /* ==========================================================
     PAGE EXIT
     ========================================================== */

  window.addEventListener("pagehide", () => {
    if (leaving) return;

    leaving = true;

    cleanup();

    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.close();
    }
  });

  /* ==========================================================
     START
     ========================================================== */

  async function initialize() {
    setRoomInformation();

    updateCallButtons();

    // Dapatkan mikrofon terlebih dahulu.
    await initializeMicrophone();

    // Hubungkan ke WebSocket.
    const connected = await connectCallSocket();

    if (!connected) {
      cleanup();
      return;
    }

    // Ambil status panggilan dari backend.
    requestCallStatus();
  }

  initialize();

})();