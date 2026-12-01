
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map();
const suits = ["♠", "♥", "♦", "♣"];

function card() {
  const rank = ["A","2","3","4","5","6","7","8","9","10","J","Q","K"][Math.floor(Math.random()*13)];
  return { rank, suit: suits[Math.floor(Math.random()*4)] };
}
function score(hand) {
  let total = 0, aces = 0;
  for (const c of hand) {
    if (c.rank === "A") { total += 11; aces++; }
    else total += ["K","Q","J"].includes(c.rank) ? 10 : Number(c.rank);
  }
  while (total > 21 && aces) { total -= 10; aces--; }
  return total;
}
function makeRoom() {
  let code;
  do { code = String(Math.floor(100000 + Math.random()*900000)); }
  while (rooms.has(code));
  const room = { code, players: {}, dealer: [], active: false };
  rooms.set(code, room);
  return room;
}
function publicRoom(room) {
  const active = room.active;
  return {
    code: room.code,
    active,
    dealer: active ? [room.dealer[0], { rank: "?", suit: "?" }] : room.dealer,
    dealerScore: active ? "?" : score(room.dealer),
    players: Object.values(room.players).map(p => ({
      name: p.name, chips: p.chips, hand: p.hand,
      total: p.hand.length ? score(p.hand) : 0,
      status: p.status, bet: p.bet
    }))
  };
}
function update(room) {
  io.to(room.code).emit("table", publicRoom(room));
}
function finish(room) {
  while (score(room.dealer) < 17) room.dealer.push(card());
  const dealerTotal = score(room.dealer);
  for (const p of Object.values(room.players)) {
    if (p.status === "playing") p.status = "stand";
    const total = score(p.hand);
    if (total > 21) p.result = "爆牌，輸了";
    else if (dealerTotal > 21 || total > dealerTotal) {
      p.chips += p.bet * 2;
      p.result = "恭喜贏了！";
    } else if (total === dealerTotal) {
      p.chips += p.bet;
      p.result = "平手，退回下注";
    } else p.result = "莊家勝出";
    if (p.chips <= 0) p.result = "GAME OVER";
  }
  room.active = false;
  update(room);
}
function checkFinish(room) {
  if (Object.values(room.players).every(p => p.status !== "playing")) finish(room);
  else update(room);
}

app.get("/", (req, res) => res.send(`<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>皇家 21 點</title><script src="/socket.io/socket.io.js"></script>
<style>
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse,#176344,#071e19);color:#fff;font-family:Arial,sans-serif;text-align:center}
header{padding:22px;font-size:30px;color:#f5d77b;font-weight:bold;letter-spacing:3px}
.panel{max-width:850px;margin:12px auto;padding:20px;background:#102b24;border:1px solid #c6a65a;border-radius:18px}
input,button{padding:12px;margin:6px;border-radius:9px;border:0;font-size:16px}
input{width:190px}button{background:#d6b45f;color:#201708;font-weight:bold;cursor:pointer}
button:disabled{opacity:.4;cursor:not-allowed}.cards{font-size:35px;min-height:55px}
.playing{color:#ffdc78}.red{color:#ff7373}.player{display:inline-block;background:#183d31;border:1px solid #b99b50;border-radius:12px;padding:12px;margin:7px;min-width:150px}
#status{color:#f5d77b;min-height:25px}.small{color:#c9d6cf;font-size:13px}
</style></head><body>
<header>♛ ROYAL 21 ♛</header>
<div class="panel" id="entry">
<h2>歡迎來到皇家 21 點</h2>
<input id="name" placeholder="輸入你的暱稱" maxlength="16">
<br><button onclick="createRoom()">建立房間</button>
<br><input id="code" placeholder="六位數房間代碼" maxlength="6">
<button onclick="joinRoom()">加入房間</button>
<p class="small">每位玩家初始籌碼 200,000｜純娛樂虛擬籌碼</p>
</div>
<div class="panel" id="game" style="display:none">
<h2>房間：<span id="roomCode"></span></h2>
<div id="status">等待玩家加入</div>
<h3>莊家</h3><div class="cards" id="dealer"></div><div id="dealerScore"></div>
<hr><h3>玩家座位</h3><div id="players"></div>
<button id="start" onclick="startRound()">開始新一局</button>
<br><button id="hit" onclick="act('hit')">要牌</button>
<button id="stand" onclick="act('stand')">停牌</button>
<p class="small">每局下注 1,000 虛擬籌碼。沒有籌碼就 GAME OVER。</p>
</div>
<script>
const socket=io();let myName="",myRoom="",joined=false;
function createRoom(){myName=document.getElementById("name").value.trim();if(!myName)return alert("請先輸入暱稱");socket.emit("create",{name:myName});}
function joinRoom(){myName=document.getElementById("name").value.trim();const code=document.getElementById("code").value.trim();if(!myName||!code)return alert("請輸入暱稱和房間代碼");socket.emit("join",{name:myName,code});}
socket.on("joined",data=>{joined=true;myRoom=data.code;document.getElementById("entry").style.display="none";document.getElementById("game").style.display="block";document.getElementById("roomCode").textContent=myRoom;});
socket.on("errorMsg",msg=>alert(msg));
socket.on("table",r=>{
 document.getElementById("dealer").textContent=r.dealer.map(c=>c.rank+c.suit).join("　");
 document.getElementById("dealerScore").textContent="點數："+r.dealerScore;
 document.getElementById("players").innerHTML=r.players.map(p=>'<div class="player"><b>'+escapeHtml(p.name)+'</b><br>籌碼：'+p.chips.toLocaleString()+'<br><div class="cards">'+p.hand.map(c=>c.rank+c.suit).join("　")+'</div>點數：'+p.total+'<br>'+p.status+'<br>'+(p.result||"")+'</div>').join("");
 document.getElementById("status").textContent=r.active?"本局進行中":"等待開始下一局";
 document.getElementById("start").disabled=r.active;
 document.getElementById("hit").disabled=!r.active;
 document.getElementById("stand").disabled=!r.active;
});
function escapeHtml(s){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function startRound(){socket.emit("start");}
function act(action){socket.emit("action",action);}
</script></body></html>`));

