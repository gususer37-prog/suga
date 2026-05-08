// ═══════════════════════════════════════════════════
// POKER2 — Clean rebuild, all bugs fixed
// ═══════════════════════════════════════════════════

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { getDatabase, ref, set, get, push, onValue, update, remove, off } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyCLcnxxyr3MgEy1cQ-UzOsL4cF-VPR1eMg",
  authDomain: "pokr-f051e.firebaseapp.com",
  projectId: "pokr-f051e",
  storageBucket: "pokr-f051e.firebasestorage.app",
  messagingSenderId: "88572691623",
  appId: "1:88572691623:web:d8d46f4fe9ddce8bf8c782",
  databaseURL: "https://pokr-f051e-default-rtdb.firebaseio.com"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getDatabase(app);

const EMAILJS_SERVICE  = "service_4u5ebw8";
const EMAILJS_TEMPLATE = "template_7cuhomk";
const EMAILJS_KEY      = "98eBvoZGMVLiK22Q2";
const MIN_TO_JOIN      = 50;

let currentUser = null, currentRoom = null, currentRoomId = null;
let roomListener = null, roomsListener = null, userListener = null;
let myTurnTimer = null, adminUserCache = {};

const SUITS = ['♠','♥','♦','♣'];
const RANKS = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const RED   = ['♥','♦'];

// ── DECK ─────────────────────────────────────────────
function createDeck() {
  const d = [];
  for (const s of SUITS) for (const r of RANKS) d.push({rank:r, suit:s});
  return shuffle(d);
}
function shuffle(a) {
  const b = [...a];
  for (let i = b.length-1; i > 0; i--) {
    const j = Math.floor(Math.random()*(i+1));
    [b[i],b[j]] = [b[j],b[i]];
  }
  return b;
}

// ── CARD RENDER ───────────────────────────────────────
function renderCard(card, hidden=false) {
  const d = document.createElement('div');
  d.className = 'playing-card' + (hidden?' back':'') + (card&&RED.includes(card.suit)?' red':'');
  if (!hidden && card) {
    const r = document.createElement('div'); r.className='card-rank'; r.textContent=card.rank;
    const s = document.createElement('div'); s.className='card-suit'; s.textContent=card.suit;
    d.appendChild(r); d.appendChild(s);
  }
  return d;
}

// ── HAND EVALUATION ──────────────────────────────────
function rankVal(r) { return RANKS.indexOf(r); }

function evaluateHand(cards) {
  if (!cards || cards.length < 2) return {name:'High Card', score:0};
  if (cards.length < 5) {
    const rv = cards.map(c=>rankVal(c.rank)).sort((a,b)=>b-a);
    const cnt = {}; for (const r of rv) cnt[r]=(cnt[r]||0)+1;
    if (Math.max(...Object.values(cnt)) === 2) return {name:'One Pair', score:1000+rv[0]};
    return {name:'High Card', score:rv[0]};
  }
  const combos = getCombos(cards, 5);
  let best = null;
  for (const c of combos) { const r=eval5(c); if (!best||r.score>best.score) best=r; }
  return best;
}

function getCombos(arr, k) {
  if (k===arr.length) return [arr];
  if (k===1) return arr.map(x=>[x]);
  const res = [];
  for (let i=0; i<=arr.length-k; i++) {
    const rest = getCombos(arr.slice(i+1), k-1);
    for (const r of rest) res.push([arr[i],...r]);
  }
  return res;
}

function eval5(cards) {
  const ranks = cards.map(c=>rankVal(c.rank)).sort((a,b)=>b-a);
  const suits = cards.map(c=>c.suit);
  const cnt = {}; for (const r of ranks) cnt[r]=(cnt[r]||0)+1;
  const counts = Object.values(cnt).sort((a,b)=>b-a);
  const isF = new Set(suits).size === 1;
  const isS = ranks[0]-ranks[4]===4 && new Set(ranks).size===5;
  const isLS = JSON.stringify(ranks)===JSON.stringify([12,3,2,1,0]);
  const top = ranks[0];
  let name, score;
  if (isF&&(isS||isLS)) { name=top===12&&isS?'Royal Flush':'Straight Flush'; score=(top===12&&isS?9000:8000)+top; }
  else if (counts[0]===4) { name='Four of a Kind'; score=7000+top; }
  else if (counts[0]===3&&counts[1]===2) { name='Full House'; score=6000+top; }
  else if (isF) { name='Flush'; score=5000+top; }
  else if (isS||isLS) { name='Straight'; score=4000+top; }
  else if (counts[0]===3) { name='Three of a Kind'; score=3000+top; }
  else if (counts[0]===2&&counts[1]===2) { name='Two Pair'; score=2000+top; }
  else if (counts[0]===2) { name='One Pair'; score=1000+top; }
  else { name='High Card'; score=top; }
  return {name, score};
}

function highlightHand(handName) {
  document.querySelectorAll('.hand-item').forEach(el=>el.classList.toggle('active-hand', el.dataset.rank===handName));
  const box = document.getElementById('my-hand-box');
  const val = document.getElementById('my-hand-value');
  if (handName) { box.style.display='block'; val.textContent=handName; }
  else box.style.display='none';
}

// ── AUTH ──────────────────────────────────────────────
window.switchTab = function(tab) {
  document.querySelectorAll('.tab-btn').forEach((b,i)=>b.classList.toggle('active',(i===0&&tab==='login')||(i===1&&tab==='register')));
  document.getElementById('login-form').classList.toggle('active', tab==='login');
  document.getElementById('register-form').classList.toggle('active', tab==='register');
};

window.autoFillUsername = function() {
  const email = document.getElementById('reg-email').value.trim();
  const un = document.getElementById('reg-username');
  if (email && !un._userEdited) {
    const base = email.split('@')[0].replace(/[^a-zA-Z0-9]/g,'');
    un.value = base.charAt(0).toUpperCase()+base.slice(1);
  }
};

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('tab-login')?.addEventListener('click', ()=>window.switchTab('login'));
  document.getElementById('tab-register')?.addEventListener('click', ()=>window.switchTab('register'));
  document.getElementById('btn-login')?.addEventListener('click', ()=>window.loginUser());
  document.getElementById('btn-register')?.addEventListener('click', ()=>window.registerUser());
  document.getElementById('btn-forgot')?.addEventListener('click', e=>{e.preventDefault();window.showForgotPassword();});
  document.getElementById('reg-email')?.addEventListener('input', ()=>window.autoFillUsername());
  document.getElementById('reg-username')?.addEventListener('input', e=>{ e.target._userEdited=e.target.value.length>0; });
  document.getElementById('login-password')?.addEventListener('keydown', e=>{ if(e.key==='Enter') window.loginUser(); });
  document.getElementById('login-email')?.addEventListener('keydown', e=>{ if(e.key==='Enter') window.loginUser(); });
  document.getElementById('reg-password')?.addEventListener('keydown', e=>{ if(e.key==='Enter') window.registerUser(); });
});

