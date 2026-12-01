const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = {};

function makeCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function makeDeck() {
  const suits = ['♠', '♥', '♦', '♣'];
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const deck = [];
  suits.forEach(suit => ranks.forEach(rank => deck.push({ rank, suit })));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function handValue(hand) {
  let total = 0;
  let aces = 0;
  hand.forEach(card => {
    if (card.rank === 'A') {
      total += 11;
      aces++;
    } else if (['K', 'Q', 'J'].includes(card.rank)) {
      total += 10;
    } else {
      total += Number(card.rank);
    }
  });
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

function isBlackjack(hand) {
  return hand.length === 2 && handValue(hand) === 21;
}

function publicRoom(room) {
  const hideDealerCard = room.phase === 'players';
  const dealer = room.dealerHand.map((card, index) => {
    if (hideDealerCard && index === 1) return { hidden: true };
    return card;
  });

  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    turnId: room.turnId,
    message: room.message,
    dealerHand: dealer,
    dealerValue: hideDealerCard ? null : handValue(room.dealerHand),
    players: Object.values(room.players).map(player => ({
      id: player.id,
      name: player.name,
      chips: player.chips,
      bet: player.bet,
      hand: player.hand,
      status: player.status
    }))
  };
}

function updateRoom(room) {
  io.to(room.code).emit('roomUpdate', publicRoom(room));
}

function dealerPlay(room) {
  room.phase = 'dealer';
  room.turnId = null;

  while (handValue(room.dealerHand) < 17) {
    room.dealerHand.push(room.deck.pop());
  }

  const dealerTotal = handValue(room.dealerHand);
  const dealerBJ = isBlackjack(room.dealerHand);

  Object.values(room.players).forEach(player => {
    const total = handValue(player.hand);
    const playerBJ = isBlackjack(player.hand);

    if (player.status === 'bust') {
      player.status = '爆牌';
    } else if (playerBJ && !dealerBJ) {
      player.chips += Math.floor(player.bet * 2.5);
      player.status = 'BLACKJACK！';
    } else if (dealerBJ && playerBJ) {
      player.chips += player.bet;
      player.status = '平手';
    } else if (dealerBJ) {
      player.status = '莊家 Blackjack';
    } else if (total > 21) {
      player.status = '爆牌';
    } else if (dealerTotal > 21 || total > dealerTotal) {
      player.chips += player.bet * 2;
      player.status = '勝利！';
    } else if (total === dealerTotal) {
      player.chips += player.bet;
      player.status = '平手';
    } else {
      player.status = '落敗';
    }
  });

  room.phase = 'result';
  room.message = '本局結算完成！房主可以開始下一局。';
  updateRoom(room);
}

function nextTurn(room) {
  const players = Object.values(room.players);

  for (let i = room.turnIndex; i < players.length; i++) {
    if (players[i].status === 'playing') {
      room.turnIndex = i;
      room.turnId = players[i].id;
      room.message = '輪到 ' + players[i].name + ' 操作';
      updateRoom(room);
      return;
    }
  }

  dealerPlay(room);
}

function startRound(room) {
  if (room.phase !== 'betting' && room.phase !== 'result') return;

  const players = Object.values(room.players);
  if (players.length === 0) return;

  const readyPlayers = players.filter(p => p.chips >= p.bet && p.bet > 0);
  if (readyPlayers.length === 0) {
    room.message = '至少需要一位玩家有足夠籌碼下注。';
    updateRoom(room);
    return;
  }

  room.deck = makeDeck();
  room.dealerHand = [];
  room.turnIndex = 0;
  room.turnId = null;
  room.phase = 'players';

  players.forEach(player => {
    player.hand = [];
    if (player.chips < player.bet || player.bet <= 0) {
      player.status = '等待下注';
      return;
    }

    player.chips -= player.bet;
    player.status = 'playing';
    player.hand.push(room.deck.pop());
    player.hand.push(room.deck.pop());

    if (isBlackjack(player.hand)) {
      player.status = 'stand';
    }
  });

  room.dealerHand.push(room.deck.pop());
  room.dealerHand.push(room.deck.pop());
  room.message = '開始發牌！祝你好運！';
  nextTurn(room);
}

app.get('/', (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>皇家 21 點 Royal 21</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at top,#174b38,#061b16 65%,#030b09);color:#f8e7b0;font-family:Arial,"Microsoft JhengHei",sans-serif;min-height:100vh}
header{text-align:center;padding:22px 10px 12px}
h1{margin:0;color:#f5d477;font-size:34px;letter-spacing:4px;text-shadow:0 0 18px #c99b35}
.subtitle{color:#c7b783;letter-spacing:3px;font-size:12px;margin-top:6px}
.panel{max-width:1000px;margin:12px auto;padding:18px}
.lobby,.gamebox{background:linear-gradient(145deg,#172c25,#081710);border:1px solid #b28a3d;border-radius:18px;box-shadow:0 10px 35px #0008;padding:18px;margin-bottom:16px}
input{background:#07120e;border:1px solid #9b7939;color:#fff;padding:12px;border-radius:9px;font-size:16px;width:100%;margin:5px 0}
button{border:1px solid #f3d17b;background:linear-gradient(#e8c66f,#a87527);color:#241707;padding:11px 18px;border-radius:10px;font-weight:bold;font-size:15px;cursor:pointer;margin:5px}
button:disabled{opacity:.35;cursor:not-allowed}
button.dark{background:linear-gradient(#344b40,#172a21);color:#f8e7b0;border-color:#8b713c}
button.red{background:linear-gradient(#b64c43,#70221e);color:white;border-color:#e18c6d}
.hidden{display:none!important}
#table{background:radial-gradient(ellipse,#17613f,#0b3b2a 65%,#08271d);border:8px solid #9b7135;border-radius:42px;padding:18px;min-height:270px;box-shadow:inset 0 0 35px #0008,0 8px 20px #0008}
.section-title{text-align:center;color:#f5d477;font-size:14px;letter-spacing:2px;margin:5px}
.cards{display:flex;justify-content:center;gap:7px;min-height:78px;flex-wrap:wrap;padding:7px}
.card{background:#fff;color:#171717;border-radius:8px;width:48px;height:70px;display:flex;flex-direction:column;justify-content:space-between;padding:5px;font-weight:bold;box-shadow:0 3px 8px #0008;font-size:17px}
.card.redcard{color:#c5222b}
.card .suit{font-size:23px;text-align:right}
.card.back{background:repeating-linear-gradient(45deg,#8e1d28,#8e1d28 5px,#f0d48c 5px,#f0d48c 7px);border:3px solid #fff}
.players{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:15px}
.player{background:#071c14;border:1px solid #8d713b;border-radius:12px;padding:12px;text-align:center}
.player.active{border:2px solid #ffe18b;box-shadow:0 0 18px #e7bd5c88}
.player strong{color:#ffe3a0}
.info{font-size:13px;color:#d2c69e;line-height:1.8}
#message{text-align:center;color:#ffe18b;font-size:17px;padding:12px}
.controls{text-align:center;padding:10px}
.small{font-size:12px;color:#b7ad8e;text-align:center}
.chip{display:inline-block;border:2px dashed #fff;border-radius:50%;width:38px;height:38px;line-height:34px;text-align:center;margin:3px;font-size:11px;font-weight:bold;color:#fff;cursor:pointer}
.chip.c1{background:#b12e36}.chip.c2{background:#235da5}.chip.c3{background:#24834c}.chip.c4{background:#333}
@media(max-width:600px){h1{font-size:26px}#table{border-radius:25px;padding:10px}.panel{padding:9px}.card{width:43px;height:65px}}
</style>
</head>
<body>
<header>
<h1>♛ ROYAL 21 ♛</h1>
<div class="subtitle">皇家線上 BLACKJACK · VIP CASINO</div>
</header>
<div class="panel">
<div id="lobby" class="lobby">
<h2 style="color:#f5d477;text-align:center">進入皇家賭場</h2>
<input id="nickname" maxlength="16" placeholder="輸入你的玩家暱稱">
<button onclick="createRoom()">建立新房間</button>
<hr style="border-color:#66532f;margin:18px 0">
<input id="roomCode" maxlength="6" placeholder="輸入朋友提供的六位數房間號碼">
<button class="dark" onclick="joinRoom()">加入朋友房間</button>
<div class="small">建立房間後，把房間號碼分享給朋友即可一起遊玩。</div>
</div>

<div id="game" class="hidden">
<div class="gamebox">
<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
<strong>房間號碼：<span id="code" style="color:#ffe18b"></span></strong>
<button class="dark" onclick="copyCode()">複製房間號碼</button>
</div>
<div id="message">歡迎來到皇家賭場</div>
<div id="table">
<div class="section-title">♛ 莊家 DEALER ♛</div>
<div id="dealerCards" class="cards"></div>
<div id="dealerValue" class="small"></div>
<hr style="border-color:#d2b66b55">
<div class="section-title">玩家席位 PLAYER TABLE</div>
<div id="players" class="players"></div>
</div>
<div class="controls">
<div class="small">選擇你的下注金額（虛擬籌碼）</div>
<div>
<span class="chip c1" onclick="addBet(100)">100</span>
<span class="chip c2" onclick="addBet(500)">500</span>
<span class="chip c3" onclick="addBet(1000)">1K</span>
<span class="chip c4" onclick="addBet(5000)">5K</span>
</div>
<div id="myBet" style="margin:8px">目前下注：1,000</div>
<button class="dark" onclick="clearBet()">清除下注</button>
<button id="startBtn" onclick="startGame()">開始發牌</button>
<hr style="border-color:#66532f;margin:15px 0">
<button onclick="action('hit')">要牌 HIT</button>
<button class="dark" onclick="action('stand')">停牌 STAND</button>
<button class="red" onclick="action('double')">加倍 DOUBLE</button>
</div>
<div class="small">21 點規則｜A 可計 1 或 11｜莊家 17 點停牌｜Blackjack 賠付 3:2</div>
<div class="small">本遊戲僅供娛樂，籌碼沒有現金價值，不可兌換。</div>
</div>
</div>
</div>
<script src="/socket.io/socket.io.js"></script>
<script>
const socket = io();
let myId = null;
let roomData = null;
let myBetAmount = 1000;

socket.on('connect', () => { myId = socket.id; });

function nickname() {
  return document.getElementById('nickname').value.trim() || '玩家';
}
function createRoom() {
  socket.emit('createRoom', {name:nickname()});
}
function joinRoom() {
  const code = document.getElementById('roomCode').value.trim();
  if (code.length !== 6) { alert('請輸入六位數房間號碼'); return; }
  socket.emit('joinRoom', {name:nickname(),code:code});
}
socket.on('joined', data => {
  document.getElementById('lobby').classList.add('hidden');
  document.getElementById('game').classList.remove('hidden');
  document.getElementById('code').textContent = data.code;
});
socket.on('errorMessage', msg => alert(msg));

function copyCode() {
  const code = document.getElementById('code').textContent;
  if (navigator.clipboard) navigator.clipboard.writeText(code).then(() => alert('房間號碼已複製'));
  else alert('房間號碼：' + code);
}
function addBet(value) {
  if (!roomData || roomData.phase !== 'betting' && roomData.phase !== 'result') return;
  const me = roomData.players.find(p => p.id === myId);
  if (!me) return;
  myBetAmount = Math.min(me.chips, myBetAmount + value);
  socket.emit('setBet', {amount:myBetAmount});
}
function clearBet() {
  myBetAmount = 0;
  socket.emit('setBet', {amount:0});
}
function startGame() { socket.emit('startRound'); }
function action(type) { socket.emit('playerAction', {type:type}); }

function cardHTML(card) {
  if (card.hidden) return '<div class="card back"></div>';
  const red = card.suit === '♥' || card.suit === '♦';
  return '<div class="card ' + (red ? 'redcard' : '') + '"><span>' + card.rank + '</span><span class="suit">' + card.suit + '</span></div>';
}
function render() {
  if (!roomData) return;
  document.getElementById('message').textContent = roomData.message || '';
  document.getElementById('dealerCards').innerHTML = roomData.dealerHand.map(cardHTML).join('');
  document.getElementById('dealerValue').textContent =
    roomData.dealerValue === null ? '莊家明牌' :
    roomData.dealerValue === undefined ? '' : '莊家點數：' + roomData.dealerValue;

  const players = document.getElementById('players');
  players.innerHTML = roomData.players.map(p => {
    const active = p.id === roomData.turnId;
    const host = p.id === roomData.hostId ? ' 👑房主' : '';
    return '<div class="player ' + (active ? 'active' : '') + '">' +
      '<strong>' + escapeText(p.name) + host + '</strong>' +
      '<div class="cards">' + p.hand.map(cardHTML).join('') + '</div>' +
      '<div class="info">點數：' + (p.hand.length ? handTotal(p.hand) : '-') +
      '<br>籌碼：' + Number(p.chips).toLocaleString() +
      '<br>下注：' + Number(p.bet).toLocaleString() +
      '<br>狀態：' + escapeText(p.status) + (active ? ' · 正在操作' : '') + '</div></div>';
  }).join('');

  const me = roomData.players.find(p => p.id === myId);
  if (me) {
    myBetAmount = me.bet;
    document.getElementById('myBet').textContent = '目前下注：' + Number(me.bet).toLocaleString();
  }
  const canBet = roomData.phase === 'betting' || roomData.phase === 'result';
  document.getElementById('startBtn').disabled = !(canBet && myId === roomData.hostId);
}
function handTotal(hand) {
  let total = 0, aces = 0;
  hand.forEach(c => {
    if (c.rank === 'A') { total += 11; aces++; }
    else if (['K','Q','J'].includes(c.rank)) total += 10;
    else total += Number(c.rank);
  });
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}
function escapeText(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
socket.on('roomUpdate', data => {
  roomData = data;
  render();
});
</script>
</body>
</html>`);
});

io.on('connection', socket => {
  socket.on('createRoom', data => {
    const code = makeCode();
    const name = String(data.name || '玩家').slice(0,16);
    const room = {
      code,
      hostId: socket.id,
      players: {},
      dealerHand: [],
      deck: [],
      phase: 'betting',
      turnIndex: 0,
      turnId: null,
      message: '房間已建立，等待朋友加入！'
    };
    room.players[socket.id] = {
      id: socket.id, name, chips: 200000, bet: 1000, hand: [], status: '等待下注'
    };
    rooms[code] = room;
    socket.join(code);
    socket.data.roomCode = code;
    socket.emit('joined', {code});
    updateRoom(room);
  });

  socket.on('joinRoom', data => {
    const code = String(data.code || '').trim();
    const room = rooms[code];
    if (!room) {
      socket.emit('errorMessage', '找不到這個房間，請確認房間號碼。');
      return;
    }
    if (room.phase === 'players' || room.phase === 'dealer') {
      socket.emit('errorMessage', '這一局正在進行，請等下一局再加入。');
      return;
    }
    const name = String(data.name || '玩家').slice(0,16);
    room.players[socket.id] = {
      id: socket.id, name, chips: 200000, bet: 1000, hand: [], status: '等待下注'
    };
    socket.join(code);
    socket.data.roomCode = code;
    socket.emit('joined', {code});
    room.message = name + ' 加入了房間！';
    updateRoom(room);
  });

  socket.on('setBet', data => {
    const room = rooms[socket.data.roomCode];
    if (!room || !['betting','result'].includes(room.phase)) return;
    const player = room.players[socket.id];
    if (!player) return;
    const amount = Math.floor(Number(data.amount));
    if (!Number.isFinite(amount) || amount < 0) return;
    player.bet = Math.min(amount, player.chips);
    player.status = player.bet > 0 ? '等待下注' : '尚未下注';
    updateRoom(room);
  });

  socket.on('startRound', () => {
    const room = rooms[socket.data.roomCode];
    if (!room || room.hostId !== socket.id) return;
    startRound(room);
  });

  socket.on('playerAction', data => {
    const room = rooms[socket.data.roomCode];
    if (!room || room.phase !== 'players' || room.turnId !== socket.id) return;
    const player = room.players[socket.id];
    if (!player || player.status !== 'playing') return;

    if (data.type === 'hit') {
      player.hand.push(room.deck.pop());
      if (handValue(player.hand) > 21) {
        player.status = 'bust';
        room.message = player.name + ' 爆牌了！';
        room.turnIndex++;
        nextTurn(room);
      } else {
        room.message = player.name + ' 要了一張牌';
        updateRoom(room);
      }
      return;
    }

    if (data.type === 'stand') {
      player.status = 'stand';
      room.turnIndex++;
      nextTurn(room);
      return;
    }

    if (data.type === 'double') {
      if (player.hand.length !== 2 || player.chips < player.bet) {
        socket.emit('errorMessage', '加倍需要手上只有兩張牌，並且有足夠籌碼。');
        return;
      }
      player.chips -= player.bet;
      player.bet *= 2;
      player.hand.push(room.deck.pop());
      if (handValue(player.hand) > 21) player.status = 'bust';
      else player.status = 'stand';
      room.turnIndex++;
      room.message = player.name + ' 選擇加倍！';
      nextTurn(room);
    }
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    const room = rooms[code];
    if (!room || !room.players[socket.id]) return;

    const wasTurn = room.turnId === socket.id;
    delete room.players[socket.id];

    if (Object.keys(room.players).length === 0) {
      delete rooms[code];
      return;
    }

    if (room.hostId === socket.id) {
      room.hostId = Object.keys(room.players)[0];
    }

    if (room.phase === 'players' && wasTurn) {
      room.turnIndex++;
      nextTurn(room);
    } else {
      updateRoom(room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Royal 21 server running on port ' + PORT);
});
