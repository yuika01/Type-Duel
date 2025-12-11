const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

function isValidWord(word) {
  return typeof word === "string" && /^[a-z]{1,5}$/.test(word);
}

const rooms = new Map();

function other(side) {
  return side === "A" ? "B" : "A";
}

io.on("connection", (socket) => {
  // ルーム参加
  socket.on("joinRoom", ({ roomId, playerName }) => {
    if (!roomId || !playerName) return;

    if (!rooms.has(roomId)) {
      rooms.set(roomId, {
        players: {},
        hp: { A: 50, B: 50 },
        pendingWords: [],
        usedWords: new Set(),
      });
    }

    const room = rooms.get(roomId);

    // プレイヤー割当
    let side = "A";
    if (room.players.A && !room.players.B) side = "B";
    else if (!room.players.A && room.players.B) side = "A";
    else if (room.players.A && room.players.B) {
      socket.emit("roomFull");
      return;
    }

    room.players[side] = { id: socket.id, name: playerName };
    socket.join(roomId);

    socket.emit("youAre", { side, name: playerName });
    io.to(roomId).emit("roomState", {
      hp: room.hp,
      players: room.players,
    });
    io.to(roomId).emit("message", `${playerName} が参加しました`);
  });

  // ワード送信（攻撃または防御）
  socket.on("submitWord", ({ roomId, word }) => {
    const room = rooms.get(roomId);
    if (!room) return;
    if (!isValidWord(word)) {
      socket.emit("invalidWord");
      return;
    }

    const side =
      room.players.A?.id === socket.id
        ? "A"
        : room.players.B?.id === socket.id
        ? "B"
        : null;
    if (!side) return;

    const lastAttack = room.pendingWords.at(-1);

    // 防御成功
    if (
      lastAttack &&
      lastAttack.defender === side &&
      lastAttack.word === word
    ) {
      room.pendingWords.pop();
      io.to(roomId).emit("defenseSuccess", {
        word,
        defender: side,
        attacker: lastAttack.attacker,
      });
      return;
    }

    // 攻撃処理
    const attacker = side;
    const defender = other(attacker);

    if (room.usedWords.has(word)) {
      socket.emit("wordAlreadyUsed", { word });
      return;
    }
    room.usedWords.add(word);

    const attack = {
      word,
      attacker,
      defender,
      createdAt: Date.now(),
    };
    room.pendingWords.push(attack);

    io.to(roomId).emit("newAttack", { word, attacker, defender });

    // 防御猶予時間：5秒
    const DEFENSE_WINDOW_MS = 5000;
    setTimeout(() => {
      const idx = room.pendingWords.findIndex(
        (a) =>
          a.word === attack.word &&
          a.attacker === attack.attacker &&
          a.defender === attack.defender
      );
      if (idx !== -1) {
        room.pendingWords.splice(idx, 1);
        room.hp[defender] = Math.max(0, room.hp[defender] - 2);
        io.to(roomId).emit("damageApplied", {
          word: attack.word,
          attacker,
          defender,
          hp: room.hp,
        });

        if (room.hp[defender] <= 0) {
          io.to(roomId).emit("gameOver", { winner: attacker });
          room.pendingWords = [];
          room.usedWords.clear();
          room.hp = { A: 50, B: 50 };
        } else {
          io.to(roomId).emit("roomState", {
            hp: room.hp,
            players: room.players,
          });
        }
      }
    }, DEFENSE_WINDOW_MS);
  });

  // 切断処理
  socket.on("disconnect", () => {
    for (const [roomId, room] of rooms) {
      let removed = null;
      if (room.players.A?.id === socket.id) {
        removed = "A";
        delete room.players.A;
      } else if (room.players.B?.id === socket.id) {
        removed = "B";
        delete room.players.B;
      }
      if (removed) {
        io.to(roomId).emit("playerLeft", { side: removed });
        if (!room.players.A && !room.players.B) {
          rooms.delete(roomId);
        } else {
          io.to(roomId).emit("roomState", {
            hp: room.hp,
            players: room.players,
          });
        }
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
