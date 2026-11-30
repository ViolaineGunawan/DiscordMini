
// api.js
/* ==========================================================
   Discord Mini — API Communication
   - Supports Mock Mode and Real Backend.
   - Room joining and username validation.
   - Message history, edit, and delete.
   - Admin profile updates.
   ========================================================== */

const DiscordApi = (() => {
  "use strict";

  const KEY_TOKEN = "discord_mini_client_token";
  const KEY_USER = "discord_mini_username";

  const MOCK_TAKEN = ["admin", "sia", "andi"];

  const MESSAGES = {
    USERNAME_TAKEN: "That username is already in use. Please choose another one.",
    ROOM_NOT_FOUND: "This room could not be found.",
    ROOM_INACTIVE: "This room has been deactivated.",
    INVALID_USERNAME: "That username is not valid.",
    INVALID_CLIENT_TOKEN: "Your session is no longer valid. Please join again.",
    NETWORK: "Could not connect to the server. Please try again later.",
    UNKNOWN: "Something went wrong. Please try again.",
  };

  const newId = () =>
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : String(Date.now()) + Math.random();

  const isMock = () =>
    typeof USE_MOCK !== "undefined" && USE_MOCK;

  const api = {
    socket: null,

    /* ======================================================
       TOKEN MANAGEMENT
       ====================================================== */

    savedTokenFor(username) {
      try {
        const u = sessionStorage.getItem(KEY_USER);
        const t = sessionStorage.getItem(KEY_TOKEN);

        if (
          u &&
          t &&
          u.trim().toLowerCase() === username.trim().toLowerCase()
        ) {
          return t;
        }
      } catch (_) {}

      return null;
    },

    saveSession(username, token) {
      try {
        sessionStorage.setItem(KEY_USER, username);
        sessionStorage.setItem(KEY_TOKEN, token);
      } catch (_) {}
    },

    clearSession() {
      try {
        sessionStorage.removeItem(KEY_USER);
        sessionStorage.removeItem(KEY_TOKEN);
      } catch (_) {}
    },

    /* ======================================================
       HTTP HELPER
       ====================================================== */

    async request(path, options = {}) {
      const res = await fetch(API_BASE_URL + path, options);

      let data = {};

      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok) {
        const error = new Error(
          data.message ||
          data.detail ||
          MESSAGES.UNKNOWN
        );

        error.status = res.status;
        error.code = data.code || "UNKNOWN";

        throw error;
      }

      return data;
    },

    /* ======================================================
       JOIN ROOM
       ====================================================== */

    async joinMock(roomId, username) {
      await new Promise((r) => setTimeout(r, 500));

      const u = username.trim();

      if (!u) {
        throw { code: "INVALID_USERNAME" };
      }

      if (MOCK_TAKEN.includes(u.toLowerCase())) {
        throw { code: "USERNAME_TAKEN" };
      }

      const cid = newId();
      const token = api.savedTokenFor(u) || newId();

      return {
        client_id: cid,
        client_token: token,
        room_id: Number(roomId),
        username: u,
        member_count: 1,
        members: [
          {
            client_id: cid,
            username: u,
          },
        ],
      };
    },

    joinReal(roomId, username) {
      return new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;

        const ws = new WebSocket(WS_BASE_URL + "/ws/chat");

        const fail = (code) => {
          if (settled) return;

          settled = true;

          if (timer) clearTimeout(timer);

          try {
            ws.close();
          } catch (_) {}

          reject({
            code: code || "UNKNOWN",
          });
        };

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: "join",
              data: {
                room_id: Number(roomId),
                username: username.trim(),
                client_token: api.savedTokenFor(username),
              },
            })
          );
        };

        ws.onmessage = (e) => {
          if (settled) return;

          let msg;

          try {
            msg = JSON.parse(e.data);
          } catch (_) {
            return;
          }

          if (msg.type === "joined") {
            settled = true;

            if (timer) clearTimeout(timer);

            api.socket = ws;

            const info = msg.data;

            if (info.client_token) {
              api.saveSession(username.trim(), info.client_token);
            }

            resolve(info);
          } else if (msg.type === "join_error") {
            fail(msg.data && msg.data.code);
          }
        };

        ws.onerror = () => fail("NETWORK");
        ws.onclose = () => {
          if (!settled) fail("NETWORK");
        };

        timer = setTimeout(() => {
          fail("NETWORK");
        }, 8000);
      });
    },

    joinRoom(roomId, username) {
      return isMock()
        ? api.joinMock(roomId, username)
        : api.joinReal(roomId, username);
    },

    /* ======================================================
       CHECK USERNAME
       Try joining and immediately leave.
       ====================================================== */

    async checkJoin(roomId, username) {
      const info = await api.joinRoom(roomId, username);

      if (api.socket) {
        try {
          api.socket.send(
            JSON.stringify({
              type: "leave",
              data: {},
            })
          );

          api.socket.close();
        } catch (_) {}

        api.socket = null;
      }

      return info;
    },

    /* ======================================================
       MESSAGE HISTORY
       GET /rooms/{room_id}/messages
       ====================================================== */

    async getMessages(roomId, token, limit = 50) {
      if (isMock()) {
        await new Promise((r) => setTimeout(r, 300));

        const ago = (min) =>
          new Date(Date.now() - min * 60000).toISOString();

        return {
          items: [
            {
              pesan_id: 1,
              room_id: Number(roomId),
              username: "Sia",
              isi_pesan: "Hello everyone!",
              waktu_pesan: ago(14),
              waktu_diubah: null,
              status_dihapus: false,
              files: [],
            },
            {
              pesan_id: 2,
              room_id: Number(roomId),
              username: "Andi",
              isi_pesan: "Hey Sia, what are we talking about?",
              waktu_pesan: ago(11),
              waktu_diubah: null,
              status_dihapus: false,
              files: [],
            },
            {
              pesan_id: 3,
              room_id: Number(roomId),
              username: "Sia",
              isi_pesan: null,
              waktu_pesan: ago(8),
              waktu_diubah: null,
              status_dihapus: true,
              files: [],
            },
            {
              pesan_id: 4,
              room_id: Number(roomId),
              username: "senja_biru",
              isi_pesan: "Nice to meet you all!",
              waktu_pesan: ago(3),
              waktu_diubah: null,
              status_dihapus: false,
              files: [],
            },
          ],

          has_more: false,
          next_before_id: null,
        };
      }

      return api.request(
        "/rooms/" +
          encodeURIComponent(roomId) +
          "/messages?limit=" +
          encodeURIComponent(limit),
        {
          method: "GET",
          headers: {
            "X-Client-Token": token,
          },
        }
      );
    },

    /* ======================================================
       EDIT MESSAGE
       PATCH /rooms/{room_id}/messages/{message_id}

       Server must verify message ownership.
       ====================================================== */

    async editMessage(roomId, messageId, text, token) {
      if (isMock()) {
        await new Promise((r) => setTimeout(r, 200));

        return {
          success: true,
          pesan_id: messageId,
          isi_pesan: text,
          waktu_diubah: new Date().toISOString(),
        };
      }

      return api.request(
        "/rooms/" +
          encodeURIComponent(roomId) +
          "/messages/" +
          encodeURIComponent(messageId),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Client-Token": token,
          },
          body: JSON.stringify({
            isi_pesan: text,
          }),
        }
      );
    },

    /* ======================================================
       DELETE MESSAGE
       DELETE /rooms/{room_id}/messages/{message_id}

       Server must verify message ownership.
       ====================================================== */

    async deleteMessage(roomId, messageId, token) {
      if (isMock()) {
        await new Promise((r) => setTimeout(r, 200));

        return {
          success: true,
          pesan_id: messageId,
        };
      }

      return api.request(
        "/rooms/" +
          encodeURIComponent(roomId) +
          "/messages/" +
          encodeURIComponent(messageId),
        {
          method: "DELETE",
          headers: {
            "X-Client-Token": token,
          },
        }
      );
    },

    /* ======================================================
       DELETE MULTIPLE MESSAGES
       ====================================================== */

    async deleteMessages(roomId, messageIds, token) {
      const results = [];

      for (const id of messageIds) {
        results.push(
          await api.deleteMessage(roomId, id, token)
        );
      }

      return results;
    },

    /* ======================================================
       ADMIN PROFILE
       PATCH /auth/me

       Update username and/or password.
       Requires current password.
       ====================================================== */

    async updateProfile(body, adminToken) {
      if (isMock()) {
        await new Promise((r) => setTimeout(r, 500));

        if (body.current_password !== "admin123") {
          throw new Error("Current password is incorrect.");
        }

        return {
          success: true,
          username: body.username,
        };
      }

      try {
        return await api.request("/auth/me", {
          method: "PATCH",

          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + (adminToken || ""),
          },

          body: JSON.stringify({
            username: body.username,
            current_password: body.current_password,
            new_password: body.new_password || null,
          }),
        });
      } catch (err) {
        if (err.status === 401 || err.status === 403) {
          throw new Error("Current password is incorrect.");
        }

        if (err.status === 409) {
          throw new Error("That username is already taken.");
        }

        throw new Error(
          "Could not update your account. Please try again."
        );
      }
    },

    /* ======================================================
       ERROR MESSAGES
       ====================================================== */

    errorMessage(code) {
      return MESSAGES[code] || MESSAGES.UNKNOWN;
    },

    /* ======================================================
       STORAGE KEYS
       ====================================================== */

    keys: {
      token: KEY_TOKEN,
      user: KEY_USER,
    },
  };

  return api;
})();
