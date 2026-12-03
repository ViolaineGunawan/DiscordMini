// api.js
// Discord Mini — API Communication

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
    UNKNOWN: "Something went wrong. Please try again."
  };

  const newId = () =>
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : String(Date.now()) + Math.random();

  const isMock = () =>
    typeof USE_MOCK !== "undefined" && USE_MOCK;

  const api = {
    socket: null,
    _blobCache: new Map(),

    /* TOKEN MANAGEMENT */

    savedTokenFor(username) {
      try {
        const u = sessionStorage.getItem(KEY_USER);
        const t = sessionStorage.getItem(KEY_TOKEN);

        if (u && t &&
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

    /* HTTP HELPER */

    async request(path, options = {}) {
      const res = await fetch(API_BASE_URL + path, options);

      let data = {};

      try {
        data = await res.json();
      } catch (_) {}

      if (!res.ok) {
        let msg = data.message || MESSAGES.UNKNOWN;

        if (typeof data.detail === "string") {
          msg = data.detail;
        } else if (
          Array.isArray(data.detail) &&
          data.detail[0] &&
          data.detail[0].msg
        ) {
          msg = data.detail[0].msg;
        }

        const error = new Error(msg);
        error.status = res.status;
        error.code =
          data.code ||
          (data.detail && data.detail.code) ||
          "UNKNOWN";

        throw error;
      }

      return data;
    },

    /* FILE DOWNLOAD */

    async downloadFile(fileId, token) {
      if (isMock()) {
        return new Blob(["mock file"], { type: "text/plain" });
      }

      const res = await fetch(
        API_BASE_URL +
          "/messages/files/" +
          encodeURIComponent(fileId) +
          "/download",
        {
          headers: {
            "X-Client-Token": token
          }
        }
      );

      if (!res.ok) {
        const error = new Error(MESSAGES.UNKNOWN);

        error.status = res.status;
        error.code =
          res.status === 401 || res.status === 403
            ? "INVALID_CLIENT_TOKEN"
            : "UNKNOWN";

        throw error;
      }

      return await res.blob();
    },

    async fileBlobUrl(fileId, token, mime = "") {
      const key = String(fileId);

      if (api._blobCache.has(key)) {
        return api._blobCache.get(key);
      }

      const downloadedBlob = await api.downloadFile(fileId, token);

      const blob = mime
        ? new Blob([downloadedBlob], { type: mime })
        : downloadedBlob;

      const url = URL.createObjectURL(blob);

      api._blobCache.set(key, url);

      return url;
    },

    fileList(h) {
      const files = Array.isArray(h && h.files) ? h.files : [];

      const pick = (object, ...keys) => {
        for (const key of keys) {
          if (
            object &&
            object[key] != null &&
            object[key] !== ""
          ) {
            return object[key];
          }
        }

        return undefined;
      };

      return files
        .map((file) => {
          const fname = String(
            pick(
              file,
              "nama_file",
              "filename",
              "file_name",
              "nama",
              "name"
            ) || "file"
          );

          const mime = String(
            pick(
              file,
              "tipe_file",
              "mime_type",
              "content_type",
              "mime",
              "file_type",
              "mimeType",
              "type"
            ) || ""
          ).toLowerCase();

          const extension =
            fname.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] || "";

          const mimeByExtension = {
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".gif": "image/gif",
            ".webp": "image/webp",
            ".avif": "image/avif",
            ".bmp": "image/bmp",
            ".mp3": "audio/mpeg",
            ".wav": "audio/wav",
            ".ogg": "audio/ogg",
            ".m4a": "audio/mp4",
            ".opus": "audio/opus"
          };

          return {
            fileId: pick(file, "file_id", "id"),
            fname,
            size:
              Number(
                pick(file, "ukuran_file", "size", "file_size")
              ) || 0,
            mime: mime || mimeByExtension[extension] || ""
          };
        })
        .filter((file) => file.fileId != null);
    },

    /* JOIN ROOM */

    async joinMock(roomId, username) {
      await new Promise((resolve) => setTimeout(resolve, 500));

      const cleanName = username.trim();

      if (!cleanName) {
        throw { code: "INVALID_USERNAME" };
      }

      if (MOCK_TAKEN.includes(cleanName.toLowerCase())) {
        throw { code: "USERNAME_TAKEN" };
      }

      const clientId = newId();
      const token = api.savedTokenFor(cleanName) || newId();

      return {
        client_id: clientId,
        client_token: token,
        room_id: Number(roomId),
        username: cleanName,
        member_count: 1,
        members: [
          {
            client_id: clientId,
            username: cleanName
          }
        ]
      };
    },

    joinReal(roomId, username, options = {}) {
      return new Promise((resolve, reject) => {
        let settled = false;
        let timer = null;

        const ws = new WebSocket(WS_BASE_URL + "/ws/chat");

        const fail = (code) => {
          if (settled) return;

          settled = true;

          if (timer) {
            clearTimeout(timer);
          }

          try {
            ws.close();
          } catch (_) {}

          reject({ code: code || "UNKNOWN" });
        };

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: "join",
              data: {
                room_id: Number(roomId),
                username: username.trim(),
                client_token: api.savedTokenFor(username),
                connection_type: options.separate ? "call" : "chat"
              }
            })
          );
        };

        ws.onmessage = (event) => {
          let message;

          try {
            message = JSON.parse(event.data);
          } catch (_) {
            return;
          }

          if (message.type === "joined" && !settled) {
            settled = true;

            if (timer) {
              clearTimeout(timer);
            }

            if (!options.separate) {
              api.socket = ws;
            }

            const info = message.data;

            if (info.client_token) {
              api.saveSession(username.trim(), info.client_token);
            }

            resolve({
              ...info,
              socket: ws
            });

            return;
          }

          if (message.type === "join_error" && !settled) {
            fail(
              message.data && message.data.code
            );

            return;
          }

          // Event setelah joined tetap diterima.
          if (settled && typeof options.onMessage === "function") {
            options.onMessage(message);
          }
        };

        ws.onerror = () => {
          if (!settled) {
            fail("NETWORK");
          }
        };

        ws.onclose = () => {
          if (!settled) {
            fail("NETWORK");
          }
        };

        timer = setTimeout(() => {
          fail("NETWORK");
        }, 8000);
      });
    },

    async joinRoom(roomId, username, options = {}) {
      if (isMock()) {
        return api.joinMock(roomId, username);
      }

      return api.joinReal(roomId, username, options);
    },

    /* CLOSE WEBSOCKET */

    closeSocket(socket = api.socket, sendLeave = true) {
      if (!socket) return;

      try {
        if (
          sendLeave &&
          socket.readyState === WebSocket.OPEN
        ) {
          socket.send(
            JSON.stringify({
              type: "leave",
              data: {}
            })
          );
        }
      } catch (_) {}

      try {
        socket.close();
      } catch (_) {}

      if (api.socket === socket) {
        api.socket = null;
      }
    },

    /* CHECK USERNAME */

    async checkJoin(roomId, username) {
      const info = await api.joinRoom(roomId, username);

      if (info.socket) {
        api.closeSocket(info.socket);
      } else if (api.socket) {
        api.closeSocket(api.socket);
      }

      return info;
    },

    /* MESSAGE HISTORY */

    async getMessages(roomId, token, limit = 50) {
      if (isMock()) {
        await new Promise((resolve) => setTimeout(resolve, 300));

        const ago = (minutes) =>
          new Date(Date.now() - minutes * 60000).toISOString();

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
              files: []
            },
            {
              pesan_id: 2,
              room_id: Number(roomId),
              username: "Andi",
              isi_pesan: "Hey Sia, what are we talking about?",
              waktu_pesan: ago(11),
              waktu_diubah: null,
              status_dihapus: false,
              files: []
            }
          ],
          has_more: false,
          next_before_id: null
        };
      }

      const data = await api.request(
        "/messages/" +
          encodeURIComponent(roomId) +
          "?limit=" +
          encodeURIComponent(limit),
        {
          method: "GET",
          headers: {
            "X-Client-Token": token
          }
        }
      );

      const items = Array.isArray(data)
        ? data
        : (data && (data.items || data.messages || data.data)) || [];

      return {
        items,
        has_more: !!(data && data.has_more),
        next_before_id:
          (data && data.next_before_id) || null
      };
    },

    /* SEND MESSAGE */

    async sendMessage(roomId, text, files, token) {
      if (isMock()) {
        await new Promise((resolve) => setTimeout(resolve, 150));
        return { success: true };
      }

      const form = new FormData();

      if (text) {
        form.append("text", text);
      }

      const fileList = Array.isArray(files)
        ? files
        : files
          ? [files]
          : [];

      fileList.forEach((file) => {
        form.append("files", file, file.name);
      });

      return api.request(
        "/messages/" +
          encodeURIComponent(roomId) +
          "/send",
        {
          method: "POST",
          headers: {
            "X-Client-Token": token
          },
          body: form
        }
      );
    },

    /* EDIT MESSAGE */

    async editMessage(messageId, text, token) {
      if (isMock()) {
        await new Promise((resolve) => setTimeout(resolve, 200));

        return {
          success: true,
          pesan_id: messageId,
          isi_pesan: text
        };
      }

      return api.request(
        "/messages/" + encodeURIComponent(messageId),
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Client-Token": token
          },
          body: JSON.stringify({ text })
        }
      );
    },

    /* DELETE MESSAGE */

    async deleteMessage(messageId, token) {
      if (isMock()) {
        await new Promise((resolve) => setTimeout(resolve, 200));

        return {
          success: true,
          pesan_id: messageId
        };
      }

      return api.request(
        "/messages/" + encodeURIComponent(messageId),
        {
          method: "DELETE",
          headers: {
            "X-Client-Token": token
          }
        }
      );
    },

    /* DELETE MULTIPLE MESSAGES */

    async deleteMessages(messageIds, token) {
      const results = [];

      for (const id of messageIds) {
        results.push(
          await api.deleteMessage(id, token)
        );
      }

      return results;
    },

    /* ERROR MESSAGES */

    errorMessage(code) {
      return MESSAGES[code] || MESSAGES.UNKNOWN;
    },

    /* STORAGE KEYS */

    keys: {
      token: KEY_TOKEN,
      user: KEY_USER
    }
  };

  return api;
})();