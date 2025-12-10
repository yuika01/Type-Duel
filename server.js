// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

function isValidWord(word) {
  return typeof word === "string" && /^[a-z]{1,5}$/.test(word);
}

const rooms = new Map();
/*
room state:
{
  players: { A: { id, name }, B: { id, name } },
  hp: { A: 50, B: 50 },
  pendingWords: [], // { word, attacker, defender, timer }
  usedWords: Set()  // 過去に使われたワード
}
*/

io.on("connection", (socket) => {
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
    const state = rooms.get(roomId);

    let role;
    if (!state.players.A) {
      role = "A";
      state.players.A = { id: socket.id, name: playerName };
    } else if (!state.players.B) {
      role = "B";
      state.players.B = { id: socket.id, name: playerName };
    } else {
      io.to(socket.id).emit("message", "このルームは満員です");
      return;
    }

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = role;

    io.to(socket.id).emit("assignedRole", { role, name: playerName });

    io.to(roomId).emit(
      "message",
      `プレイヤー${role} (${playerName}) が参加しました`
    );

    io.to(roomId).emit("stateUpdate", {
      hp: {
        A: { name: state.players.A?.name || "", hp: state.hp.A },
        B: { name: state.players.B?.name || "", hp: state.hp.B },
      },
    });
  });

  // 攻撃ワード送信
  socket.on("sendWord", ({ roomId, word }) => {
    const state = rooms.get(roomId);
    if (!state) return;
    const role = socket.data.role;
    if (!role) return;
    if (!isValidWord(word)) {
      return io.to(socket.id).emit("message", "ワードは英小文字のみ・5文字以下です");
    }

    // 使用済みチェック
    if (state.usedWords.has(word)) {
      return io.to(socket.id).emit("message", `「${word}」はもう使えません`);
    }

    const opponent = role === "A" ? "B" : "A";
    const opponentName = state.players[opponent]?.name || opponent;

    // 攻撃ワードをpendingWordsに追加
    const timer = setTimeout(() => {
      const idx = state.pendingWords.findIndex(
        (pw) => pw.word === word && pw.attacker === role
      );
      if (idx !== -1) {
        state.hp[opponent] = Math.max(0, state.hp[opponent] - 2);
        io.to(roomId).emit(
          "message",
          `防御失敗！プレイヤー${role}の「${word}」で${opponentName}のHPが2減りました`
        );
        io.to(roomId).emit("defenseOutcome", {
          success: false,
          attacker: role,
          defender: opponent,
          word,
          hp: { A: state.hp.A, B: state.hp.B },
        });
        state.pendingWords.splice(idx, 1);
        state.usedWords.add(word); // ★失敗でも使用済みに登録
        checkGameOver(roomId, state);
      }
    }, 5000);

    state.pendingWords.push({ word, attacker: role, defender: opponent, timer });

    // 攻撃通知イベントを送信（右下ログ用）
    io.to(roomId).emit("attackWord", { attacker: role, word });

    io.to(roomId).emit(
      "message",
      `プレイヤー${role}が「${word}」を送信しました（防御猶予5秒）`
    );
  });

  // 防御ワード送信（同じイベントで処理）
  socket.on("sendWord", ({ roomId, word }) => {
    const state = rooms.get(roomId);
    if (!state) return;
    const role = socket.data.role;
    if (!role) return;
    if (!isValidWord(word)) return;

    // 自分が防御側のpendingWordsを探す
    const idx = state.pendingWords.findIndex(
      (pw) => pw.word === word && pw.defender === role
    );
    if (idx !== -1) {
      const pw = state.pendingWords[idx];
      clearTimeout(pw.timer);
      io.to(roomId).emit(
        "message",
        `防御成功！プレイヤー${role}が「${word}」を打ち返しました`
      );
      io.to(roomId).emit("defenseOutcome", {
        success: true,
        attacker: pw.attacker,
        defender: role,
        word,
        hp: { A: state.hp.A, B: state.hp.B },
      });
      state.pendingWords.splice(idx, 1);
      state.usedWords.add(word); // ★成功でも使用済みに登録
    }
  });

  socket.on("restart", ({ roomId }) => {
    const state = rooms.get(roomId);
    if (!state) return;
    state.hp = { A: 50, B: 50 };
    state.pendingWords.forEach((pw) => clearTimeout(pw.timer));
    state.pendingWords = [];
    state.usedWords = new Set(); // ★再戦時にリセット
    io.to(roomId).emit("restartGame");
    io.to(roomId).emit("stateUpdate", {
      hp: {
        A: state.players.A?.name ? { name: state.players.A.name, hp: 50 } : { name: "", hp: 50 },
        B: state.players.B?.name ? { name: state.players.B.name, hp: 50 } : { name: "", hp: 50 },
      },
    });
    io.to(roomId).emit("message", "=== 再戦開始 ===");
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    const role = socket.data.role;
    if (!roomId || !rooms.has(roomId)) return;
    const state = rooms.get(roomId);

    if (role && state.players[role]?.id === socket.id) {
      delete state.players[role];
      io.to(roomId).emit("opponentLeft");
      io.to(roomId).emit("message", `プレイヤー${role}が退出しました`);
    }

    if (!state.players.A && !state.players.B) {
      state.pendingWords.forEach((pw) => clearTimeout(pw.timer));
      rooms.delete(roomId);
    }
  });
});

function checkGameOver(roomId, state) {
  let winner = null;
  if (state.hp.A <= 0) winner = state.players.B?.name || "B";
  if (state.hp.B <= 0) winner = state.players.A?.name || "A";
  if (winner) {
    io.to(roomId).emit("gameOver", { winner });
  }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`サーバー起動 : http://localhost:${PORT}`);
});

