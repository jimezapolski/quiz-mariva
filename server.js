/*
 * Quiz en vivo — Fiesta de Fin de Año Mariva
 * Servidor Express + Socket.IO
 *
 *   /          → jugadores (celular)
 *   /pantalla  → pantalla del juego (proyector, la maneja quien conduce)
 *   /admin     → carga de preguntas
 */
const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { Server } = require('socket.io');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PIN = process.env.ADMIN_PIN || 'mariva2026';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const INTRO_MS = 4000; // tiempo para leer la pregunta antes de que aparezcan las opciones
const LEADERBOARD_SIZE = 8; // 3 de podio + 5 abajo

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const Q_FILE = path.join(DATA_DIR, 'questions.json');
const GAME_FILE = path.join(DATA_DIR, 'partida.json');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* Preguntas                                                           */
/* ------------------------------------------------------------------ */
const SEED = [
  {
    id: 'ejemplo-1', type: 'mc', time: 20, image: null,
    text: '¿En qué lugar es la Fiesta de Fin de Año 2026?',
    options: ['Rüt Haus', 'La oficina', 'Costanera Sur', 'Palermo Soho'], correct: 0,
  },
  {
    id: 'ejemplo-2', type: 'tf', time: 15, image: null,
    text: 'La fiesta empieza a las 20.30 hs.',
    options: ['Verdadero', 'Falso'], correct: 0,
  },
];

function loadQuestions() {
  try { return JSON.parse(fs.readFileSync(Q_FILE, 'utf8')); }
  catch { saveQuestions(SEED); return SEED.slice(); }
}
function saveQuestions(list) {
  fs.writeFileSync(Q_FILE + '.tmp', JSON.stringify(list, null, 2));
  fs.renameSync(Q_FILE + '.tmp', Q_FILE);
}
let questions = loadQuestions();

const IMG_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
function saveImage(dataUrl) {
  const m = /^data:(image\/[a-z]+);base64,(.+)$/s.exec(dataUrl || '');
  if (!m || !IMG_TYPES[m[1]]) throw new Error('Formato de imagen no soportado');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8 * 1024 * 1024) throw new Error('La imagen supera 8 MB');
  const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${IMG_TYPES[m[1]]}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  return `/uploads/${name}`;
}
function deleteImage(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  const stillUsed = questions.some(q => q.image === url) || (game.questions || []).some(q => q.image === url);
  if (stillUsed) return;
  fs.unlink(path.join(UPLOAD_DIR, path.basename(url)), () => {});
}

function cleanQuestion(body, prev = {}) {
  const type = body.type === 'tf' ? 'tf' : 'mc';
  const text = String(body.text || '').trim().slice(0, 240);
  if (!text) throw new Error('La pregunta no puede estar vacía');
  let options;
  if (type === 'tf') options = ['Verdadero', 'Falso'];
  else {
    options = (Array.isArray(body.options) ? body.options : [])
      .map(o => String(o || '').trim().slice(0, 90)).filter(Boolean);
    if (options.length < 2 || options.length > 4) throw new Error('Tiene que haber entre 2 y 4 opciones');
  }
  const correct = Number(body.correct);
  if (!Number.isInteger(correct) || correct < 0 || correct >= options.length) throw new Error('Marcá la respuesta correcta');
  const time = Math.min(120, Math.max(5, Number(body.time) || 20));

  let image = prev.image || null;
  if (body.imageData) image = saveImage(body.imageData);
  else if (body.image === null) image = null;

  return { id: prev.id || crypto.randomUUID(), type, text, options, correct, time, image };
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */
const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '15mb' }));

// Los archivos pueden estar en public/ (estructura normal) o sueltos en la raíz
// (si se subieron a GitHub sin carpetas). Solo se sirven los de esta lista.
const pub = path.join(__dirname, 'public');
const ASSETS = {
  'play.html': 'play.html', 'host.html': 'host.html', 'admin.html': 'admin.html',
  'css/theme.css': 'theme.css', 'js/bg.js': 'bg.js',
  'img/logo-blanco.webp': 'logo-blanco.webp', 'img/logo-azul.webp': 'logo-azul.webp',
};
function assetPath(rel) {
  const inPublic = path.join(pub, rel);
  return fs.existsSync(inPublic) ? inPublic : path.join(__dirname, ASSETS[rel]);
}
const sendAsset = rel => (req, res) => res.sendFile(assetPath(rel));
app.get('/', sendAsset('play.html'));
app.get('/pantalla', sendAsset('host.html'));
app.get('/admin', sendAsset('admin.html'));
for (const rel of Object.keys(ASSETS)) app.get('/' + rel, sendAsset(rel));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1h' }));

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return 'localhost';
}
function joinUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const host = req.get('host') || '';
  if (/^(localhost|127\.|\[::1\])/.test(host)) return `http://${lanAddress()}:${PORT}`;
  return `${req.protocol}://${host}`;
}

