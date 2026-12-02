const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = {};
const START_CHIPS = 200000;

function makeCode() {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (rooms[code]);
  return code;
}

function makeDeck() {
  const suits = ['♠', '♥', '♦', '♣'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const deck = [];

  for (const suit of suits) {
    for (const rank of ranks) {
      deck.push({ suit, rank });
    }
  }

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  return deck;
}

function cardValue(card) {
  if (card.rank === 'A') return 11;
  if (['J', 'Q', 'K'].includes(card.rank)) return 10;
  return Number(card.rank);
}
function isBlackjack(hand) {
  return Array.isArray(hand) &&
    hand.length === 2 &&
    handValue(hand) === 21;
}
function handValue(hand) {
  let total = hand.reduce((sum, card) => sum + cardValue(card), 0);
  let aces = hand.filter(card => card.rank === 'A').length;

  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }

  return total;
}
function isBlackjack(hand) {
  return Array.isArray(hand) &&
    hand.length === 2 &&
    handValue(hand) === 21;
}
function createHandState(hand = []) {
  return {
    cards: hand,
    bet: 0,
    status: 'playing',
    doubled: false,
    fromSplit: false,
    result: ''
  };
}
function getRoom(code) {
  return rooms[code];
}

function getPlayer(room, id) {
  return room && room.players[id];
}

function publicRoom(room, viewerId) {
  const finished = room.phase === 'finished';

  const players = Object.entries(room.players).map(([id, p]) => ({
    id,
    name: p.name,
    chips: p.chips,
    bet: p.bet,
    hand: finished || id === viewerId ? p.hand : [],
    status: p.status,
    result: p.result,
    isHost: id === room.host
  })).sort((a, b) => b.chips - a.chips);

  return {
    code: room.code,
    host: room.host,
    phase: room.phase,
    players,
    dealer: finished ? room.dealer : room.dealer.slice(0, 1),
    currentTurn: room.turnOrder[room.turnIndex] || null,
    message: room.message,
    round: room.round
  };
}

function broadcast(room) {
  for (const id of Object.keys(room.players)) {
    io.to(id).emit('roomUpdate', publicRoom(room, id));
  }
}

function broadcast(room) {

    io.to(id).emit('roomUpdate', publicRoom(room, id));
  }
}

function dealerLine(room, message) {
  room.message = message;
}

function activePlayers(room) {
  return Object.values(room.players).filter(
    p => p.status === 'betting' || p.status === 'ready'
  );
}
function startPlaying(room) {
  room.deck = makeDeck();
  room.dealer = [room.deck.pop(), room.deck.pop()];
  room.phase = 'playing';
  room.turnOrder = Object.keys(room.players).filter(id => {
    const p = room.players[id];
    return p && p.status === 'playing';
  });
  room.turnIndex = 0;

  for (const id of room.turnOrder) {
    const p = room.players[id];
    p.hand = [room.deck.pop(), room.deck.pop()];
    if (isBlackjack(p.hand)) p.status = 'stood';
  }

  room.turnOrder = room.turnOrder.filter(id => room.players[id]?.status === 'playing');
  room.turnIndex = 0;

  dealerLine(room, '各位貴賓，祝您今晚好運！');
  if (room.turnOrder.length === 0) dealerPlay(room);
  else broadcast(room);
}

function nextTurn(room) {
  room.turnIndex++;

  while (room.turnIndex < room.turnOrder.length) {
    const id = room.turnOrder[room.turnIndex];
    const p = room.players[id];
    if (p && p.status === 'playing') {
      broadcast(room);
      return;
    }
    room.turnIndex++;
  }

  dealerPlay(room);
}