window.registerUser = async function() {
  const btn = document.getElementById('btn-register');
  const username = document.getElementById('reg-username').value.trim();
  const email    = document.getElementById('reg-email').value.trim();
  const password = document.getElementById('reg-password').value;
  if (!username||!email||!password) { showError('Бүх талбарыг бөглөнө үү'); return; }
  if (password.length < 6) { showError('Нууц үг хамгийн багадаа 6 тэмдэгт'); return; }
  if (btn) { btn.disabled=true; const s=btn.querySelector('span'); if(s) s.textContent='Бүртгэж байна...'; }
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await set(ref(db,`users/${cred.user.uid}`), {
      username, email, points:5000, createdAt:Date.now(),
      isAdmin:false, isBlocked:false, gamesPlayed:0, gamesWon:0
    });
    showNotification(`🎉 Тавтай морилно уу, ${username}! Эхлэх оноо: 5,000 pts`, 'success');
  } catch(err) {
    showError(fbErr(err.code));
    if (btn) { btn.disabled=false; const s=btn.querySelector('span'); if(s) s.textContent='Бүртгүүлж эхлэх'; }
  }
};

window.loginUser = async function() {
  const btn   = document.getElementById('btn-login');
  const email = document.getElementById('login-email').value.trim();
  const pass  = document.getElementById('login-password').value;
  if (!email||!pass) { showError('Бүх талбарыг бөглөнө үү'); return; }
  if (btn) { btn.disabled=true; const s=btn.querySelector('span'); if(s) s.textContent='Нэвтэрч байна...'; }
  try {
    await signInWithEmailAndPassword(auth, email, pass);
    if (btn) { btn.disabled=false; const s=btn.querySelector('span'); if(s) s.textContent='Нэвтрэх'; }
  } catch(err) {
    showError(fbErr(err.code));
    if (btn) { btn.disabled=false; const s=btn.querySelector('span'); if(s) s.textContent='Нэвтрэх'; }
  }
};

window.logoutUser = async function() { if(currentRoomId) await leaveGame(); await signOut(auth); };

window.showForgotPassword = async function() {
  const email = prompt('И-мэйл хаягаа оруулна уу:');
  if (!email) return;
  try { await sendPasswordResetEmail(auth, email); showNotification('Нууц үг сэргээх холбоос илгээлээ ✉️','success'); }
  catch(err) { showError(fbErr(err.code)); }
};

function fbErr(code) {
  const m = {
    'auth/email-already-in-use':'Энэ и-мэйл бүртгэлтэй байна',
    'auth/invalid-email':'И-мэйл буруу байна',
    'auth/wrong-password':'Нууц үг буруу байна',
    'auth/user-not-found':'Хэрэглэгч олдсонгүй',
    'auth/weak-password':'Нууц үг хэт богино байна',
    'auth/too-many-requests':'Хэт олон оролдлого',
    'auth/invalid-credential':'И-мэйл эсвэл нууц үг буруу байна'
  };
  return m[code] || 'Алдаа гарлаа';
}

function showError(msg) { const el=document.getElementById('auth-error'); if(el) el.textContent=msg; }

onAuthStateChanged(auth, async (user) => {
  if (user) {
    const snap = await get(ref(db,`users/${user.uid}`));
    if (!snap.exists()) { await signOut(auth); return; }
    const d = snap.val();
    if (d.isBlocked) { showNotification('Таны акаунт блоклогдсон байна','error'); await signOut(auth); return; }
    currentUser = {uid:user.uid, ...d};
    setupUserListener(user.uid);
    showScreen('lobby-screen');
    setupLobby();
  } else {
    currentUser = null;
    showScreen('auth-screen');
    initCardRain();
    // Always reset auth buttons when returning to auth screen
    ['btn-login','btn-register'].forEach(id => {
      const b = document.getElementById(id);
      if (!b) return;
      b.disabled = false;
      const s = b.querySelector('span');
      if (s) s.textContent = id==='btn-login' ? 'Нэвтрэх' : 'Бүртгүүлж эхлэх';
    });
    const ae = document.getElementById('auth-error');
    if (ae) ae.textContent = '';
  }
});

function setupUserListener(uid) {
  if (userListener) { userListener(); userListener=null; }
  userListener = onValue(ref(db,`users/${uid}`), snap => {
    if (!snap.exists()) return;
    currentUser = {uid, ...snap.val()};
    const pts = currentUser.points||0;
    const el = document.getElementById('nav-points');
    if (el) el.textContent = pts.toLocaleString();
    const av = document.getElementById('nav-avatar');
    if (av) av.textContent = (currentUser.username||'P')[0].toUpperCase();
    const gp = document.getElementById('game-user-points');
    if (gp) gp.textContent = pts.toLocaleString();
    if (currentUser.isAdmin) {
      const ab = document.getElementById('admin-btn');
      if (ab) ab.style.display = 'block';
    }
    // Broke check while in game
    if (currentRoomId && pts <= 0) {
      const mp = currentRoom?.players?.[uid];
      if (mp && !mp.folded) {
        showBroke();
        if (currentRoom?.currentPlayer===uid && currentRoom?.status==='playing') {
          playerAction('fold');
        }
      }
    }
  });
}

function showBroke() { const e=document.getElementById('broke-overlay'); if(e) e.style.display='flex'; }
function hideBroke() { const e=document.getElementById('broke-overlay'); if(e) e.style.display='none'; }

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => {
    const on = s.id===id;
    s.classList.toggle('active', on);
    s.style.display = on ? 'flex' : 'none';
  });
}

window.showLobby  = function() { showScreen('lobby-screen'); };
window.showAdmin  = function() { showScreen('admin-screen'); loadAdminData(); };

// ── LOBBY ─────────────────────────────────────────────
function setupLobby() {
  if (roomsListener) { roomsListener(); roomsListener=null; }
  roomsListener = onValue(ref(db,'rooms'), snap => {
    const grid = document.getElementById('rooms-grid');
    if (!snap.exists()) {
      grid.innerHTML = '<div class="loading-rooms">Ширээ байхгүй. Шинэ ширээ үүсгэнэ үү!</div>';
      return;
    }
    grid.innerHTML = '';
    Object.entries(snap.val()).forEach(([id,room]) => grid.appendChild(mkRoomCard(id,room)));
  });
}

function mkRoomCard(id, room) {
  const players   = Object.values(room.players||{});
  const count     = players.length;
  const isFull    = count >= (room.maxPlayers||6);
  const isPlaying = room.status === 'playing';
  const alreadyIn = players.find(p => p.uid===currentUser?.uid);
  const card = document.createElement('div');
  card.className = 'room-card';
  card.innerHTML = `
    <div class="room-card-header">
      <div class="room-name">${room.name}</div>
      <div class="room-status ${isFull?'status-full':isPlaying?'status-playing':'status-waiting'}">
        ${isFull?'ДҮҮРСЭН':isPlaying?'ТОГЛООМД':'ХҮЛЭЭЖ'}
      </div>
    </div>
    <div class="room-info">
      <div class="room-info-item"><div class="room-info-label">Тоглогч</div><div class="room-info-value">${count}/${room.maxPlayers||6}</div></div>
      <div class="room-info-item"><div class="room-info-label">Min буй</div><div class="room-info-value">${room.minBet||50}</div></div>
      <div class="room-info-item"><div class="room-info-label">Pot</div><div class="room-info-value">${room.pot||0}</div></div>
      <div class="room-info-item"><div class="room-info-label">Раунд</div><div class="room-info-value">${room.round||0}</div></div>
    </div>
    <div class="room-players">${players.map(p=>`<div class="player-chip">${p.username}</div>`).join('')}</div>
    <button class="btn-join" ${isFull&&!alreadyIn?'disabled':''} onclick="joinRoom('${id}')">
      ${alreadyIn?'▶ Буцах':isFull?'Дүүрсэн':isPlaying?'👁 Нэгдэх':'+ Нэгдэх'}
    </button>`;
  return card;
}

