console.log("client.js 読み込まれました");

const socket = io();

// ログ表示
function log(message) {
  const logBox = document.getElementById("logBox");
  if (!logBox) return;
  const p = document.createElement("p");
  p.textContent = message;
  logBox.appendChild(p);
  logBox.scrollTop = logBox.scrollHeight;
}

// ルーム参加
function join(roomId, playerName) {
  if (!roomId || !playerName) {
    log("ルームIDとプレイヤー名を入力してください");
    return;
  }
  socket.emit("joinRoom", { roomId, playerName });
}

// ワード送信
function submitWord(roomId, word) {
  const w = (word || "").trim();
  if (!roomId || !w) return;
  socket.emit("submitWord", { roomId, word: w });
}

let mySide = null;
let myName = null;

// 自分の役割通知
socket.on("youAre", ({ side, name }) => {
  mySide = side;
  myName = name;
  log(`あなたはプレイヤー ${side}（${name}）です`);
  updateNameLabels();
});

// HP状態・プレイヤー表示更新
socket.on("roomState", ({ hp, players }) => {
  log(`HP状態 → A: ${hp.A}, B: ${hp.B}`);

  // HPバーの幅更新
  const hpA = document.getElementById("hpA");
  const hpB = document.getElementById("hpB");
  if (hpA) hpA.style.width = `${hp.A * 2}px`;
  if (hpB) hpB.style.width = `${hp.B * 2}px`;

  // HP数値の表示更新
  const hpAText = document.getElementById("hpAText");
  const hpBText = document.getElementById("hpBText");
  if (hpAText) hpAText.textContent = hp.A;
  if (hpBText) hpBText.textContent = hp.B;

  // 名前ラベル更新
  const nameA = document.getElementById("nameA");
  const nameB = document.getElementById("nameB");
  if (nameA) nameA.textContent = players.A?.name ?? "未参加";
  if (nameB) nameB.textContent = players.B?.name ?? "未参加";
});


// メッセージ（参加しました等）
socket.on("message", (text) => {
  log(text);
});

// 攻撃イベント
socket.on("newAttack", ({ word, attacker, defender }) => {
  log(`プレイヤー ${attacker} が「${word}」で攻撃！`);
  if (!mySide) return;

  if (attacker === mySide) {
    showWord(word, "sent");     // 自分が攻撃したら青列
  } else {
    showWord(word, "received"); // 相手が攻撃したら赤列
  }
});

// 防御成功イベント
socket.on("defenseSuccess", ({ word, defender, attacker }) => {
  log(`プレイヤー ${defender} が「${word}」を防御成功！（攻撃者: ${attacker}）`);
  if (defender === mySide) {
    showWord(word, "received"); // 防御成功した言葉も赤列に表示
  }
});

// ダメージイベント
socket.on("damageApplied", ({ word, attacker, defender, hp }) => {
  log(`プレイヤー ${defender} が「${word}」を防げずHP-2 → 残りHP: ${hp[defender]}`);
});

// ゲーム終了
socket.on("gameOver", ({ winner }) => {
  log(`ゲーム終了！勝者はプレイヤー ${winner}！`);
});

// 退室
socket.on("playerLeft", ({ side }) => {
  log(`プレイヤー ${side} が退室しました`);
});

// 右下の言葉表示（赤列／青列、5秒後に消える）
function showWord(word, type) {
  const box = document.getElementById(type === "sent" ? "sentWords" : "receivedWords");
  if (!box) return;

  const div = document.createElement("div");
  div.textContent = word;
  div.style.color = type === "sent" ? "blue" : "red";
  div.style.fontWeight = "600";

  box.appendChild(div);
  box.scrollTop = box.scrollHeight;

  setTimeout(() => {
    if (div.parentNode) div.parentNode.removeChild(div);
  }, 5000);
}

// 名前ラベル更新
function updateNameLabels() {
  const myLabel = document.getElementById("youAreLabel");
  if (myLabel && mySide && myName) {
    myLabel.textContent = `あなたはプレイヤー ${mySide}（${myName}）`;
  }
}

// Enterキーで送信
(function enableEnterSubmit() {
  const wordInput = document.getElementById("wordInput");
  if (wordInput) {
    wordInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        submitWord(document.getElementById("roomId").value, wordInput.value);
        wordInput.value = "";
      }
    });
  }
})();