function settle(room) {
  const dealerTotal = handValue(room.dealer);
  const dealerBust = dealerTotal > 21;

  for (const p of Object.values(room.players)) {
    if (!p.bet || !p.hand.length) continue;

    const total = handValue(p.hand);
    const natural = isBlackjack(p.hand);
    const dealerNatural = isBlackjack(room.dealer);

    if (p.status === 'left') continue;

    if (natural && !dealerNatural) {
      p.chips += Math.floor(p.bet * 2.5);
      p.result = 'BLACKJACK！恭喜獲勝';
    } else if (natural && dealerNatural) {
      p.chips += p.bet;
      p.result = '雙方 Blackjack，平手';
    } else if (total > 21) {
      p.result = '爆牌，這局輸了';
    } else if (dealerBust || total > dealerTotal) {
      p.chips += p.bet * 2;
      p.result = '恭喜獲勝！';
    } else if (total === dealerTotal) {
      p.chips += p.bet;
      p.result = '平手，退回籌碼';
    } else {
      p.result = '莊家獲勝，下次再接再厲';
    }
  }

  room.phase = 'finished';
  room.turnOrder = [];
  room.turnIndex = 0;
  dealerLine(room, dealerBust
    ? '莊家爆牌！恭喜獲勝的貴賓！'
    : '本局結束，恭喜各位！');

  broadcast(room);
}

function dealerPlay(room) {
  if (!room || room.phase !== 'playing') return;

  dealerLine(room, '艾琳正在為大家開牌……');

  while (handValue(room.dealer) < 17) {
    room.dealer.push(room.deck.pop());
  }

  settle(room);
}

function removePlayer(socket, code) {
  const room = getRoom(code);
  if (!room) return;

  const wasCurrent = room.turnOrder[room.turnIndex] === socket.id;
  delete room.players[socket.id];
  room.turnOrder = room.turnOrder.filter(id => id !== socket.id);

  if (room.host === socket.id) {
    room.host = Object.keys(room.players)[0] || null;
  }

  if (Object.keys(room.players).length === 0) {
    delete rooms[code];
    return;
  }

  if (room.phase === 'playing') {
    room.turnIndex = Math.min(room.turnIndex, room.turnOrder.length - 1);
    if (wasCurrent) {
      room.turnIndex--;
      nextTurn(room);
    } else if (room.turnOrder.length === 0) {
      dealerPlay(room);
    } else {
      broadcast(room);
    }
  } else {
    broadcast(room);
  }
}

app.get('/', (req, res) => {
  res.send(html);
});