// ── CREATE ROOM ───────────────────────────────────────
let _roomBet=50, _roomMax=6;

window.openCreateRoomModal = function() {
  if (!currentUser) return;
  if (currentUser.points < MIN_TO_JOIN) { showNotification('Оноо хүрэлцэхгүй','error'); return; }
  const ni = document.getElementById('room-name-input');
  if (ni) ni.value = currentUser.username+'-ийн ширээ';
  _roomBet=50; _roomMax=6;
  document.querySelectorAll('.bet-opt').forEach((b,i)=>b.classList.toggle('active',i===0));
  document.getElementById('player-count-val').textContent = 6;
  document.getElementById('preview-my-pts').textContent   = (currentUser.points||0).toLocaleString()+' pts';
  document.getElementById('preview-bb').textContent       = (50*2).toLocaleString();
  document.getElementById('preview-maxp').textContent     = 6;
  document.getElementById('create-room-modal').style.display = 'flex';
};
window.closeCreateRoomModal = function() { document.getElementById('create-room-modal').style.display='none'; };
window.changeCount = function(d) {
  _roomMax = Math.min(6, Math.max(2, _roomMax+d));
  document.getElementById('player-count-val').textContent = _roomMax;
  document.getElementById('preview-maxp').textContent     = _roomMax;
};
window.selectBet = function(el, val) {
  document.querySelectorAll('.bet-opt').forEach(b=>b.classList.remove('active'));
  el.classList.add('active');
  _roomBet = val;
  document.getElementById('preview-bb').textContent = (val*2).toLocaleString();
};
window.createRoomFromModal = async function() {
  if (!currentUser) return;
  const name = (document.getElementById('room-name-input')?.value.trim()) || currentUser.username+'-ийн ширээ';
  const roomRef = push(ref(db,'rooms'));
  await set(roomRef, {
    name, status:'waiting', pot:0, minBet:_roomBet, maxPlayers:_roomMax,
    round:0, createdAt:Date.now(), createdBy:currentUser.uid,
    players:{[currentUser.uid]:{uid:currentUser.uid, username:currentUser.username,
      points:currentUser.points, seatIndex:0, status:'waiting',
      bet:0, folded:false, cards:[], allIn:false, joinedMidGame:false}}
  });
  closeCreateRoomModal();
  currentRoomId = roomRef.key;
  enterGame(roomRef.key);
};
window.createRoom = window.openCreateRoomModal;

window.joinRoom = async function(roomId) {
  if (!currentUser) return;
  const snap = await get(ref(db,`rooms/${roomId}`));
  if (!snap.exists()) { showNotification('Ширээ олдсонгүй','error'); return; }
  const room    = snap.val();
  const players = room.players||{};
  // Already in room — just enter
  if (players[currentUser.uid]) { currentRoomId=roomId; enterGame(roomId); return; }
  if (Object.keys(players).length >= (room.maxPlayers||6)) { showNotification('Ширээ дүүрсэн','error'); return; }
  if (currentUser.points < (room.minBet||50)) { showNotification('Оноо хүрэлцэхгүй. Adminаас оноо авна уу.','error'); return; }
  const used = Object.values(players).map(p=>p.seatIndex);
  let seat = 0; while (used.includes(seat)) seat++;
  await update(ref(db,`rooms/${roomId}/players/${currentUser.uid}`), {
    uid:currentUser.uid, username:currentUser.username,
    points:currentUser.points, seatIndex:seat, status:'waiting',
    bet:0, folded:false, cards:[], allIn:false,
    joinedMidGame: room.status==='playing'
  });
  currentRoomId = roomId;
  enterGame(roomId);
};

// ── GAME ──────────────────────────────────────────────
let _startLock = false;

function enterGame(roomId) {
  showScreen('game-screen');
  hideBroke();
  // Detach old listener
  if (roomListener) {
    try { off(ref(db,`rooms/${currentRoomId||roomId}`), roomListener); } catch(e){}
    roomListener = null;
  }
  currentRoomId = roomId;
  _startLock = false;
  let debounce = null;

  roomListener = onValue(ref(db,`rooms/${roomId}`), snap => {
    if (!snap.exists()) { showLobby(); return; }
    currentRoom = snap.val();
    renderGame(currentRoom);

    const pls = Object.values(currentRoom.players||{});
    // Trigger startGame: 2+ players, room waiting, lowest uid triggers (race-safe)
    if (pls.length >= 2 && currentRoom.status==='waiting' && !_startLock) {
      const allUids = pls.map(p=>p.uid).sort();
      if (allUids[0] === currentUser.uid) {
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => {
          if (!_startLock) { _startLock=true; startGame(roomId); }
        }, 1500);
      }
    }
  });
}

function renderGame(room) {
  if (!room) return;
  document.getElementById('game-room-name').textContent = room.name;
  document.getElementById('table-pot').textContent      = fmtPts(room.pot||0);
  document.getElementById('pot-amount').textContent     = fmtPts(room.pot||0);
  document.getElementById('game-status').textContent    = statusText(room);

  // Board cards
  const boardEl = document.getElementById('board-cards');
  boardEl.innerHTML = '';
  const board = Object.values(room.board||{});
  for (const c of board) boardEl.appendChild(renderCard(c));
  for (let i=board.length; i<5; i++) {
    const e = document.createElement('div');
    e.className = 'playing-card back'; e.style.opacity='.2';
    boardEl.appendChild(e);
  }

  // Seats
  const players = room.players||{};
  for (let i=0; i<6; i++) {
    const el = document.getElementById(`seat-${i}`);
    if (!el) continue;
    const p = Object.values(players).find(p=>p.seatIndex===i);
    p ? renderSeat(el,p,room) : (el.innerHTML='<div class="empty-seat">· · ·</div>');
  }

  // My hand highlight
  const me = players[currentUser.uid];
  if (me && me.cards) {
    const myCards = Object.values(me.cards||{});
    const boardArr = Object.values(room.board||{});
    if (myCards.length > 0) {
      highlightHand(evaluateHand([...myCards,...boardArr]).name);
    } else highlightHand(null);
  } else highlightHand(null);

  // Action panel
  const myTurn = room.currentPlayer===currentUser.uid && room.status==='playing';
  const ap = document.getElementById('action-panel');
  if (myTurn && me && !me.folded && !me.allIn) {
    if ((me.points||0) <= 0) { ap.style.display='none'; showBroke(); return; }
    ap.style.display = 'flex';
    const ca = (room.currentBet||0)-(me.bet||0);
    document.getElementById('call-amount').textContent = Math.min(ca, me.points||0);
    document.getElementById('btn-check').style.display = ca===0?'block':'none';
    document.getElementById('btn-call').style.display  = ca>0 ?'block':'none';
    const bai = document.getElementById('btn-allin');
    if (bai) bai.textContent = `All-In (${(me.points||0).toLocaleString()})`;
    document.getElementById('raise-amount').min = (room.currentBet||0)+(room.minBet||50);
    if (!myTurnTimer) startTimer();
  } else {
    ap.style.display = 'none';
    if (!myTurn) clearTimer();
  }

  // Pot breakdown for all-in
  const potBreakEl = document.getElementById('pot-breakdown');
  if (potBreakEl) {
    const allIns = Object.values(players).filter(p=>!p.folded&&p.allIn);
    if (allIns.length > 0 && room.status==='playing') {
      const pots = calcPots(players);
      potBreakEl.innerHTML = pots.map((p,i)=>
        `<span class="${i===0?'main-pot':'side-pot'}">${i===0?'Main':'Side'}: ${p.amount.toLocaleString()}</span>`
      ).join(' ');
      potBreakEl.style.display = 'flex';
    } else {
      potBreakEl.style.display = 'none';
    }
  }
}

