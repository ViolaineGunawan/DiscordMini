<<<<<<< HEAD
<<<<<<< HEAD
// api.js
/* Komunikasi dengan backend. Saat USE_MOCK = true, semuanya palsu. */
const DiscordApi = (() => {
  const KEY_TOKEN = "discord_mini_client_token";
  const KEY_USER = "discord_mini_username";
  const MOCK_TAKEN = ["admin", "sia", "andi"]; // username yang "sedang dipakai" (hanya untuk tes)

  const MESSAGES = {
    USERNAME_TAKEN: "That username is already in use. Please choose another one.",
    ROOM_NOT_FOUND: "This room could not be found.",
    ROOM_INACTIVE: "This room has been deactivated.",
    INVALID_USERNAME: "That username is not valid.",
    INVALID_CLIENT_TOKEN: "Your session is no longer valid. Please join again.",
    NETWORK: "Could not connect to the server. Please try again later.",
    UNKNOWN: "Something went wrong. Please try again.",
  };

  const newId = () => (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now()) + Math.random();

  // Token lama hanya dipakai ulang kalau username-nya sama (sesuai kontrak)
  function savedTokenFor(username) {
    try {
      const u = sessionStorage.getItem(KEY_USER);
      const t = sessionStorage.getItem(KEY_TOKEN);
      if (u && t && u.trim().toLowerCase() === username.trim().toLowerCase()) return t;
    } catch (_) {}
    return null;
  }

  async function joinMock(roomId, username) {
    await new Promise((r) => setTimeout(r, 500));
    const u = username.trim();
    if (!u) throw { code: "INVALID_USERNAME" };
    if (MOCK_TAKEN.includes(u.toLowerCase())) throw { code: "USERNAME_TAKEN" };
    const cid = newId();
    return {
      client_id: cid,
      client_token: savedTokenFor(u) || newId(),
      room_id: Number(roomId),
      username: u,
      member_count: 1,
      members: [{ client_id: cid, username: u }],
    };
  }

  function joinReal(roomId, username) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(WS_BASE_URL + "/ws/chat");
      const fail = (code) => {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch (_) {}
        reject({ code: code || "UNKNOWN" });
      };
      ws.onopen = () => {
        ws.send(JSON.stringify({
          type: "join",
          data: { room_id: Number(roomId), username: username.trim(), client_token: savedTokenFor(username) },
        }));
      };
      ws.onmessage = (e) => {
        if (settled) return;
        let msg;
        try { msg = JSON.parse(e.data); } catch (_) { return; }
        if (msg.type === "joined") { settled = true; api.socket = ws; resolve(msg.data); }
        else if (msg.type === "join_error") fail(msg.data && msg.data.code);
      };
      ws.onerror = () => fail("NETWORK");
      ws.onclose = () => fail("NETWORK");
      setTimeout(() => fail("NETWORK"), 8000);
    });
  }

  const api = {
    socket: null, // dipakai langkah berikutnya (kirim pesan, dll.)
    joinRoom(roomId, username) {
      return (typeof USE_MOCK !== "undefined" && USE_MOCK) ? joinMock(roomId, username) : joinReal(roomId, username);
    },
    
        // Riwayat pesan: GET /rooms/{room_id}/messages (urut dari paling lama ke paling baru)
    async getMessages(roomId, token, limit = 50) {
      if (typeof USE_MOCK !== "undefined" && USE_MOCK) {
        await new Promise((r) => setTimeout(r, 300));
        const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
        return {
          items: [
            { pesan_id: 1, room_id: Number(roomId), username: "Sia", isi_pesan: "Halo semuanya", waktu_pesan: ago(14), waktu_diubah: null, status_dihapus: false, files: [] },
            { pesan_id: 2, room_id: Number(roomId), username: "Andi", isi_pesan: "Halo Sia, lagi bahas apa?", waktu_pesan: ago(11), waktu_diubah: null, status_dihapus: false, files: [] },
            { pesan_id: 3, room_id: Number(roomId), username: "Sia", isi_pesan: null, waktu_pesan: ago(8), waktu_diubah: null, status_dihapus: true, files: [] },
            { pesan_id: 4, room_id: Number(roomId), username: "senja_biru", isi_pesan: "Salam kenal semuanya", waktu_pesan: ago(3), waktu_diubah: null, status_dihapus: false, files: [] },
          ],
          has_more: false,
          next_before_id: null,
        };
      }
      const res = await fetch(API_BASE_URL + "/rooms/" + encodeURIComponent(roomId) + "/messages?limit=" + limit, {
        headers: { "X-Client-Token": token },
      });
      if (!res.ok) throw new Error("history " + res.status);
      return await res.json();
    },

    // Coba join lalu langsung keluar, hanya untuk memeriksa apakah username boleh dipakai
    async checkJoin(roomId, username) {
      const info = await api.joinRoom(roomId, username);
      if (api.socket) {
        try { api.socket.send(JSON.stringify({ type: "leave", data: {} })); api.socket.close(); } catch (_) {}
        api.socket = null;
      }
      return info;
    },

    errorMessage(code) { return MESSAGES[code] || MESSAGES.UNKNOWN; },
    keys: { token: KEY_TOKEN, user: KEY_USER },
  };
  return api;
})();
=======
>>>>>>> parent of 6689d00 (join room)
=======
>>>>>>> parent of 6689d00 (join room)