io.on('connection', socket => {
  socket.on('createRoom', (name, callback) => {
    name = String(name || '').trim().slice(0, 16);
    if (!name) return callback?.({ ok: false, message: '請輸入玩家名稱' });

    const code = makeCode();
    const room = {
      code,
      host: socket.id,
      players: {},
      phase: 'lobby',
      deck: [],
      dealer: [],
      turnOrder: [],
      turnIndex: 0,
      message: '歡迎來到皇家 VIP 賭場！',
      round: 0
    };

    room.players[socket.id] = {
      name,
      chips: START_CHIPS,
      bet: 0,
      hand: [],
      status: 'waiting',
      result: ''
    };

    rooms[code] = room;
    socket.join(code);
    socket.data.roomCode = code;

    callback?.({ ok: true, code });
    broadcast(room);
  });

  socket.on('joinRoom', (data, callback) => {
    const code = String(data?.code || '').trim();
    const name = String(data?.name || '').trim().slice(0, 16);
    const room = getRoom(code);

    if (!name) return callback?.({ ok: false, message: '請輸入玩家名稱' });
    if (!room) return callback?.({ ok: false, message: '找不到這個房間' });
    if (room.phase !== 'lobby' && room.phase !== 'finished') {
      return callback?.({ ok: false, message: '本局正在進行中，請稍後加入' });
    }

    room.players[socket.id] = {
      name,
      chips: START_CHIPS,
      bet: 0,
      hand: [],
      status: 'waiting',
      result: ''
    };

    socket.join(code);
    socket.data.roomCode = code;

    callback?.({ ok: true, code });
    dealerLine(room, `${name} 貴賓，歡迎加入皇家賭場！`);
    broadcast(room);
  });

  socket.on('startGame', () => {
    const room = getRoom(socket.data.roomCode);
    if (!room || room.host !== socket.id) return;
    if (!['lobby', 'finished'].includes(room.phase)) return;

    const players = Object.entries(room.players).filter(([, p]) => p.chips > 0);
    if (players.length === 0) {
      dealerLine(room, '目前沒有可下注的玩家。');
      return broadcast(room);
    }

    room.round++;
    room.phase = 'betting';
    room.dealer = [];
    room.turnOrder = [];
    room.turnIndex = 0;

    for (const [, p] of players) {
      p.bet = 0;
      p.hand = [];
      p.status = 'betting';
      p.result = '';
    }

    for (const p of Object.values(room.players)) {
      if (p.chips <= 0) p.status = 'waiting';
    }

    dealerLine(room, '新的一局開始！請各位貴賓下注。');
    broadcast(room);
  });

  socket.on('bet', amount => {
    const room = getRoom(socket.data.roomCode);
    const p = getPlayer(room, socket.id);
    amount = Number(amount);

    if (!room || !p || room.phase !== 'betting' || p.status !== 'betting') return;
    if (!Number.isSafeInteger(amount) || amount < 100 || amount > p.chips) return;

    p.bet = amount;
    p.chips -= amount;
    p.status = 'ready';

    const players = activePlayers(room);
    if (players.length > 0 && players.every(player => player.status === 'ready')) {
      for (const player of players) player.status = 'playing';
      startPlaying(room);
    } else {
     dealerLine(room, `${p.name} 已完成下注，等待其他貴賓。`);
      broadcast(room);
    }
  });

  socket.on('hit', () => {
    const room = getRoom(socket.data.roomCode);
    const p = getPlayer(room, socket.id);

    if (!room || !p || room.phase !== 'playing') return;
    if (room.turnOrder[room.turnIndex] !== socket.id || p.status !== 'playing') return;

    p.hand.push(room.deck.pop());
    const total = handValue(p.hand);

    if (total > 21) {
      p.status = 'busted';
      dealerLine(room, `${p.name} 爆牌了！`);
      nextTurn(room);
    } else if (total === 21) {
      p.status = 'stood';
      dealerLine(room, `${p.name} 已達 21 點！`);
      nextTurn(room);
    } else {
      dealerLine(room, `${p.name} 要牌成功，請繼續選擇。`);
      broadcast(room);
    }
  });

  socket.on('stand', () => {
    const room = getRoom(socket.data.roomCode);
    const p = getPlayer(room, socket.id);

    if (!room || !p || room.phase !== 'playing') return;
    if (room.turnOrder[room.turnIndex] !== socket.id || p.status !== 'playing') return;

    p.status = 'stood';
    dealerLine(room, `${p.name} 選擇停牌。`);
    nextTurn(room);
  });

  socket.on('double', () => {
    const room = getRoom(socket.data.roomCode);
    const p = getPlayer(room, socket.id);

    if (!room || !p || room.phase !== 'playing') return;
    if (room.turnOrder[room.turnIndex] !== socket.id || p.status !== 'playing') return;
    if (p.hand.length !== 2 || p.chips < p.bet || p.bet <= 0) return;

    p.chips -= p.bet;
    p.bet *= 2;
    p.hand.push(room.deck.pop());

    if (handValue(p.hand) > 21) p.status = 'busted';
    else p.status = 'stood';

    dealerLine(room, `${p.name} 選擇加倍！`);
    nextTurn(room);
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    if (code) removePlayer(socket, code);
  });
});

