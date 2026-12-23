
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_, res) => res.json({ ok: true }));

const rooms = new Map();

const scenarios = [
  {
    title: "The Midnight Vault",
    intro: "At 11:47 PM, the North Pole's most valuable present vanished from the locked vault. The vault alarm was briefly disabled. Snow outside the only door is undisturbed.",
    clues: [
      "A tiny piece of silver wrapping paper was found beside the control panel. The missing present was wrapped in midnight-blue paper.",
      "The vault log shows the door was opened with an authorized staff badge, but the badge owner says it never left their pocket.",
      "A delivery cart was found near the east corridor. One wheel is covered in fresh snow, even though that corridor is indoors."
    ],
    questions: [
      "Where were you when the vault alarm went offline, and who can confirm it?",
      "Which clue seems most suspicious to you, and why?",
      "Who has given the least convincing explanation so far?"
    ],
    thiefAlibi: "You were checking the east corridor delivery cart. Keep your story vague, and redirect suspicion toward someone who mentioned the vault log."
  },
  {
    title: "The Reindeer Switch",
    intro: "The sleigh's navigation crystal has disappeared just before takeoff. The stable doors were locked, but hoofprints lead toward the workshop.",
    clues: [
      "A trail of glitter runs from the stable to the wrapping workshop. The navigation crystal normally sits in a velvet pouch.",
      "A stable checklist has one line rewritten in different ink: 'Crystal secured'.",
      "Someone left a warm mug beside the workshop window. The cocoa station closed an hour before the theft."
    ],
    questions: [
      "Why were you near the stable before the launch?",
      "Which person had the easiest opportunity to reach the crystal?",
      "What detail in the evidence do you think everyone is overlooking?"
    ],
    thiefAlibi: "You were returning a borrowed tool to the workshop. Insist the glitter trail could have come from anyone."
  },
  {
    title: "Operation Silent Snow",
    intro: "The master list of every child's Christmas wish has been taken from Santa's office. No windows were broken, and the office was found perfectly tidy.",
    clues: [
      "A chair was left facing the filing cabinet, although Santa always keeps it facing the fireplace.",
      "The office printer produced one blank page at 10:12 PM. Someone printed something, then cancelled the job.",
      "A peppermint wrapper was found inside the locked stationery drawer."
    ],
    questions: [
      "What were you doing near Santa's office tonight?",
      "Who would benefit most from knowing what is on the wish list?",
      "Which piece of evidence could have been planted?"
    ],
    thiefAlibi: "You were delivering stationery. Say the blank printout is a technical glitch and question why anyone was watching the printer."
  }
];

const code = () => crypto.randomBytes(3).toString("hex").toUpperCase();
const id = () => crypto.randomUUID();

// Safely send an acknowledgement to the client.
function reply(callback, data) {
  if (typeof callback === "function") {
    callback(data);
  }
}

function publicState(room) {
  return {
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    players: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      connected: p.connected,
      voted: !!room.votes[p.id]
    })),
    scenario: room.scenario
      ? {
          title: room.scenario.title,
          intro: room.scenario.intro,
          clues: room.scenario.clues,
          questions: room.scenario.questions
        }
      : null,
    clueIndex: room.clueIndex,
    votesCast: Object.keys(room.votes).length,
    totalPlayers: room.players.size,
    result: room.result || null
  };
}

function emitRoom(room) {
  io.to(room.code).emit("state", publicState(room));
}

function privateRole(room, player) {
  if (!player || !room.roles || !room.roles[player.id]) return;
  player.socket?.emit("role", room.roles[player.id]);
}

function cleanName(n) {
  return String(n || "").trim().slice(0, 22);
}