function renderSeat(el, player, room) {
  const isMe   = player.uid === currentUser.uid;
  const isTurn = room.currentPlayer===player.uid && room.status==='playing';
  const isD    = room.dealer === player.uid;
  let cards = '';
  const pc = Object.values(player.cards||{});
  if (pc.length > 0) {
    if (room.status==='showdown' || isMe) {
      cards = pc.map(c=>`<div class="seat-card playing-card ${RED.includes(c.suit)?'red':''}" style="width:26px;height:36px;font-size:.55rem"><div>${c.rank}</div><div>${c.suit}</div></div>`).join('');
    } else {
      cards = pc.map(()=>`<div class="seat-card playing-card back" style="width:26px;height:36px;"></div>`).join('');
    }
  }
  el.innerHTML = `
    <div class="seat-inner ${isTurn?'active-turn':''} ${player.folded?'folded':''}" style="position:relative">
      ${isD?'<div class="dealer-btn">D</div>':''}
      ${player.lastAction?`<div class="seat-action-badge badge-${player.lastAction}">${actLabel(player.lastAction)}</div>`:''}
      <div class="seat-avatar" style="${isMe?'border:2px solid var(--gold);':''}">${(player.username||'P')[0].toUpperCase()}</div>
      <div class="seat-name">${player.username}${isMe?' (Та)':''}</div>
      <div class="seat-chips">🪙 ${fmtPts(player.points||0)}</div>
      <div class="seat-cards">${cards}</div>
      ${player.bet>0?`<div class="seat-bet">Bet: ${player.bet}</div>`:''}
      ${player.allIn?'<div class="seat-action-badge badge-allIn">ALL-IN</div>':''}
      ${isTurn?'<div class="timer-bar seat-timer-bar" style="width:100%"></div>':''}
    </div>`;
}

function statusText(r) {
  const m = {preflop:'Pre-Flop',flop:'Flop',turn:'Turn',river:'River',showdown:'Showdown'};
  if (r.status==='waiting') return 'Тоглогчдыг хүлээж байна...';
  if (r.status==='playing') return `Раунд ${r.round} — ${m[r.stage]||r.stage}`;
  return r.status;
}

function actLabel(a) {
  return {fold:'Fold',call:'Call',raise:'Raise',check:'Check',smallBlind:'SB',bigBlind:'BB',allIn:'ALL-IN'}[a]||a;
}

function startTimer() {
  clearTimer();
  const ap = document.getElementById('action-panel');
  const b  = document.createElement('div');
  b.id = 'action-timer-bar'; b.className='timer-bar';
  b.style.cssText = 'width:100%;height:3px;background:var(--gold);border-radius:2px;margin-bottom:8px;transition:width 1s linear;';
  if (ap) ap.insertBefore(b, ap.firstChild);
  let w = 100;
  myTurnTimer = setInterval(()=>{
    w -= 3.33;
    const bar = document.getElementById('action-timer-bar');
    if (bar) bar.style.width = Math.max(0,w)+'%';
    document.querySelectorAll('.seat-timer-bar').forEach(sb=>sb.style.width=Math.max(0,w)+'%');
    if (w <= 0) { clearTimer(); playerAction('fold'); }
  }, 1000);
}

function clearTimer() {
  if (myTurnTimer) { clearInterval(myTurnTimer); myTurnTimer=null; }
  const b = document.getElementById('action-timer-bar');
  if (b) b.remove();
}

// ── GAME START ────────────────────────────────────────
async function startGame(roomId) {
  const snap = await get(ref(db,`rooms/${roomId}`));
  if (!snap.exists()) return;
  const room = snap.val();
  if (room.status !== 'waiting') { _startLock=false; return; }

  // Kick broke players
  const kickUpd = {};
  for (const p of Object.values(room.players||{})) {
    if ((p.points||0) < (room.minBet||50)) kickUpd[`rooms/${roomId}/players/${p.uid}`]=null;
  }
  if (Object.keys(kickUpd).length) await update(ref(db), kickUpd);

  const fSnap = await get(ref(db,`rooms/${roomId}`));
  if (!fSnap.exists()) { _startLock=false; return; }
  const fr   = fSnap.val();
  const pls  = Object.values(fr.players||{});
  if (pls.length < 2) {
    showNotification('Оноо хүрэлцэхгүй тоглогчид байна. Ширээ хаагдлаа.','error');
    await remove(ref(db,`rooms/${roomId}`));
    _startLock=false; return;
  }

  const deck  = createDeck();
  const ids   = pls.map(p=>p.uid);
  const round = (fr.round||0)+1;
  const di    = round % ids.length;
  const si    = (di+1) % ids.length;
  const bi    = (di+2) % ids.length;
  const sb    = fr.minBet||50;
  const bb    = sb*2;

  const u = {}; let idx=0;
  for (const pid of ids) {
    u[`rooms/${roomId}/players/${pid}/cards`]         = [deck[idx++], deck[idx++]];
    u[`rooms/${roomId}/players/${pid}/bet`]           = 0;
    u[`rooms/${roomId}/players/${pid}/folded`]        = false;
    u[`rooms/${roomId}/players/${pid}/lastAction`]    = null;
    u[`rooms/${roomId}/players/${pid}/allIn`]         = false;
  }

  const sbId  = ids[si], bbId = ids[bi];
  const sbPts = (pls.find(p=>p.uid===sbId)?.points||0) - sb;
  const bbPts = (pls.find(p=>p.uid===bbId)?.points||0) - bb;

  u[`rooms/${roomId}/players/${sbId}/bet`]        = sb;
  u[`rooms/${roomId}/players/${sbId}/lastAction`] = 'smallBlind';
  u[`rooms/${roomId}/players/${sbId}/points`]     = sbPts;
  u[`rooms/${roomId}/players/${bbId}/bet`]        = bb;
  u[`rooms/${roomId}/players/${bbId}/lastAction`] = 'bigBlind';
  u[`rooms/${roomId}/players/${bbId}/points`]     = bbPts;
  u[`users/${sbId}/points`]                       = sbPts;
  u[`users/${bbId}/points`]                       = bbPts;

  u[`rooms/${roomId}/status`]           = 'playing';
  u[`rooms/${roomId}/stage`]            = 'preflop';
  u[`rooms/${roomId}/round`]            = round;
  u[`rooms/${roomId}/pot`]              = sb+bb;
  u[`rooms/${roomId}/deck`]             = deck.slice(idx);
  u[`rooms/${roomId}/board`]            = [];
  u[`rooms/${roomId}/dealer`]           = ids[di];
  u[`rooms/${roomId}/currentPlayer`]    = ids[(bi+1)%ids.length];
  u[`rooms/${roomId}/currentBet`]       = bb;
  u[`rooms/${roomId}/lastRaiser`]       = bbId;
  u[`rooms/${roomId}/actionsThisRound`] = 0;

  await update(ref(db), u);
  playSound('card');
  _startLock = false;
}