const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>皇家 21 點 VIP 賭場</title>
<style>
*{box-sizing:border-box}
body{margin:0;color:#fff4d2;font-family:Arial,"Microsoft JhengHei",sans-serif;background:radial-gradient(ellipse at top,#174d3b 0%,#071c17 48%,#030b09 100%);min-height:100vh}
button,input{font:inherit}
button{cursor:pointer}
.top{padding:18px 20px;text-align:center;border-bottom:1px solid #b99142;background:linear-gradient(90deg,#080e0c,#1a2b20,#080e0c)}
.logo{font-size:29px;font-weight:900;letter-spacing:4px;color:#f5d78d;text-shadow:0 0 16px #c99b43}
.sub{color:#c9ad72;font-size:11px;letter-spacing:4px;margin-top:5px}
.wrap{max-width:1150px;margin:auto;padding:20px}
.panel{background:linear-gradient(145deg,rgba(24,39,30,.97),rgba(7,17,13,.98));border:1px solid #a7833c;border-radius:18px;padding:20px;box-shadow:0 12px 35px #0008}
h2{color:#f4d58e;margin:0 0 15px;font-size:20px}
input{width:100%;padding:13px;border:1px solid #a7833c;border-radius:9px;background:#09130f;color:white;margin:7px 0 12px}
.btn{border:1px solid #e5c16f;border-radius:10px;padding:12px 17px;color:#241808;background:linear-gradient(135deg,#f7df9b,#b9822e);font-weight:bold;box-shadow:0 4px 12px #0005;transition:.18s}
.btn:hover{transform:translateY(-2px);filter:brightness(1.12);box-shadow:0 7px 18px #d2a64b55}
.btn:disabled{opacity:.35;cursor:not-allowed;transform:none}
.btn.dark{background:linear-gradient(135deg,#394b3d,#17261d);color:#f6dfaa}
.btn.red{background:linear-gradient(135deg,#9e3d36,#5c1717);color:#fff}
.actions{display:flex;gap:9px;flex-wrap:wrap}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.hidden{display:none!important}
.muted{color:#bcae8b;font-size:13px}
#lobby{max-width:650px;margin:30px auto}
#game{margin-top:20px}
.roomline{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:15px}
.code{font-size:25px;color:#f6d88c;letter-spacing:5px;font-weight:bold}
.table{position:relative;border:8px solid #a67b37;border-radius:45% / 30%;padding:30px 20px 35px;background:radial-gradient(ellipse,#14714b,#075033 55%,#063723);box-shadow:inset 0 0 0 3px #e0bd6d,inset 0 0 45px #001c12,0 14px 35px #0008;min-height:360px;text-align:center}
.dealer{font-size:52px;filter:drop-shadow(0 5px 5px #0008)}
.dealername{color:#f3d58f;font-weight:bold;font-size:18px;margin:5px}
.bubble{display:inline-block;background:#f5e4b8;color:#392a16;border-radius:15px;padding:10px 15px;margin:8px auto 15px;max-width:90%;font-size:14px;box-shadow:0 4px 10px #0005}
.hand{display:flex;justify-content:center;gap:8px;min-height:90px;flex-wrap:wrap;margin:10px 0}
.card{width:58px;height:82px;background:#fffdf4;color:#151515;border-radius:8px;border:1px solid #d8c9a7;box-shadow:0 5px 10px #0007;display:flex;flex-direction:column;justify-content:space-between;padding:6px;font-weight:bold;animation:deal .35s ease both}
.card.red{color:#bd2525}
.card .rank{font-size:19px;text-align:left}
.card .suit{font-size:23px;text-align:right}
.back{background:repeating-linear-gradient(45deg,#8e1e25,#8e1e25 5px,#e1bd73 5px,#e1bd73 7px);color:transparent}
@keyframes deal{from{opacity:0;transform:translateY(-20px) rotate(-8deg)}to{opacity:1;transform:translateY(0) rotate(0)}}
.players{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px;margin-top:18px}
.player{background:#101d16;border:1px solid #80632f;border-radius:13px;padding:13px;min-width:0}
.player.current{border:2px solid #f0d17e;box-shadow:0 0 18px #e9bd5b55}
.playerhead{display:flex;justify-content:space-between;gap:6px;font-weight:bold}
.chips{color:#f4d68d;margin-top:7px;font-size:14px}
.bet{color:#c6d7b7;font-size:13px;margin-top:3px}
.result{color:#f6d58c;font-size:13px;margin-top:7px}
.chiprow{display:flex;gap:9px;flex-wrap:wrap;margin:12px 0}
.chip{width:56px;height:56px;border-radius:50%;border:4px dashed #f6e7bd;color:white;font-weight:bold;box-shadow:0 4px 8px #0009;transition:.18s}
.chip:hover{transform:translateY(-5px) rotate(-8deg)}
.chip.c1{background:#a92d37}.chip.c2{background:#245d9b}.chip.c3{background:#24734a}.chip.c4{background:#34343b}.chip.c5{background:#b58b31}
.controls{margin-top:18px}
.ranklist{list-style:none;padding:0;margin:0}
.ranklist li{display:flex;justify-content:space-between;padding:9px 0;border-bottom:1px solid #5e4b2a;font-size:14px}
.ranknum{color:#e8c56f;font-weight:bold;width:30px}
.notice{margin-top:18px;text-align:center;color:#a99b7b;font-size:11px}
@media(max-width:700px){.grid{grid-template-columns:1fr}.wrap{padding:12px}.table{border-radius:28px;padding:20px 10px}.logo{font-size:23px}.card{width:48px;height:72px}}
</style>
</head>
<body>
<header class="top">
  <div class="logo">♛ ROYAL 21 ♛</div>
  <div class="sub">THE VIP BLACKJACK CLUB</div>
</header>

<main class="wrap">
<section id="lobby" class="panel">
  <h2>♛ 皇家 VIP 貴賓大廳</h2>
  <p class="muted">歡迎來到皇家 21 點。邀請遠方好友，一起享受私人牌桌。</p>
  <label>玩家名稱</label>
  <input id="name" maxlength="16" placeholder="輸入你的暱稱">
  <div class="grid">
    <div>
      <button class="btn" style="width:100%" onclick="createRoom()">建立 VIP 房間</button>
    </div>
    <div>
      <input id="roomCode" maxlength="6" placeholder="輸入六位數房間碼">
      <button class="btn dark" style="width:100%" onclick="joinRoom()">加入好友房間</button>
    </div>
  </div>
  <p id="error" class="result"></p>
  <div class="notice">僅供娛樂使用｜虛擬籌碼不可兌換現金</div>
</section>

<section id="game" class="hidden">
  <div class="panel">
    <div class="roomline">
      <div>
        <div class="muted">YOUR PRIVATE VIP TABLE</div>
        <div class="code">房間 <span id="roomCodeShow">------</span></div>
      </div>
      <button class="btn dark" onclick="copyCode()">複製房間碼</button>
    </div>

    <div class="table">
      <div class="dealer">👩🏻‍💼</div>
      <div class="dealername">艾琳 · ERIN</div>
      <div class="bubble" id="dealerMessage">歡迎來到皇家賭場！祝各位貴賓好運。</div>
      <div class="muted">DEALER'S HAND</div>
      <div class="hand" id="dealerHand"></div>
      <div id="dealerTotal" class="muted"></div>
      <div style="margin:16px auto;border-top:1px solid #d2b36a;width:65%"></div>
      <div style="color:#f3d68f;letter-spacing:3px;font-size:12px">ROYAL VIP TABLE</div>
      <div class="muted">ROUND <span id="round">0</span></div>
    </div>

    <div class="players" id="players"></div>

    <div class="grid" style="margin-top:18px">
      <div class="panel">
        <h2>💰 貴賓下注區</h2>
        <div class="muted">選擇下注籌碼，完成下注後等待其他玩家。</div>
        <div class="chiprow">
          <button class="chip c1" onclick="placeBet(100)">100</button>
          <button class="chip c2" onclick="placeBet(500)">500</button>
          <button class="chip c3" onclick="placeBet(1000)">1K</button>
          <button class="chip c4" onclick="placeBet(5000)">5K</button>
          <button class="chip c5" onclick="placeBet(10000)">10K</button>
        </div>
        <div class="muted">你的籌碼：<strong id="myChips">0</strong></div>
        <div class="muted">本局下注：<strong id="myBet">0</strong></div>
        <div class="controls actions">
          <button class="btn" id="hitBtn" onclick="action('hit')">要牌 HIT</button>
          <button class="btn dark" id="standBtn" onclick="action('stand')">停牌 STAND</button>
          <button class="btn red" id="doubleBtn" onclick="action('double')">加倍 DOUBLE</button>
        </div>
        <div class="muted" id="turnNotice" style="margin-top:12px"></div>
      </div>

      <div class="panel">
        <h2>🏆 VIP 籌碼排行榜</h2>
        <p class="muted">本房間目前籌碼排名</p>
        <ol class="ranklist" id="ranking"></ol>
        <div style="margin-top:18px">
          <button class="btn" id="startBtn" onclick="startGame()">開始新的一局</button>
        </div>
        <p class="muted" id="hostNotice"></p>
      </div>
    </div>
    <div class="notice">皇家 21 點 VIP CLUB · 純娛樂虛擬籌碼，沒有現金交易或兌換功能</div>
  </div>
</section>
</main>

<script src="/socket.io/socket.io.js"></script>
<script>
const socket = io();
let roomCode = '';
let roomData = null;
let myId = null;

socket.on('connect', () => { myId = socket.id; });

function showError(message) {
  document.getElementById('error').textContent = message || '';
}

function playerName() {
  return document.getElementById('name').value.trim();
}

function createRoom() {
  const name = playerName();
  if (!name) return showError('請先輸入玩家名稱');
  socket.emit('createRoom', name, result => {
    if (!result?.ok) return showError(result?.message || '建立房間失敗');
    roomCode = result.code;
    showError('');
    enterGame();
  });
}

function joinRoom() {
  const name = playerName();
  const code = document.getElementById('roomCode').value.trim();
  if (!name) return showError('請先輸入玩家名稱');
  if (!/^\\d{6}$/.test(code)) return showError('請輸入六位數房間碼');
  socket.emit('joinRoom', { name, code }, result => {
    if (!result?.ok) return showError(result?.message || '加入房間失敗');
    roomCode = result.code;
    showError('');
    enterGame();
  });
}

function enterGame() {
  document.getElementById('lobby').classList.add('hidden');
  document.getElementById('game').classList.remove('hidden');
  document.getElementById('roomCodeShow').textContent = roomCode;
}

function copyCode() {
  navigator.clipboard?.writeText(roomCode).then(() => {
    document.getElementById('dealerMessage').textContent = '房間碼已複製，快邀請好友加入！';
  }).catch(() => {
    document.getElementById('dealerMessage').textContent = '你的房間碼是：' + roomCode;
  });
}

function placeBet(amount) {
  if (!roomData || roomData.phase !== 'betting') return;
  socket.emit('bet', amount);
}

function action(type) {
  socket.emit(type);
}

function startGame() {
  socket.emit('startGame');
}

function cardHTML(card, hidden) {
  if (hidden) return '<div class="card back">?</div>';
  const red = card.suit === '♥' || card.suit === '♦';
  return '<div class="card ' + (red ? 'red' : '') + '">' +
    '<div class="rank">' + card.rank + '</div>' +
    '<div class="suit">' + card.suit + '</div></div>';
}

function renderHand(hand, hideSecond) {
  return (hand || []).map((card, index) =>
    cardHTML(card, hideSecond && index === 1)
  ).join('');
}

function render(room) {
  roomData = room;
  if (document.getElementById('game').classList.contains('hidden')) enterGame();

  document.getElementById('roomCodeShow').textContent = room.code;
  document.getElementById('round').textContent = room.round;
  document.getElementById('dealerMessage').textContent = room.message || '艾琳正在為您服務。';

  const revealDealer = room.phase === 'finished';
  document.getElementById('dealerHand').innerHTML = renderHand(room.dealer, !revealDealer);
  document.getElementById('dealerTotal').textContent =
    revealDealer && room.dealer.length ? '莊家點數：' + handValueLocal(room.dealer) : '';

  const me = room.players.find(p => p.id === myId);
  document.getElementById('myChips').textContent = me ? me.chips.toLocaleString() : '0';
  document.getElementById('myBet').textContent = me ? me.bet.toLocaleString() : '0';

  document.getElementById('players').innerHTML = room.players.map(p => {
    const current = room.currentTurn === p.id;
    const showResult = p.result || statusText(p.status);
    const reveal = room.phase === 'finished' || p.id === myId || room.phase === 'lobby' || room.phase === 'betting';
    return '<div class="player ' + (current ? 'current' : '') + '">' +
      '<div class="playerhead"><span>' + (p.isHost ? '♛ ' : '') + safeText(p.name) + (p.id === myId ? '（你）' : '') + '</span>' +
      '<span>' + (current ? '▶' : '') + '</span></div>' +
      '<div class="chips">💰 ' + p.chips.toLocaleString() + ' 籌碼</div>' +
      '<div class="bet">下注：' + p.bet.toLocaleString() + '</div>' +
      '<div class="hand">' + (reveal ? renderHand(p.hand, false) : '') + '</div>' +
      '<div class="result">' + safeText(showResult || '') + '</div></div>';
  }).join('');

  document.getElementById('ranking').innerHTML = room.players.map((p, i) =>
    '<li><span><b class="ranknum">#' + (i + 1) + '</b>' + safeText(p.name) +
    (p.id === myId ? '（你）' : '') + '</span><strong>' +
    p.chips.toLocaleString() + '</strong></li>'
  ).join('');

  const isHost = room.host === myId;
  const myTurn = room.currentTurn === myId;
  const myPlaying = me && me.status === 'playing';

  const startBtn = document.getElementById('startBtn');
  startBtn.disabled = !isHost || !['lobby', 'finished'].includes(room.phase);
  startBtn.textContent = room.phase === 'finished' ? '再開新的一局' : '開始新的一局';
  document.getElementById('hostNotice').textContent =
    isHost ? '你是本房間房主，可以開始新的一局。' : '等待房主開始新的一局。';

  const betting = room.phase === 'betting' && me && me.status === 'betting';
  document.querySelectorAll('.chip').forEach(btn => btn.disabled = !betting);

  document.getElementById('hitBtn').disabled = !(myTurn && myPlaying);
  document.getElementById('standBtn').disabled = !(myTurn && myPlaying);
  document.getElementById('doubleBtn').disabled =
    !(myTurn && myPlaying && me.hand.length === 2 && me.chips >= me.bet && me.bet > 0);

  let notice = '';
  if (room.phase === 'betting') {
    notice = me?.status === 'ready' ? '你已下注，等待其他玩家。' : '請選擇籌碼下注。';
  } else if (myTurn) {
    notice = '輪到你了，請選擇要牌或停牌。';
  } else if (room.phase === 'playing') {
    notice = '等待其他玩家操作中……';
  } else if (room.phase === 'finished') {
    notice = '本局結束，可以由房主開始下一局。';
  } else {
    notice = '等待房主開始遊戲。';
  }

  document.getElementById('turnNotice').textContent = notice;
}

function statusText(status) {
  const labels = {
    waiting: '等待開局',
    betting: '等待下注',
    ready: '已下注，等待中',
    playing: '遊戲進行中',
    stood: '已停牌',
    busted: '爆牌',
    left: '已離開'
  };
  return labels[status] || '';
}

function handValueLocal(hand) {
  let total = hand.reduce((sum, card) => {
    if (card.rank === 'A') return sum + 11;
    if (['J','Q','K'].includes(card.rank)) return sum + 10;
    return sum + Number(card.rank);
  }, 0);
  let aces = hand.filter(card => card.rank === 'A').length;
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

function safeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}

socket.on('roomUpdate', render);
socket.on('connect_error', () => showError('連線中斷，請重新整理頁面。'));
</script>
</body>
</html>`;

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Royal 21 VIP server running on port ' + PORT);
});