io.on("connection", socket => {

  // CREATE ROOM
  socket.on("create", ({ name }, cb) => {
    name = cleanName(name);

    if (!name) {
      return reply(cb, { error: "Enter your name first." });
    }

    let c = code();
    while (rooms.has(c)) c = code();

    const player = {
      id: id(),
      name,
      connected: true,
      socket
    };

    const room = {
      code: c,
      hostId: player.id,
      players: new Map([[player.id, player]]),
      phase: "lobby",
      scenario: null,
      roles: null,
      clueIndex: -1,
      votes: {},
      result: null
    };

    rooms.set(c, room);

    socket.join(c);
    socket.data.room = c;
    socket.data.player = player.id;

    reply(cb, {
      ok: true,
      code: c,
      playerId: player.id
    });

    emitRoom(room);
  });

  // JOIN ROOM
  socket.on("join", ({ code: c, name, playerId }, cb) => {
    c = String(c || "").trim().toUpperCase();
    name = cleanName(name);

    const room = rooms.get(c);

    if (!room) {
      return reply(cb, { error: "Room not found. Check the code." });
    }

    if (!name) {
      return reply(cb, { error: "Enter your name first." });
    }

    let player = playerId && room.players.get(playerId);

    if (!player) {
      if (room.phase !== "lobby") {
        return reply(cb, {
          error: "This game has already started. You can't join mid-game."
        });
      }

      if (room.players.size >= 10) {
        return reply(cb, {
          error: "This room is full (10 players)."
        });
      }

      if ([...room.players.values()].some(
        p => p.name.toLowerCase() === name.toLowerCase()
      )) {
        return reply(cb, {
          error: "That name is already in this room."
        });
      }

      player = {
        id: id(),
        name,
        connected: true,
        socket
      };

      room.players.set(player.id, player);

    } else {
      player.name = name;
      player.connected = true;
      player.socket = socket;
    }

    socket.join(c);
    socket.data.room = c;
    socket.data.player = player.id;

    reply(cb, {
      ok: true,
      code: c,
      playerId: player.id
    });

    if (room.roles) {
      privateRole(room, player);
    }

    emitRoom(room);
  });

  // START GAME
  // IMPORTANT: The first argument is the data object.
  // The second argument is the callback.
  socket.on("start", (_data, cb) => {
    const room = rooms.get(socket.data.room);
    const pid = socket.data.player;

    if (!room || room.hostId !== pid) {
      return reply(cb, {
        error: "Only the host can start the game."
      });
    }

    if (room.players.size < 3) {
      return reply(cb, {
        error: "You need at least 3 players."
      });
    }

    if (room.phase !== "lobby") {
      return reply(cb, {
        error: "The game has already started."
      });
    }

    room.scenario =
      scenarios[Math.floor(Math.random() * scenarios.length)];

    room.phase = "briefing";
    room.clueIndex = -1;
    room.votes = {};
    room.result = null;

    const ids = [...room.players.keys()];
    const thief = ids[Math.floor(Math.random() * ids.length)];

    room.roles = {};

    for (const x of ids) {
      room.roles[x] = x === thief
        ? {
            type: "THIEF",
            description: "You stole the North Pole's treasure. Blend in, lie convincingly, and avoid the final vote.",
            mission: room.scenario.thiefAlibi
          }
        : {
            type: "INVESTIGATOR",
            description: "You are on Santa's investigation team. Work together to identify the thief.",
            mission: "Pay attention to contradictions. Ask specific questions and compare everyone's stories."
          };
    }

    room.thiefId = thief;

    // Send each player their own secret role.
    for (const p of room.players.values()) {
      privateRole(room, p);
    }

    emitRoom(room);

    reply(cb, { ok: true });
  });

  // ADVANCE GAME
  socket.on("next", (_data, cb) => {
    const room = rooms.get(socket.data.room);
    const pid = socket.data.player;

    if (!room || room.hostId !== pid) {
      return reply(cb, {
        error: "Only the host can advance the game."
      });
    }

    if (room.phase === "briefing") {
      room.phase = "investigation";
      room.clueIndex = 0;

    } else if (
      room.phase === "investigation" &&
      room.clueIndex < 2
    ) {
      room.clueIndex++;

    } else if (
      room.phase === "investigation" &&
      room.clueIndex === 2
    ) {
      room.phase = "interrogation";

    } else if (room.phase === "interrogation") {
      room.phase = "voting";

    } else {
      return reply(cb, {
        error: "You can't advance right now."
      });
    }

    emitRoom(room);

    reply(cb, { ok: true });
  });

  // VOTE
  socket.on("vote", ({ target }, cb) => {
    const room = rooms.get(socket.data.room);
    const pid = socket.data.player;

    if (!room || room.phase !== "voting") {
      return reply(cb, {
        error: "Voting isn't open."
      });
    }

    if (!room.players.has(target) || target === pid) {
      return reply(cb, {
        error: "Choose another player."
      });
    }

    room.votes[pid] = target;

    emitRoom(room);

    reply(cb, { ok: true });
  });

  // REVEAL VERDICT
  socket.on("reveal", (_data, cb) => {
    const room = rooms.get(socket.data.room);
    const pid = socket.data.player;

    if (
      !room ||
      room.hostId !== pid ||
      room.phase !== "voting"
    ) {
      return reply(cb, {
        error: "Only the host can reveal the verdict."
      });
    }

    const counts = {};

    for (const target of Object.values(room.votes)) {
      counts[target] = (counts[target] || 0) + 1;
    }

    const max = Math.max(0, ...Object.values(counts));

    const winners = Object.keys(counts).filter(
      k => counts[k] === max
    );

    room.result = {
      thiefId: room.thiefId,
      thiefName: room.players.get(room.thiefId)?.name || "Unknown",
      counts,
      caught: winners.length === 1 && winners[0] === room.thiefId,
      tie: winners.length > 1
    };

    room.phase = "results";

    emitRoom(room);

    reply(cb, { ok: true });
  });

  // RESET GAME
  socket.on("reset", (_data, cb) => {
    const room = rooms.get(socket.data.room);
    const pid = socket.data.player;

    if (!room || room.hostId !== pid) {
      return reply(cb, {
        error: "Only the host can start another round."
      });
    }

    room.phase = "lobby";
    room.scenario = null;
    room.roles = null;
    room.clueIndex = -1;
    room.votes = {};
    room.result = null;
    room.thiefId = null;

    emitRoom(room);

    reply(cb, { ok: true });
  });

  // DISCONNECT
  socket.on("disconnect", () => {
    const room = rooms.get(socket.data.room);

    if (!room) return;

    const p = room.players.get(socket.data.player);

    if (p) {
      p.connected = false;
      p.socket = null;
    }

    emitRoom(room);

    setTimeout(() => {
      const r = rooms.get(socket.data.room);

      if (
        r &&
        r.players.size &&
        [...r.players.values()].every(x => !x.connected)
      ) {
        rooms.delete(r.code);
      }
    }, 1000 * 60 * 60);
  });

});

// START SERVER
const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {
  console.log(`North Pole Heist running on ${PORT}`);
});