// ── PLAYER ACTIONS ────────────────────────────────────
window.playerAction = async function(action) {
  if (!currentRoom||!currentRoomId||!currentUser) return;
  if (currentRoom.currentPlayer !== currentUser.uid) return;
  const players = currentRoom.players||{};
  const me      = players[currentUser.uid];
  if (!me) return;
  if ((me.points||0) <= 0 && action!=='fold') { showBroke(); return; }

  const u  = {};
  const cb = currentRoom.currentBet||0;
  const mb = me.bet||0;
  const ca = cb-mb;
  let   pot = currentRoom.pot||0;

  if (action==='fold') {
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/folded`]     = true;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/lastAction`] = 'fold';
  }
  else if (action==='check') {
    if (ca > 0) { showNotification('Check хийх боломжгүй','error'); return; }
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/lastAction`] = 'check';
  }
  else if (action==='call') {
    const pay    = Math.min(ca, me.points||0);
    const newPts = (me.points||0)-pay;
    const isAI   = newPts===0;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/bet`]        = mb+pay;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/points`]     = newPts;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/lastAction`] = isAI?'allIn':'call';
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/allIn`]      = isAI;
    u[`users/${currentUser.uid}/points`]                              = newPts;
    pot += pay;
    u[`rooms/${currentRoomId}/pot`] = pot;
  }
  else if (action==='raise') {
    const raInput = parseInt(document.getElementById('raise-amount').value);
    if (!raInput||raInput<=0) { showNotification('Raise дүн оруулна уу','error'); return; }
    // raInput = total bet level desired. Cap at what player can afford total
    const maxTotal = (me.points||0) + mb; // max total bet = stack + already bet
    const actualRa = Math.min(raInput, maxTotal);
    const minRaise = cb + (currentRoom.minBet||50);
    // Must be at least minRaise OR going all-in
    if (actualRa < minRaise && actualRa < maxTotal) {
      showNotification(`Raise хамгийн багадаа ${minRaise} байх ёстой`,'error'); return;
    }
    const tp      = actualRa - mb;          // additional chips going in from stack
    const newPts2 = (me.points||0) - tp;    // remaining stack
    const isAI2   = newPts2 <= 0;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/bet`]        = actualRa;
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/points`]     = Math.max(0, newPts2);
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/lastAction`] = isAI2?'allIn':'raise';
    u[`rooms/${currentRoomId}/players/${currentUser.uid}/allIn`]      = isAI2;
    u[`rooms/${currentRoomId}/currentBet`]                            = actualRa;
    u[`rooms/${currentRoomId}/lastRaiser`]                            = currentUser.uid;
    u[`users/${currentUser.uid}/points`]                              = Math.max(0, newPts2);
    pot += tp;
    u[`rooms/${currentRoomId}/pot`] = pot;
    playSound('chip');
  }

  // Check if only 1 active player remains (fold scenario)
  const withFold = {...players};
  if (action==='fold') withFold[currentUser.uid] = {...players[currentUser.uid], folded:true};
  const active = Object.values(withFold).filter(p=>!p.folded);
  if (active.length <= 1) {
    await update(ref(db), u);
    const fs = await get(ref(db,`rooms/${currentRoomId}`));
    if (fs.exists()) {
      const fr = fs.val();
      await awardPots(fr.players||{}, fr.pot||pot, Object.values(fr.board||{}));
    }
    return;
  }

  // Next player (skip all-in and folded)
  const allActive = Object.values(players).filter(p=>!p.folded).map(p=>p.uid);
  const ci        = allActive.indexOf(currentUser.uid);
  let nextIdx     = (ci+1) % allActive.length;
  // Use the points we just computed for all-in check
  const myNewPts  = u[`rooms/${currentRoomId}/players/${currentUser.uid}/points`] ?? me.points;
  const myNewAllIn = u[`rooms/${currentRoomId}/players/${currentUser.uid}/allIn`] ?? me.allIn;
  const updSnap   = {...players, [currentUser.uid]: {...me, points:myNewPts, allIn:myNewAllIn}};
  let att = 0;
  while (updSnap[allActive[nextIdx]]?.allIn && att < allActive.length) {
    nextIdx = (nextIdx+1) % allActive.length; att++;
  }

  u[`rooms/${currentRoomId}/currentPlayer`]    = allActive[nextIdx];
  u[`rooms/${currentRoomId}/actionsThisRound`] = (currentRoom.actionsThisRound||0)+1;
  await update(ref(db), u);

  const updated = (await get(ref(db,`rooms/${currentRoomId}`))).val();
  await checkAdvance(updated);
};

window.playerAllIn = function() {
  if (!currentRoom||!currentUser) return;
  const me = currentRoom.players?.[currentUser.uid];
  if (!me) return;
  // All-in = go to total of points+currentBet level
  // We pass the total bet level we want to reach
  const myStack = me.points||0;
  const myBet   = me.bet||0;
  const cb      = currentRoom.currentBet||0;
  if (myStack <= 0) { showBroke(); return; }
  // Set raise-amount to total bet level (myBet + myStack)
  document.getElementById('raise-amount').value = myBet + myStack;
  playerAction('raise');
};

