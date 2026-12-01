
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const rooms = {};

function makeCode() {
  let code;
  do {
    code = String(Math.floor(100000 + Math.random() * 900000));
  } while (rooms[code]);
  return code;
}

function makeDeck() {
  const suits = ['♠', '♥', '♦', '♣'];
  const ranks = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
  const deck = [];
  suits.forEach(s => ranks.forEach(r => deck.push({rank:r,suit:s})));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i],deck[j]] = [deck[j],deck[i]];
  }
  return deck;
}

function handValue(hand) {
  let total = 0, aces = 0;
  hand.forEach(c => {
    if (c.rank === 'A') { total += 11; aces++; }
    else if (['K','Q','J'].includes(c.rank)) total += 10;
    else total += Number(c.rank);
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
  const hide = room.phase === 'players';
  return {
    code: room.code,
    phase: room.phase,
    hostId: room.hostId,
    turnId: room.turnId,
    message: room.message,
    dealerHand: room.dealerHand.map((c,i) =>
      hide && i === 1 ? {hidden:true} : c
    ),
    dealerValue: hide ? null : handValue(room.dealerHand),
    players: Object.values(room.players).map(p => ({
      id:p.id, name:p.name, chips:p.chips,
      bet:p.bet, hand:p.hand, status:p.status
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

  Object.values(room.players).forEach(p => {
    const total = handValue(p.hand);
    const playerBJ = isBlackjack(p.hand);

    if (p.status === 'bust') {
      p.status = '爆牌';
    } else if (playerBJ && dealerBJ) {
      p.chips += p.bet;
      p.status = '平手';
    } else if (playerBJ) {
      p.chips += Math.floor(p.bet * 2.5);
      p.status = 'BLACKJACK！';
    } else if (dealerBJ) {
      p.status = '莊家 Blackjack';
    } else if (dealerTotal > 21 || total > dealerTotal) {
      p.chips += p.bet * 2;
      p.status = '勝利！';
    } else if (total === dealerTotal) {
      p.chips += p.bet;
      p.status = '平手';
    } else {
      p.status = '落敗';
    }
  });

  room.phase = 'result';
  room.message = '本局結算完成！房主可以開始下一局。';
  updateRoom(room);
}

function nextTurn(room) {
  while (room.turnIndex < room.turnOrder.length) {
    const id = room.turnOrder[room.turnIndex];
    const p = room.players[id];

    if (p && p.status === 'playing') {
      room.turnId = id;
      room.message = '輪到 ' + p.name + ' 操作';
      updateRoom(room);
      return;
    }
    room.turnIndex++;
  }
  dealerPlay(room);
}

function startRound(room) {
  if (!['betting','result'].includes(room.phase)) return;

  const players = Object.values(room.players);
  const ready = players.filter(p => p.bet > 0 && p.bet <= p.chips);

  if (!ready.length) {
    room.message = '至少需要一位玩家有足夠籌碼下注。';
    updateRoom(room);
    return;
  }

  room.deck = makeDeck();
  room.dealerHand = [];
  room.turnOrder = [];
  room.turnIndex = 0;
  room.turnId = null;
  room.phase = 'players';

  players.forEach(p => {
    p.hand = [];
    if (p.bet <= 0 || p.bet > p.chips) {
      p.status = '等待下注';
      return;
    }
    p.chips -= p.bet;
    p.status = 'playing';
    p.hand.push(room.deck.pop(), room.deck.pop());
    room.turnOrder.push(p.id);
    if (isBlackjack(p.hand)) p.status = 'stand';
  });

  room.dealerHand.push(room.deck.pop(), room.deck.pop());
  room.message = '艾琳為大家發牌！祝你好運！';
  nextTurn(room);
}

app.get('/', (req,res) => {
res.send(`<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>皇家 21 點 VIP</title>
<style>
*{box-sizing:border-box}
body{
 margin:0;min-height:100vh;color:#ffe9b0;
 font-family:Arial,"Microsoft JhengHei",sans-serif;
 background:radial-gradient(ellipse at top,#24513b,#07150f 65%,#020806);
}
header{text-align:center;padding:24px 10px 12px}
h1{margin:0;color:#f5d477;font-size:36px;letter-spacing:5px;text-shadow:0 0 22px #d5a43b}
.subtitle{font-size:12px;letter-spacing:4px;color:#c8b989;margin-top:8px}
.panel{max-width:1050px;margin:auto;padding:14px}
.lobby,.gamebox{
 background:linear-gradient(145deg,#1b3026,#07140e);
 border:1px solid #bd9448;border-radius:18px;
 padding:18px;margin-bottom:15px;
 box-shadow:0 12px 35px #0009;
}
input{
 display:block;width:100%;padding:13px;margin:8px 0;
 border:1px solid #ad8744;border-radius:9px;
 background:#06110c;color:white;font-size:16px;
}
button{
 border:1px solid #f5d77e;
 background:linear-gradient(#f2d37e,#a66e20);
 color:#241605;padding:11px 17px;border-radius:10px;
 font-weight:bold;font-size:15px;cursor:pointer;margin:4px;
 transition:.2s;
}
button:hover{transform:translateY(-2px);filter:brightness(1.12)}
button:disabled{opacity:.3;cursor:not-allowed;transform:none}
button.dark{background:linear-gradient(#405b4a,#172a20);color:#ffe9b0}
button.red{background:linear-gradient(#c34c43,#74231e);color:white}
.hidden{display:none!important}
#table{
 background:radial-gradient(ellipse,#24764b,#0b432d 70%,#06291c);
 border:9px solid #a87932;border-radius:48px;
 padding:20px;min-height:280px;
 box-shadow:inset 0 0 40px #0009,0 8px 25px #0008;
}
.section-title{text-align:center;color:#ffdf91;letter-spacing:3px;margin:8px}
.cards{display:flex;justify-content:center;gap:8px;min-height:80px;flex-wrap:wrap;padding:8px}
.card{
 width:51px;height:74px;background:#fff;color:#171717;
 border-radius:8px;padding:5px;
 display:flex;flex-direction:column;justify-content:space-between;
 font-size:18px;font-weight:bold;box-shadow:0 4px 9px #0008;
 animation:deal .45s ease both;
}
.card.redcard{color:#d0202b}
.card .suit{text-align:right;font-size:24px}
.card.back{
 background:repeating-linear-gradient(45deg,#8e1d28,#8e1d28 5px,#f0d48c 5px,#f0d48c 7px);
 border:3px solid white;
}
@keyframes deal{
 from{opacity:0;transform:translateY(-30px) rotate(-12deg) scale(.7)}
 to{opacity:1;transform:translateY(0) rotate(0) scale(1)}
}
.players{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-top:15px}
.player{
 background:#071c14;border:1px solid #98773d;
 border-radius:13px;padding:12px;text-align:center;
 transition:.3s;
}
.player.active{border:2px solid #ffe28c;box-shadow:0 0 22px #e9c45b99;animation:pulse 1.5s infinite}
@keyframes pulse{50%{box-shadow:0 0 28px #e9c45bcc}}
.player strong{color:#ffe3a0}
.info{font-size:13px;color:#d2c69e;line-height:1.9}
#message{text-align:center;color:#ffe18b;font-size:17px;padding:14px}
.small{font-size:12px;color:#b7ad8e;text-align:center;line-height:1.8}
.controls{text-align:center;padding:12px}
.chip{
 display:inline-flex;align-items:center;justify-content:center;
 border:3px dashed white;border-radius:50%;
 width:45px;height:45px;margin:5px;
 color:white;font-size:11px;font-weight:bold;
 cursor:pointer;box-shadow:0 4px 8px #0008;
 transition:.2s;
}
.chip:hover{transform:scale(1.15) rotate(8deg)}
.c1{background:#b12e36}.c2{background:#235da5}
.c3{background:#24834c}.c4{background:#333}
.dealer{
 display:flex;align-items:center;justify-content:center;gap:16px;
 max-width:420px;margin:12px auto 18px;padding:12px;
 border:1px solid #cba65a;border-radius:16px;
 background:linear-gradient(120deg,#172c22,#293d2d);
 box-shadow:0 5px 20px #0008;
}
.dealer-avatar{
 width:76px;height:76px;border-radius:50%;
 display:flex;align-items:center;justify-content:center;
 font-size:48px;
 background:radial-gradient(circle at 35% 25%,#f5d8ad,#a96c4a 70%,#40231b);
 border:3px solid #e4c16c;
 box-shadow:0 0 15px #d6b25c88;
}
.dealer-name{font-size:19px;color:#ffe2a0;font-weight:bold}
.dealer-talk{font-size:12px;color:#d8c9a4;margin-top:5px}
#myBet{margin:10px;color:#ffe7a5;font-weight:bold}
#resultBanner{text-align:center;font-size:22px;color:#ffe08a;min-height:28px;text-shadow:0 0 14px #ffb52c}
footer{text-align:center;color:#a99a72;font-size:11px;padding:12px}
@media(max-width:600px){
 h1{font-size:27px}#table{border-radius:25px;padding:10px}
 .panel{padding:8px}.card{width:43px;height:65px}
 .dealer{gap:10px}.dealer-avatar{width:65px;height:65px}
}
</style>
</head>
<body>
<header>
<h1>♛ ROYAL 21 ♛</h1>
<div class="subtitle">ROYAL BLACKJACK · VIP CASINO</div>
</header>
<div class="panel">
<div id="lobby" class="lobby">
<h2 style="color:#f5d477;text-align:center">歡迎來到皇家賭場</h2>
<input id="nickname" maxlength="16" placeholder="輸入你的玩家暱稱">
<button onclick="createRoom()">建立新房間</button>
<hr style="border-color:#66532f;margin:18px 0">
<input id="roomCode" maxlength="6" placeholder="輸入朋友提供的六位數房間號碼">
<button class="dark" onclick="joinRoom()">加入朋友房間</button>
<div class="small">建立房間後，把房間號碼分享給朋友即可一起遊玩。</div>
</div>

<div id="game" class="hidden">
<div class="gamebox">
<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
<strong>房間號碼：<span id="code" style="color:#ffe18b"></span></strong>
<button class="dark" onclick="copyCode()">複製房間號碼</button>
</div>

<div class="dealer">
<div class="dealer-avatar">👩🏻‍💼</div>
<div>
<div class="dealer-name">艾琳 · ERIN</div>
<div class="dealer-talk" id="dealerTalk">歡迎光臨皇家賭場，祝您手氣順利！</div>
</div>
</div>

<div id="message">歡迎來到皇家賭場</div>
<div id="resultBanner"></div>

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
<div id="myBet">目前下注：1,000</div>
<button class="dark" onclick="clearBet()">清除下注</button>
<button id="startBtn" onclick="startGame()">開始發牌</button>
<hr style="border-color:#66532f;margin:15px 0">
<button onclick="action('hit')">要牌 HIT</button>
<button class="dark" onclick="action('stand')">停牌 STAND</button>
<button class="red" onclick="action('double')">加倍 DOUBLE</button>
<div style="margin-top:12px">
<button class="dark" id="soundBtn" onclick="toggleSound()">🔊 音效：開啟</button>
</div>
</div>

<div class="small">A 可計 1 或 11｜莊家 17 點停牌｜Blackjack 賠付 3:2</div>
<div class="small">本遊戲僅供娛樂，籌碼沒有現金價值，不可兌換。</div>
</div>
</div>
</div>
<footer>ROYAL 21 · PRIVATE VIP TABLE</footer>

<script src="/socket.io/socket.io.js"></script>
<script>
const socket = io();
let myId = null, roomData = null, myBetAmount = 1000;
let soundOn = true, audioCtx = null, previousCounts = {};

socket.on('connect',()=>{myId=socket.id;});

function audio() {
  if (!soundOn) return null;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  } catch(e) { return null; }
}
function tone(freq,duration,type='sine',volume=.06) {
  const ctx=audio();
  if(!ctx)return;
  const osc=ctx.createOscillator(),gain=ctx.createGain();
  osc.type=type;osc.frequency.value=freq;
  gain.gain.setValueAtTime(volume,ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+duration);
  osc.connect(gain);gain.connect(ctx.destination);
  osc.start();osc.stop(ctx.currentTime+duration);
}
function sound(kind) {
  if(kind==='card'){tone(650,.09,'triangle');}
  if(kind==='chip'){tone(900,.07,'sine');tone(1200,.08,'sine');}
  if(kind==='win'){tone(523,.2);setTimeout(()=>tone(659,.2),130);setTimeout(()=>tone(784,.35),260);}
  if(kind==='lose'){tone(220,.25,'triangle');setTimeout(()=>tone(160,.3,'triangle'),180);}
}
function toggleSound(){
  soundOn=!soundOn;
  document.getElementById('soundBtn').textContent=soundOn?'🔊 音效：開啟':'🔇 音效：關閉';
  if(soundOn)sound('chip');
}
function nickname(){
  return document.getElementById('nickname').value.trim()||'玩家';
}
function createRoom(){
  audio();socket.emit('createRoom',{name:nickname()});
}
function joinRoom(){
  audio();
  const code=document.getElementById('roomCode').value.trim();
  if(code.length!==6){alert('請輸入六位數房間號碼');return;}
  socket.emit('joinRoom',{name:nickname(),code});
}
socket.on('joined',data=>{
  document.getElementById('lobby').classList.add('hidden');
  document.getElementById('game').classList.remove('hidden');
  document.getElementById('code').textContent=data.code;
});
socket.on('errorMessage',msg=>alert(msg));

function copyCode(){
  const code=document.getElementById('code').textContent;
  if(navigator.clipboard){
    navigator.clipboard.writeText(code).then(()=>alert('房間號碼已複製'));
  } else alert('房間號碼：'+code);
}
function addBet(value){
  audio();sound('chip');
  if(!roomData||!['betting','result'].includes(roomData.phase))return;
  const me=roomData.players.find(p=>p.id===myId);
  if(!me)return;
  myBetAmount=Math.min(me.chips,myBetAmount+value);
  socket.emit('setBet',{amount:myBetAmount});
}
function clearBet(){
  myBetAmount=0;
  socket.emit('setBet',{amount:0});
}
function startGame(){audio();socket.emit('startRound');}
function action(type){audio();socket.emit('playerAction',{type});}

function cardHTML(card){
  if(card.hidden)return '<div class="card back"></div>';
  const red=card.suit==='♥'||card.suit==='♦';
  return '<div class="card '+(red?'redcard':'')+'"><span>'+
    escapeText(card.rank)+'</span><span class="suit">'+
    escapeText(card.suit)+'</span></div>';
}
function escapeText(value){
  return String(value).replace(/[&<>"']/g,c=>({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}
function handTotal(hand){
  let total=0,aces=0;
  hand.forEach(c=>{
    if(c.rank==='A'){total+=11;aces++;}
    else if(['K','Q','J'].includes(c.rank))total+=10;
    else total+=Number(c.rank);
  });
  while(total>21&&aces>0){total-=10;aces--;}
  return total;
}
function render(){
  if(!roomData)return;
  document.getElementById('message').textContent=roomData.message||'';
  document.getElementById('dealerCards').innerHTML=roomData.dealerHand.map(cardHTML).join('');
  document.getElementById('dealerValue').textContent=
    roomData.dealerValue===null?'莊家明牌':
    '莊家點數：'+roomData.dealerValue;

  const players=document.getElementById('players');
  players.innerHTML=roomData.players.map(p=>{
    const active=p.id===roomData.turnId;
    const host=p.id===roomData.hostId?' 👑房主':'';
    return '<div class="player '+(active?'active':'')+'">'+
      '<strong>'+escapeText(p.name)+host+'</strong>'+
      '<div class="cards">'+p.hand.map(cardHTML).join('')+'</div>'+
      '<div class="info">點數：'+(p.hand.length?handTotal(p.hand):'-')+
      '<br>籌碼：'+Number(p.chips).toLocaleString()+
      '<br>下注：'+Number(p.bet).toLocaleString()+
      '<br>狀態：'+escapeText(p.status)+
      (active?' · 正在操作':'')+'</div></div>';
  }).join('');

  const me=roomData.players.find(p=>p.id===myId);
  if(me){
    myBetAmount=me.bet;
    document.getElementById('myBet').textContent='目前下注：'+Number(me.bet).toLocaleString();
  }

  const canBet=['betting','result'].includes(roomData.phase);
  document.getElementById('startBtn').disabled=!(canBet&&myId===roomData.hostId);

  const talk=document.getElementById('dealerTalk');
  const banner=document.getElementById('resultBanner');
  banner.textContent='';
  if(roomData.phase==='result'){
    const mine=roomData.players.find(p=>p.id===myId);
    if(mine&&mine.status==='BLACKJACK！'){
      banner.textContent='♛ BLACKJACK！恭喜！ ♛';
      talk.textContent='太精彩了！恭喜您拿下 Blackjack！';
    } else if(mine&&mine.status==='勝利！'){
      banner.textContent='✦ YOU WIN ✦';
      talk.textContent='恭喜您贏得這一局！';
    } else if(mine&&mine.status==='爆牌'){
      banner.textContent='BUST！';
      talk.textContent='哎呀，超過 21 點了！下局再加油。';
    } else {
      talk.textContent='本局已結束，準備迎接下一局吧！';
    }
  } else if(roomData.phase==='players'){
    talk.textContent=roomData.turnId===myId?
      '輪到您了，請選擇要牌或停牌。':'請稍候，其他玩家正在操作。';
  } else {
    talk.textContent='歡迎光臨皇家賭場，祝您手氣順利！';
  }

  const counts={};
  roomData.players.forEach(p=>counts[p.id]=p.hand.length);
  counts.dealer=roomData.dealerHand.length;
  let newCard=false;
  Object.keys(counts).forEach(k=>{
    if(counts[k]>(previousCounts[k]||0))newCard=true;
  });
  if(newCard)sound('card');
  if(roomData.phase==='result'&&previousPhase!=='result'){
    const mine=roomData.players.find(p=>p.id===myId);
    if(mine&&['勝利！','BLACKJACK！'].includes(mine.status))sound('win');
    else sound('lose');
  }
  previousCounts=counts;
  previousPhase=roomData.phase;
}
let previousPhase='';
socket.on('roomUpdate',data=>{roomData=data;render();});
</script>
</body>
</html>`);
});

io.on('connection',socket=>{
  socket.on('createRoom',data=>{
    const code=makeCode();
    const name=String(data.name||'玩家').slice(0,16);
    const room={
      code,hostId:socket.id,players:{},dealerHand:[],deck:[],
      phase:'betting',turnOrder:[],turnIndex:0,turnId:null,
      message:'房間已建立，艾琳歡迎您的到來！'
    };
    room.players[socket.id]={
      id:socket.id,name,chips:200000,bet:1000,
      hand:[],status:'等待下注'
    };
    rooms[code]=room;
    socket.join(code);
    socket.data.roomCode=code;
    socket.emit('joined',{code});
    updateRoom(room);
  });

  socket.on('joinRoom',data=>{
    const code=String(data.code||'').trim();
    const room=rooms[code];
    if(!room){
      socket.emit('errorMessage','找不到這個房間，請確認房間號碼。');
      return;
    }
    if(!['betting','result'].includes(room.phase)){
      socket.emit('errorMessage','這一局正在進行，請等下一局再加入。');
      return;
    }
    const name=String(data.name||'玩家').slice(0,16);
    room.players[socket.id]={
      id:socket.id,name,chips:200000,bet:1000,
      hand:[],status:'等待下注'
    };
    socket.join(code);
    socket.data.roomCode=code;
    socket.emit('joined',{code});
    room.message=name+' 加入了皇家賭場！';
    updateRoom(room);
  });

  socket.on('setBet',data=>{
    const room=rooms[socket.data.roomCode];
    if(!room||!['betting','result'].includes(room.phase))return;
    const p=room.players[socket.id];
    if(!p)return;
    const amount=Math.floor(Number(data.amount));
    if(!Number.isFinite(amount)||amount<0)return;
    p.bet=Math.min(amount,p.chips);
    p.status=p.bet>0?'等待下注':'尚未下注';
    updateRoom(room);
  });

  socket.on('startRound',()=>{
    const room=rooms[socket.data.roomCode];
    if(!room||room.hostId!==socket.id)return;
    startRound(room);
  });

  socket.on('playerAction',data=>{
    const room=rooms[socket.data.roomCode];
    if(!room||room.phase!=='players'||room.turnId!==socket.id)return;
    const p=room.players[socket.id];
    if(!p||p.status!=='playing')return;

    if(data.type==='hit'){
      p.hand.push(room.deck.pop());
      if(handValue(p.hand)>21){
        p.status='bust';
        room.message=p.name+' 爆牌了！';
        room.turnIndex++;
        nextTurn(room);
      }else{
        room.message=p.name+' 要了一張牌';
        updateRoom(room);
      }
      return;
    }

    if(data.type==='stand'){
      p.status='stand';
      room.turnIndex++;
      room.message=p.name+' 停牌';
      nextTurn(room);
      return;
    }

    if(data.type==='double'){
      if(p.hand.length!==2||p.chips<p.bet){
        socket.emit('errorMessage','加倍需要只有兩張牌，並且有足夠籌碼。');
        return;
      }
      p.chips-=p.bet;
      p.bet*=2;
      p.hand.push(room.deck.pop());
      p.status=handValue(p.hand)>21?'bust':'stand';
      room.turnIndex++;
      room.message=p.name+' 選擇加倍！';
      nextTurn(room);
    }
  });

  socket.on('disconnect',()=>{
    const code=socket.data.roomCode;
    const room=rooms[code];
    if(!room||!room.players[socket.id])return;

    const wasTurn=room.turnId===socket.id;
    delete room.players[socket.id];

    if(!Object.keys(room.players).length){
      delete rooms[code];
      return;
    }

    if(room.hostId===socket.id){
      room.hostId=Object.keys(room.players)[0];
    }

    if(room.phase==='players'&&wasTurn){
      room.turnIndex++;
      nextTurn(room);
    }else{
      updateRoom(room);
    }
  });
});

const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log('Royal 21 VIP running on '+PORT));