io.on("connection", socket => {
  socket.on("create", data => {
    const name = String(data.name || "").trim().slice(0,16);
    if (!name) return socket.emit("errorMsg","請輸入暱稱");
    const room = makeRoom();
    room.players[socket.id] = { name, chips: 200000, hand: [], status: "waiting", bet: 0 };
    socket.join(room.code);
    socket.emit("joined",{code:room.code});
    update(room);
  });
  socket.on("join", data => {
    const room = rooms.get(String(data.code || "").trim());
    const name = String(data.name || "").trim().slice(0,16);
    if (!room) return socket.emit("errorMsg","找不到房間，請確認六位數代碼");
    if (!name) return socket.emit("errorMsg","請輸入暱稱");
    if (room.active) return socket.emit("errorMsg","這局正在進行，請稍後再加入");
    room.players[socket.id] = { name, chips: 200000, hand: [], status: "waiting", bet: 0 };
    socket.join(room.code);
    socket.emit("joined",{code:room.code});
    update(room);
  });
  socket.on("start", () => {
    const room = [...rooms.values()].find(r => r.players[socket.id]);
    if (!room || room.active) return;
    const players = Object.values(room.players).filter(p => p.chips >= 1000);
    if (!players.length) return socket.emit("errorMsg","所有玩家都沒有足夠籌碼，GAME OVER");
    room.dealer = [card(),card()];
    room.active = true;
    for (const p of Object.values(room.players)) {
      p.hand=[]; p.bet=0; p.result="";
      if (p.chips >= 1000) {
        p.chips -= 1000; p.bet=1000;
        p.hand=[card(),card()];
        p.status=score(p.hand)===21?"stand":"playing";
        if(score(p.hand)===21)p.result="Blackjack！";
      } else p.status="GAME OVER";
    }
    checkFinish(room);
  });
  socket.on("action", action => {
    const room = [...rooms.values()].find(r => r.players[socket.id]);
    const p = room && room.players[socket.id];
    if (!room || !room.active || !p || p.status !== "playing") return;
    if (action === "hit") {
      p.hand.push(card());
      if (score(p.hand) >= 21) p.status = "stand";
    } else if (action === "stand") p.status = "stand";
    checkFinish(room);
  });
  socket.on("disconnect", () => {
    for (const room of rooms.values()) {
      if (room.players[socket.id]) {
        delete room.players[socket.id];
        if (room.active) checkFinish(room);
        else update(room);
      }
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Royal 21 running on port " + PORT));