// ── GAME FLOW ─────────────────────────────────────────
async function checkAdvance(room) {
  if (!room||room.status!=='playing') return;
  const players = room.players||{};
  const act     = Object.values(players).filter(p=>!p.folded);
  if (act.length <= 1) {
    const snap = await get(ref(db,`rooms/${currentRoomId}`));
    if (snap.exists()) {
      const fr = snap.val();
      await awardPots(fr.players||{}, fr.pot, Object.values(fr.board||{}));
    }
    return;
  }

  const nonAI  = act.filter(p=>!p.allIn);
  const maxBet = Math.max(...act.map(p=>p.bet||0));

  // Everyone all-in → run out the board
  if (nonAI.length === 0) { await advanceStage(room); return; }

  const betsOk = nonAI.every(p=>(p.bet||0) === maxBet);

  // Preflop: BB gets option — need at least nonAI.length actions (same as postflop)
  // Using act.length was wrong: if 3 players and SB folds preflop, act.length=2 but
  // BB may not have gotten their option yet. nonAI.length is the correct minimum.
  const minActs = nonAI.length;
  const enough  = (room.actionsThisRound||0) >= minActs;

  if (betsOk && enough) await advanceStage(room);
}

async function advanceStage(room) {
  const u     = {};
  const deck  = Object.values(room.deck||{});
  const board  = Object.values(room.board||{});
  let nb      = [...board];

  if (room.stage==='preflop') {
    nb = [...board, deck[0],deck[1],deck[2]];
    u[`rooms/${currentRoomId}/deck`]  = deck.slice(3);
    u[`rooms/${currentRoomId}/stage`] = 'flop';
  } else if (room.stage==='flop') {
    nb = [...board, deck[0]];
    u[`rooms/${currentRoomId}/deck`]  = deck.slice(1);
    u[`rooms/${currentRoomId}/stage`] = 'turn';
  } else if (room.stage==='turn') {
    nb = [...board, deck[0]];
    u[`rooms/${currentRoomId}/deck`]  = deck.slice(1);
    u[`rooms/${currentRoomId}/stage`] = 'river';
  } else if (room.stage==='river') {
    await showdown(room);
    return;
  }

  // Reset bets
  for (const [uid,p] of Object.entries(room.players||{})) {
    if (!p.folded) {
      u[`rooms/${currentRoomId}/players/${uid}/bet`]        = 0;
      u[`rooms/${currentRoomId}/players/${uid}/lastAction`] = null;
    }
  }

  // First non-folded, non-allIn player acts
  const fa = Object.values(room.players||{}).find(p=>!p.folded&&!p.allIn)||null;
  u[`rooms/${currentRoomId}/board`]            = nb;
  u[`rooms/${currentRoomId}/currentBet`]       = 0;
  u[`rooms/${currentRoomId}/actionsThisRound`] = 0;
  u[`rooms/${currentRoomId}/currentPlayer`]    = fa?.uid||null;

  await update(ref(db), u);
  playSound('card');

  // If all remaining are all-in, auto-run remaining streets
  if (!fa) {
    const fs = await get(ref(db,`rooms/${currentRoomId}`));
    if (fs.exists()) await advanceStage(fs.val());
  }
}

async function showdown(room) {
  await update(ref(db,`rooms/${currentRoomId}`), {status:'showdown'});
  await new Promise(r=>setTimeout(r,2000));
  const board = Object.values(room.board||{});
  await awardPots(room.players||{}, room.pot, board);
}

// ── SIDE POT ENGINE ───────────────────────────────────
function calcPots(players) {
  const active = Object.values(players).filter(p=>!p.folded&&(p.bet||0)>0);
  if (!active.length) return [];
  const sorted = [...active].sort((a,b)=>(a.bet||0)-(b.bet||0));
  const pots = []; let prev=0;
  for (const pl of sorted) {
    const level = pl.bet||0;
    if (level<=prev) continue;
    const contribution = level-prev;
    const amount = Object.values(players).reduce((s,p)=>{
      if ((p.bet||0)>prev) return s+Math.min((p.bet||0)-prev, contribution);
      return s;
    }, 0);
    const eligible = active.filter(p=>(p.bet||0)>=level).map(p=>p.uid);
    if (amount>0) pots.push({amount, eligible});
    prev=level;
  }
  return pots;
}

async function awardPots(players, totalPot, board) {
  if (!currentRoomId) return;
  const snap = await get(ref(db,`rooms/${currentRoomId}`));
  if (!snap.exists()) return;
  const room       = snap.val();
  const allPlayers = room.players||{};

  let pots = calcPots(allPlayers);
  if (!pots.length) {
    const last = Object.values(allPlayers).find(p=>!p.folded);
    if (last) pots = [{amount: room.pot||totalPot, eligible:[last.uid]}];
  }

  // Evaluate hands
  const scores={}, names={};
  for (const [uid,p] of Object.entries(allPlayers)) {
    if (!p.folded && p.cards) {
      const pc = Object.values(p.cards||{});
      if (pc.length>0) {
        const r = evaluateHand([...pc,...board]);
        scores[uid]=r.score; names[uid]=r.name;
      }
    }
  }

  // Award each pot
  const winnings={}, results=[];
  for (const pot of pots) {
    if (!pot.amount) continue;
    let best=-1, winner=null, hand='';
    for (const uid of pot.eligible) {
      if ((scores[uid]||0)>best) { best=scores[uid]||0; winner=uid; hand=names[uid]||'Winner'; }
    }
    if (winner) {
      winnings[winner]=(winnings[winner]||0)+pot.amount;
      results.push({winner:allPlayers[winner]?.username, amount:pot.amount, hand, isMain:results.length===0});
    }
  }

  // Build DB update
  const u={};
  u[`rooms/${currentRoomId}/status`]        = 'waiting';
  u[`rooms/${currentRoomId}/pot`]           = 0;
  u[`rooms/${currentRoomId}/board`]         = [];
  u[`rooms/${currentRoomId}/currentPlayer`] = null;
  u[`rooms/${currentRoomId}/stage`]         = null;
  u[`rooms/${currentRoomId}/currentBet`]    = 0;
  const minBet = room.minBet||50;

  for (const [uid,p] of Object.entries(allPlayers)) {
    const won      = winnings[uid]||0;
    const finalPts = (p.points||0)+won;
    u[`rooms/${currentRoomId}/players/${uid}/bet`]        = 0;
    u[`rooms/${currentRoomId}/players/${uid}/folded`]     = false;
    u[`rooms/${currentRoomId}/players/${uid}/cards`]      = [];
    u[`rooms/${currentRoomId}/players/${uid}/lastAction`] = null;
    u[`rooms/${currentRoomId}/players/${uid}/allIn`]      = false;
    const uSnap = await get(ref(db,`users/${uid}`));
    const uData = uSnap.val()||{};
    const updUser = { points:finalPts, gamesPlayed:(uData.gamesPlayed||0)+1 };
    if (won>0) updUser.gamesWon = (uData.gamesWon||0)+1;
    await update(ref(db,`users/${uid}`), updUser);
    if (finalPts < minBet) {
      u[`rooms/${currentRoomId}/players/${uid}`] = null;
      showNotification(`${p.username} оноо дуусан тоглоомоос гарлаа`,'info');
    } else {
      u[`rooms/${currentRoomId}/players/${uid}/points`] = finalPts;
    }
  }
  await update(ref(db), u);

  // Winner display
  const wdName = document.getElementById('winner-name');
  const wdHand = document.getElementById('winner-hand');
  const wdPot  = document.getElementById('winner-pot');
  if (results.length===0) {
    const last = Object.values(allPlayers).find(p=>!p.folded);
    if (last && wdName) {
      wdName.textContent = `🏆 ${last.username} wins!`;
      wdHand.textContent = 'Last player standing';
      wdPot.textContent  = `+${(room.pot||totalPot).toLocaleString()} pts`;
    }
  } else if (results.length===1) {
    if (wdName) {
      wdName.textContent = `🏆 ${results[0].winner} wins!`;
      wdHand.textContent = results[0].hand;
      wdPot.textContent  = `+${results[0].amount.toLocaleString()} pts`;
    }
  } else {
    if (wdName) {
      wdName.textContent = `🏆 ${results.map(r=>r.winner).join(' & ')}`;
      wdHand.textContent = results.map(r=>`${r.isMain?'Main':'Side'}: ${r.winner} (${r.hand})`).join(' · ');
      wdPot.textContent  = results.map(r=>`+${r.amount.toLocaleString()}`).join(' / ')+' pts';
    }
  }
  const wd = document.getElementById('winner-display');
  if (wd) wd.style.display='flex';
  playSound('chip');
}