const requirePin = (req, res, next) =>
  req.get('x-admin-pin') === ADMIN_PIN ? next() : res.status(401).json({ error: 'PIN incorrecto' });

app.get('/api/info', (req, res) => res.json({ joinUrl: joinUrl(req) }));
app.get('/api/qr.svg', async (req, res) => {
  const svg = await QRCode.toString(joinUrl(req), {
    type: 'svg', margin: 1, errorCorrectionLevel: 'M',
    color: { dark: '#1a0f08', light: '#f6ede1' },
  });
  res.type('image/svg+xml').send(svg);
});
app.post('/api/auth', (req, res) =>
  req.body && req.body.pin === ADMIN_PIN ? res.json({ ok: true }) : res.status(401).json({ error: 'PIN incorrecto' }));

app.get('/api/questions', requirePin, (req, res) => res.json(questions));
app.post('/api/questions', requirePin, (req, res) => {
  try {
    const q = cleanQuestion(req.body);
    questions.push(q); saveQuestions(questions); res.json(q);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.put('/api/questions/:id', requirePin, (req, res) => {
  const i = questions.findIndex(q => q.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'No existe' });
  try {
    const old = questions[i];
    const q = cleanQuestion(req.body, old);
    questions[i] = q; saveQuestions(questions);
    if (old.image && old.image !== q.image) deleteImage(old.image);
    res.json(q);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.post('/api/questions/:id/duplicate', requirePin, (req, res) => {
  const i = questions.findIndex(q => q.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'No existe' });
  const copy = { ...questions[i], id: crypto.randomUUID() };
  questions.splice(i + 1, 0, copy); saveQuestions(questions); res.json(copy);
});
app.delete('/api/questions/:id', requirePin, (req, res) => {
  const q = questions.find(x => x.id === req.params.id);
  questions = questions.filter(x => x.id !== req.params.id);
  saveQuestions(questions);
  if (q) deleteImage(q.image);
  res.json({ ok: true });
});
app.post('/api/questions/reorder', requirePin, (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids : [];
  const byId = new Map(questions.map(q => [q.id, q]));
  const next = ids.map(id => byId.get(id)).filter(Boolean);
  for (const q of questions) if (!next.includes(q)) next.push(q);
  questions = next; saveQuestions(questions); res.json(questions);
});

/* ------------------------------------------------------------------ */
/* Juego                                                               */
/* ------------------------------------------------------------------ */
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });

const game = {
  phase: 'lobby', // lobby | intro | question | reveal | leaderboard | final
  qIndex: -1,
  questions: [],
  startedAt: 0,
  phaseEndsAt: 0,
  answers: new Map(), // playerId -> { choice, ms, correct, points }
  players: new Map(), // playerId -> player
  ranking: [], // player ids ordenados
  timer: null,
};

function currentQ() { return game.questions[game.qIndex]; }
function connectedPlayers() { return [...game.players.values()].filter(p => p.connected); }

function computeRanking() {
  const list = [...game.players.values()];
  list.sort((a, b) => b.score - a.score || b.correctCount - a.correctCount || a.totalMs - b.totalMs || a.joinedAt - b.joinedAt);
  list.forEach((p, i) => { p.prevRank = p.rank || null; p.rank = i + 1; });
  game.ranking = list.map(p => p.id);
}
function topList() {
  return game.ranking.slice(0, LEADERBOARD_SIZE).map(id => {
    const p = game.players.get(id);
    return { id: p.id, name: p.name, score: p.score, rank: p.rank, prevRank: p.prevRank, lastPoints: p.lastPoints, streak: p.streak };
  });
}
function publicQuestion(q, withAnswer) {
  if (!q) return null;
  const o = { type: q.type, text: q.text, options: q.options, image: q.image, time: q.time };
  if (withAnswer) o.correct = q.correct;
  return o;
}
function distribution() {
  const q = currentQ(); if (!q) return [];
  const d = q.options.map(() => 0);
  for (const a of game.answers.values()) d[a.choice]++;
  return d;
}

function playerState(p) {
  const s = {
    phase: game.phase, qIndex: game.qIndex, total: game.questions.length,
    me: { id: p.id, name: p.name, score: p.score, rank: p.rank, streak: p.streak, players: game.players.size },
    remaining: Math.max(0, game.phaseEndsAt - Date.now()),
  };
  const q = currentQ();
  if (game.phase === 'intro') s.question = { text: q.text, image: q.image, type: q.type };
  if (game.phase === 'question') {
    s.question = publicQuestion(q, false);
    const a = game.answers.get(p.id);
    s.answered = a ? a.choice : null;
  }
  if (game.phase === 'reveal') {
    s.question = publicQuestion(q, true);
    s.result = { choice: p.lastChoice, correct: p.lastCorrect, points: p.lastPoints };
  }
  if (game.phase === 'leaderboard' || game.phase === 'final') s.top = topList();
  return s;
}
function hostState() {
  const s = {
    phase: game.phase, qIndex: game.qIndex, total: game.questions.length,
    totalQuestionsAvailable: questions.length,
    playerCount: connectedPlayers().length,
    remaining: Math.max(0, game.phaseEndsAt - Date.now()),
  };
  if (game.phase === 'lobby') s.names = connectedPlayers().map(p => ({ id: p.id, name: p.name })).slice(-400);
  if (['intro', 'question', 'reveal'].includes(game.phase)) {
    s.question = publicQuestion(currentQ(), game.phase === 'reveal');
    s.answeredCount = game.answers.size;
  }
  if (game.phase === 'reveal') {
    s.distribution = distribution();
    s.correctCount = [...game.answers.values()].filter(a => a.correct).length;
  }
  if (game.phase === 'leaderboard' || game.phase === 'final') s.top = topList();
  return s;
}

function emitHost() { io.to('host').emit('state', hostState()); }
function emitPlayer(p) { if (p.socketId) io.to(p.socketId).emit('state', playerState(p)); }
function broadcast() {
  emitHost();
  for (const p of game.players.values()) if (p.connected) emitPlayer(p);
}
let hostPending = null;
function emitHostSoon() {
  if (hostPending) return;
  hostPending = setTimeout(() => { hostPending = null; emitHost(); }, 250);
}

function clearTimer() { if (game.timer) clearTimeout(game.timer); game.timer = null; }

function startQuestion(index) {
  clearTimer();
  game.qIndex = index;
  game.answers = new Map();
  game.phase = 'intro';
  game.phaseEndsAt = Date.now() + INTRO_MS;
  broadcast();
  game.timer = setTimeout(openAnswers, INTRO_MS);
}
function openAnswers() {
  clearTimer();
  const q = currentQ();
  game.phase = 'question';
  game.startedAt = Date.now();
  game.phaseEndsAt = game.startedAt + q.time * 1000;
  broadcast();
  game.timer = setTimeout(endQuestion, q.time * 1000 + 400);
}
function endQuestion() {
  clearTimer();
  if (game.phase !== 'question') return;
  for (const p of game.players.values()) {
    const a = game.answers.get(p.id);
    p.lastChoice = a ? a.choice : null;
    p.lastCorrect = !!(a && a.correct);
    p.lastPoints = a && a.correct ? a.points : 0;
    if (p.lastCorrect) {
      p.score += p.lastPoints; p.correctCount++; p.totalMs += a.ms; p.streak++;
    } else p.streak = 0;
  }
  computeRanking();
  if (game.qIndex === 0) for (const p of game.players.values()) p.prevRank = null; // sin flechas de movimiento en la 1ª
  game.phase = 'reveal';
  game.phaseEndsAt = 0;
  broadcast();
  persist();
}
function next() {
  switch (game.phase) {
    case 'lobby':
      game.questions = JSON.parse(JSON.stringify(questions));
      if (!game.questions.length) return;
      for (const p of game.players.values()) Object.assign(p, freshScore());
      computeRanking();
      startQuestion(0); break;
    case 'intro': openAnswers(); break;
    case 'question': endQuestion(); break;
    case 'reveal':
      game.phase = game.qIndex >= game.questions.length - 1 ? 'final' : 'leaderboard';
      broadcast(); persist(); break;
    case 'leaderboard': startQuestion(game.qIndex + 1); break;
    default: break;
  }
}
function freshScore() {
  return { score: 0, correctCount: 0, totalMs: 0, streak: 0, rank: null, prevRank: null, lastPoints: 0, lastCorrect: false, lastChoice: null };
}
function reset(keepPlayers) {
  clearTimer();
  game.phase = 'lobby'; game.qIndex = -1; game.questions = []; game.answers = new Map(); game.phaseEndsAt = 0;
  if (!keepPlayers) {
    io.to('players').emit('kicked', { reason: 'reset' });
    game.players.clear();
  } else for (const p of game.players.values()) Object.assign(p, freshScore());
  computeRanking();
  try { fs.unlinkSync(GAME_FILE); } catch {}
  broadcast();
}

/* Guardado de la partida para sobrevivir a un reinicio del servidor */
function persist() {
  const data = {
    phase: game.phase === 'final' ? 'final' : 'leaderboard',
    qIndex: game.qIndex, questions: game.questions,
    players: [...game.players.values()].map(({ socketId, connected, ...rest }) => rest),
  };
  fs.writeFile(GAME_FILE, JSON.stringify(data), () => {});
}
(function restore() {
  try {
    const d = JSON.parse(fs.readFileSync(GAME_FILE, 'utf8'));
    game.phase = d.phase; game.qIndex = d.qIndex; game.questions = d.questions;
    for (const p of d.players) game.players.set(p.id, { ...p, socketId: null, connected: false });
    computeRanking();
    console.log(`↺ Partida restaurada: pregunta ${d.qIndex + 1}/${d.questions.length}, ${d.players.length} jugadores`);
  } catch {}
})();

function uniqueName(raw) {
  let base = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 20);
  if (!base) return null;
  const taken = new Set([...game.players.values()].map(p => p.name.toLowerCase()));
  let name = base, n = 2;
  while (taken.has(name.toLowerCase())) name = `${base.slice(0, 17)} ${n++}`;
  return name;
}

io.on('connection', socket => {
  /* --- Pantalla / conductor --- */
  socket.on('host:auth', (pin, cb) => {
    if (pin !== ADMIN_PIN) return cb && cb({ ok: false });
    socket.data.host = true;
    socket.join('host');
    cb && cb({ ok: true });
    socket.emit('state', hostState());
  });
  const hostOnly = fn => (...args) => { if (socket.data.host) fn(...args); };
  socket.on('host:next', hostOnly(() => next()));
  socket.on('host:reset', hostOnly(opts => reset(!!(opts && opts.keepPlayers))));
  socket.on('host:kick', hostOnly(id => {
    const p = game.players.get(id); if (!p) return;
    if (p.socketId) io.to(p.socketId).emit('kicked', { reason: 'kick' });
    game.players.delete(id); computeRanking(); emitHost();
  }));

  /* --- Jugadores --- */
  socket.on('player:join', (data, cb) => {
    data = data || {};
    let p = data.playerId && game.players.get(data.playerId);
    if (!p) {
      if (game.phase === 'final') return cb && cb({ ok: false, error: 'El juego ya terminó' });
      const name = uniqueName(data.name);
      if (!name) return cb && cb({ ok: false, error: 'Escribí tu nombre' });
      p = { id: crypto.randomUUID(), name, joinedAt: Date.now(), ...freshScore() };
      game.players.set(p.id, p);
      computeRanking();
    }
    if (p.socketId && p.socketId !== socket.id) {
      const old = io.sockets.sockets.get(p.socketId);
      if (old) { old.data.playerId = null; old.emit('kicked', { reason: 'other-device' }); }
    }
    p.socketId = socket.id; p.connected = true;
    socket.data.playerId = p.id;
    socket.join('players');
    cb && cb({ ok: true, playerId: p.id, name: p.name });
    emitPlayer(p);
    emitHostSoon();
  });

  socket.on('player:answer', (data, cb) => {
    const p = game.players.get(socket.data.playerId);
    const q = currentQ();
    if (!p || !q || game.phase !== 'question' || !data || data.qIndex !== game.qIndex) return cb && cb({ ok: false });
    if (game.answers.has(p.id)) return cb && cb({ ok: false, error: 'Ya respondiste' });
    const choice = Number(data.choice);
    if (!Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return cb && cb({ ok: false });
    const limit = q.time * 1000;
    const ms = Date.now() - game.startedAt;
    if (ms > limit + 500) return cb && cb({ ok: false, error: 'Se terminó el tiempo' });
    const correct = choice === q.correct;
    // Puntaje tipo Kahoot: 1000 si respondés al instante, baja a 500 al final del tiempo.
    const points = correct ? Math.round(1000 * (1 - Math.min(1, ms / limit) / 2)) : 0;
    game.answers.set(p.id, { choice, ms, correct, points });
    cb && cb({ ok: true, choice });
    emitHostSoon();
    const pending = connectedPlayers().filter(x => !game.answers.has(x.id)).length;
    if (pending === 0) setTimeout(endQuestion, 600);
  });

  socket.on('disconnect', () => {
    const p = game.players.get(socket.data.playerId);
    if (p && p.socketId === socket.id) { p.connected = false; emitHostSoon(); }
  });
});

server.listen(PORT, () => {
  const lan = `http://${lanAddress()}:${PORT}`;
  console.log('\n  Quiz Mariva — Fiesta de Fin de Año');
  console.log('  ───────────────────────────────────');
  console.log(`  Jugadores:  ${PUBLIC_URL || lan}`);
  console.log(`  Pantalla:   http://localhost:${PORT}/pantalla`);
  console.log(`  Admin:      http://localhost:${PORT}/admin`);
  console.log(`  PIN admin:  ${ADMIN_PIN === 'mariva2026' ? 'mariva2026 (cambialo con ADMIN_PIN)' : '(definido por ADMIN_PIN)'}\n`);
});
