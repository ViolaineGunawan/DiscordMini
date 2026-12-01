
// callstore.js
/* ==========================================================
   Discord Mini — shared call status (room.html & call.html)

   Call status per room is stored in localStorage:
     discordmini:call:<roomId> = {
       startedAt,
       host,
       hostName,
       members: {
         <cid>: { name, muted, seen }
       }
     }

   - The first participant who starts the call becomes the host.
   - Only the host can create a new call.
   - Only the host can end the call for everyone.
   - Non-host participants can only leave individually.
   - Participants send heartbeat updates every few seconds.
   - Participants without heartbeat for 45 seconds are removed.

   This is a browser-local simulation.
   Real cross-device calls require server signaling + WebRTC.
   ========================================================== */

const CallStore = (() => {
  // 45 seconds: background tabs may send heartbeats late.
  const TTL = 45000;
  const key = (id) => "discordmini:call:" + id;

  function load(id) {
    try {
      return JSON.parse(localStorage.getItem(key(id)) || "null");
    } catch (_) {
      return null;
    }
  }

  function save(id, s) {
    try {
      if (s) {
        localStorage.setItem(key(id), JSON.stringify(s));
      } else {
        localStorage.removeItem(key(id));
      }
    } catch (_) {
      /* Storage may be blocked. */
    }
  }

  // Remove expired participants and check host status.
  function prune(s) {
    if (!s || typeof s !== "object" || !s.members) return null;

    const now = Date.now();

    for (const [cid, m] of Object.entries(s.members)) {
      if (!m || now - (m.seen || 0) > TTL) {
        delete s.members[cid];
      }
    }

    // If the host disappears, the entire call ends.
    if (s.host && !s.members[s.host]) return null;

    return Object.keys(s.members).length ? s : null;
  }

  return {
    key,

    // Get the currently active call, or null.
    get(id) {
      return prune(load(id));
    },

    // Register or update a participant.
    // Only the host is allowed to create a new call.
    beat(id, cid, patch, fallbackStart, canCreate) {
      let s = prune(load(id));

      if (!s) {
        if (!canCreate) return null;

        s = {
          startedAt: fallbackStart || Date.now(),
          host: cid,
          hostName: (patch && patch.name) || "",
          members: {}
        };
      }

      const m = Object.assign(s.members[cid] || {}, patch || {});
      m.seen = Date.now();
      s.members[cid] = m;

      save(id, s);
      return s;
    },

    // Remove a participant from the call.
    // If the participant is the host, the call ends for everyone.
    leave(id, cid) {
      const s = load(id);
      if (!s || !s.members) return;

      delete s.members[cid];
      save(id, prune(s));
    },

    // Only the host can end the call for everyone.
    end(id, cid) {
      const s = load(id);
      if (!s) return;

      if (s.host === cid) {
        save(id, null);
      }
    }
  };
})();

// Format call duration: MM:SS or HH:MM:SS.
function formatDuration(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;

  const p = (n) => String(n).padStart(2, "0");

  return h
    ? h + ":" + p(m) + ":" + p(s)
    : p(m) + ":" + p(s);
}