window.closeWinner = function() {
  document.getElementById('winner-display').style.display='none';
  hideBroke();
};

// ── LEAVE GAME ────────────────────────────────────────
window.leaveGame = async function() {
  clearTimer();
  if (currentRoomId && currentUser) {
    const snap = await get(ref(db,`rooms/${currentRoomId}`));
    if (snap.exists()) {
      const room = snap.val(), pls=room.players||{};
      const myP  = pls[currentUser.uid];
      if (myP && typeof myP.points==='number') {
        await update(ref(db,`users/${currentUser.uid}`), {points:myP.points});
      }
      await remove(ref(db,`rooms/${currentRoomId}/players/${currentUser.uid}`));
      if (Object.keys(pls).filter(k=>k!==currentUser.uid).length===0) {
        await remove(ref(db,`rooms/${currentRoomId}`));
      }
    }
  }
  if (roomListener) {
    try { off(ref(db,`rooms/${currentRoomId}`), roomListener); } catch(e){}
    roomListener = null;
  }
  currentRoomId=null; currentRoom=null;
  hideBroke(); highlightHand(null); showLobby();
};

// ── PANELS ────────────────────────────────────────────
window.showLeaderboard = async function() {
  document.getElementById('leaderboard-panel').classList.add('open');
  const snap = await get(ref(db,'users'));
  if (!snap.exists()) return;
  const users = Object.values(snap.val()).sort((a,b)=>(b.points||0)-(a.points||0)).slice(0,20);
  document.getElementById('leaderboard-list').innerHTML = users.map((u,i)=>`
    <div class="leaderboard-item">
      <div class="rank ${i===0?'gold':i===1?'silver':i===2?'bronze':''}">${i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1}</div>
      <div class="lb-name">${u.username}</div>
      <div class="lb-points">🪙 ${(u.points||0).toLocaleString()}</div>
    </div>`).join('');
};

window.showProfile = function() {
  document.getElementById('profile-panel').classList.add('open');
  document.getElementById('profile-content').innerHTML = `
    <div style="padding:24px">
      <div style="text-align:center;margin-bottom:24px">
        <div style="width:72px;height:72px;background:linear-gradient(135deg,var(--gold),var(--gold-dim));border-radius:50%;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:2rem;font-weight:700;color:#000">${(currentUser?.username||'P')[0].toUpperCase()}</div>
        <div style="font-size:1.1rem;color:var(--white)">${currentUser?.username}</div>
        <div style="font-size:.75rem;color:var(--text-dim);margin-top:4px">${currentUser?.email}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="room-info-item"><div class="room-info-label">Оноо</div><div class="room-info-value">🪙 ${(currentUser?.points||0).toLocaleString()}</div></div>
        <div class="room-info-item"><div class="room-info-label">Тоглосон</div><div class="room-info-value">${currentUser?.gamesPlayed||0}</div></div>
        <div class="room-info-item"><div class="room-info-label">Хожсон</div><div class="room-info-value">${currentUser?.gamesWon||0}</div></div>
        <div class="room-info-item"><div class="room-info-label">Win Rate</div><div class="room-info-value">${currentUser?.gamesPlayed?Math.round((currentUser.gamesWon/currentUser.gamesPlayed)*100):0}%</div></div>
      </div>
    </div>`;
};

window.closePanel = function(id) { document.getElementById(id)?.classList.remove('open'); };

// ── ADMIN ─────────────────────────────────────────────
async function loadAdminData() {
  if (!currentUser?.isAdmin) { showNotification('Зөвшөөрөл байхгүй','error'); showLobby(); return; }
  const [us,rs] = await Promise.all([get(ref(db,'users')), get(ref(db,'rooms'))]);
  const users = us.exists()?us.val():{};
  const rooms = rs.exists()?rs.val():{};
  adminUserCache = users;
  const ul = Object.entries(users);
  const rl = Object.entries(rooms);
  const totalPts = ul.reduce((s,[,u])=>s+(u.points||0),0);

  document.getElementById('admin-stats').innerHTML=`
    <div class="stat-card"><div class="stat-number">${ul.length}</div><div class="stat-label">Нийт хэрэглэгч</div></div>
    <div class="stat-card"><div class="stat-number">${rl.length}</div><div class="stat-label">Нийт ширээ</div></div>
    <div class="stat-card"><div class="stat-number">${rl.filter(([,r])=>r.status==='playing').length}</div><div class="stat-label">Идэвхтэй тоглоом</div></div>
    <div class="stat-card"><div class="stat-number">${Math.round(totalPts/1000)}K</div><div class="stat-label">Нийт оноо</div></div>`;

  const sel = document.getElementById('give-user-select');
  if (sel) sel.innerHTML = '<option value="">— Хэрэглэгч сонгох —</option>'+
    ul.map(([uid,u])=>`<option value="${uid}">${u.username} (🪙${(u.points||0).toLocaleString()})</option>`).join('');

  document.getElementById('admin-users-list').innerHTML = ul.map(([uid,u])=>`
    <div class="admin-user-row">
      <div class="user-avatar" style="width:32px;height:32px;font-size:.8rem">${(u.username||'U')[0].toUpperCase()}</div>
      <div class="admin-user-info">
        <div class="admin-user-name">${u.username} ${u.isAdmin?'⚙️':''} ${u.isBlocked?'🚫':''}</div>
        <div class="admin-user-meta">🪙 ${(u.points||0).toLocaleString()} pts</div>
      </div>
      <div class="admin-user-actions">
        <button class="btn-pts-add" onclick="adminAddPoints('${uid}',1000)">+1K</button>
        <button class="btn-pts-sub" onclick="adminAddPoints('${uid}',-500)">−500</button>
        <button class="btn-block" onclick="adminBlock('${uid}',${!u.isBlocked})">${u.isBlocked?'Нээх':'Block'}</button>
        <button class="btn-delete-user" onclick="adminDelete('${uid}')">🗑</button>
      </div>
    </div>`).join('');

  document.getElementById('admin-rooms-list').innerHTML = rl.length
    ? rl.map(([id,r])=>`
      <div class="admin-room-row">
        <div class="admin-room-name">${r.name}</div>
        <div class="admin-room-meta">👥 ${Object.keys(r.players||{}).length}/${r.maxPlayers||6} • 💰 ${r.pot||0} pts • ${r.status==='playing'?'🟢 Тоглоомд':'🟡 Хүлээж'}</div>
        <button onclick="adminDeleteRoom('${id}')" style="margin-top:8px;background:rgba(192,57,43,.2);border:1px solid rgba(192,57,43,.4);color:var(--red-bright);border-radius:6px;padding:4px 10px;cursor:pointer;font-size:.75rem;font-family:inherit">🗑 Устгах</button>
      </div>`).join('')
    : '<div style="color:var(--text-dim);text-align:center;padding:20px">Ширээ байхгүй</div>';
}

window.quickGive = function(amt) {
  const inp = document.getElementById('give-amount-input');
  if (inp) inp.value = amt;
};

async function syncPointsToRoom(uid, newPts) {
  const roomsSnap = await get(ref(db,'rooms'));
  const upd = {[`users/${uid}/points`]:newPts};
  if (roomsSnap.exists()) {
    for (const [rid,r] of Object.entries(roomsSnap.val())) {
      if (r.players&&r.players[uid]) { upd[`rooms/${rid}/players/${uid}/points`]=newPts; break; }
    }
  }
  await update(ref(db), upd);
}

window.adminGivePoints = async function() {
  const uid = document.getElementById('give-user-select').value;
  const amt = parseInt(document.getElementById('give-amount-input').value);
  if (!uid) { showNotification('Хэрэглэгч сонгоно уу','error'); return; }
  if (!amt||amt<=0) { showNotification('Оноо дүн оруулна уу','error'); return; }
  const s = await get(ref(db,`users/${uid}/points`));
  const newPts = (s.val()||0)+amt;
  await syncPointsToRoom(uid, newPts);
  const gr = document.getElementById('give-result');
  if (gr) { gr.textContent=`✅ ${adminUserCache[uid]?.username||uid} -д +${amt.toLocaleString()} оноо өгсөн`; gr.className='give-result success'; }
  document.getElementById('give-amount-input').value='';
  loadAdminData();
};

window.adminTakePoints = async function() {
  const uid = document.getElementById('give-user-select').value;
  const amt = parseInt(document.getElementById('give-amount-input').value);
  if (!uid) { showNotification('Хэрэглэгч сонгоно уу','error'); return; }
  if (!amt||amt<=0) { showNotification('Оноо дүн оруулна уу','error'); return; }
  const s = await get(ref(db,`users/${uid}/points`));
  const newPts = Math.max(0,(s.val()||0)-amt);
  await syncPointsToRoom(uid, newPts);
  const gr = document.getElementById('give-result');
  if (gr) { gr.textContent=`✅ ${adminUserCache[uid]?.username||uid} -с −${amt.toLocaleString()} оноо авсан`; gr.className='give-result success'; }
  document.getElementById('give-amount-input').value='';
  loadAdminData();
};

window.adminResetPoints = async function() {
  const uid = document.getElementById('give-user-select').value;
  if (!uid) { showNotification('Хэрэглэгч сонгоно уу','error'); return; }
  if (!confirm('Энэ хэрэглэгчийн оноог 5,000 болгох уу?')) return;
  await syncPointsToRoom(uid, 5000);
  const gr = document.getElementById('give-result');
  if (gr) { gr.textContent=`🔄 ${adminUserCache[uid]?.username||uid} оноог 5,000 болгосон`; gr.className='give-result success'; }
  loadAdminData();
};

window.adminAddPoints = async function(uid, amt) {
  const s = await get(ref(db,`users/${uid}/points`));
  await syncPointsToRoom(uid, Math.max(0,(s.val()||0)+amt));
  showNotification(`Оноо ${amt>0?'+':''}${amt} хийлээ`,'success');
  loadAdminData();
};

window.adminBlock = async function(uid, block) {
  await update(ref(db,`users/${uid}`), {isBlocked:block});
  showNotification(block?'Блоклогдлоо':'Блок арилгалаа','info');
  loadAdminData();
};

window.adminDelete = async function(uid) {
  if (!confirm('Хэрэглэгчийг устгах уу?')) return;
  await remove(ref(db,`users/${uid}`));
  showNotification('Устгалаа','success');
  loadAdminData();
};

window.adminDeleteRoom = async function(id) {
  if (!confirm('Ширээг устгах уу?')) return;
  await remove(ref(db,`rooms/${id}`));
  showNotification('Ширээ устгалаа','success');
  loadAdminData();
};

// ── UTILS ─────────────────────────────────────────────
function fmtPts(n) {
  n = Math.round(n||0);
  if (n >= 1e9) return (n/1e9).toFixed(1).replace(/\.0$/,'')+'B';
  if (n >= 1e6) return (n/1e6).toFixed(1).replace(/\.0$/,'')+'M';
  if (n >= 1e3) return (n/1e3).toFixed(1).replace(/\.0$/,'')+'K';
  return n.toLocaleString();
}

function showNotification(msg, type='info') {
  const el = document.getElementById('notification');
  el.textContent=msg; el.className=`notification ${type} show`;
  setTimeout(()=>el.classList.remove('show'), 3500);
}

function playSound(type) {
  try {
    const ctx = new(window.AudioContext||window.webkitAudioContext)();
    const o=ctx.createOscillator(), g=ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    if (type==='card') {
      o.frequency.setValueAtTime(800,ctx.currentTime);
      o.frequency.exponentialRampToValueAtTime(400,ctx.currentTime+.1);
      g.gain.setValueAtTime(.1,ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.15);
      o.start(); o.stop(ctx.currentTime+.15);
    } else if (type==='chip') {
      o.type='square';
      o.frequency.setValueAtTime(600,ctx.currentTime);
      o.frequency.setValueAtTime(900,ctx.currentTime+.05);
      g.gain.setValueAtTime(.08,ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.2);
      o.start(); o.stop(ctx.currentTime+.2);
    }
  } catch(e) {}
}

function initCardRain() {
  const c = document.getElementById('card-rain');
  if (!c) return;
  c.innerHTML='';
  const cards=['♠','♥','♦','♣','A','K','Q','J'];
  for (let i=0; i<20; i++) {
    const el=document.createElement('div');
    el.className='falling-card';
    el.textContent=cards[Math.floor(Math.random()*cards.length)];
    el.style.left=Math.random()*100+'vw';
    el.style.animationDuration=(5+Math.random()*10)+'s';
    el.style.animationDelay=(Math.random()*10)+'s';
    el.style.fontSize=(1+Math.random()*2)+'rem';
    c.appendChild(el);
  }
}

initCardRain();

// Load EmailJS
const ejs=document.createElement('script');
ejs.src='https://cdn.jsdelivr.net/npm/@emailjs/browser@3/dist/email.min.js';
document.head.appendChild(ejs);
