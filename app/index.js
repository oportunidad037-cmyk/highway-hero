// ============================================================
// HIGHWAY HERO - Servidor principal
// Version 2.1 - Como la 2.0, mas: el motor del juego vive en public/game-engine.js (compartido con la pantalla),
//               y el servidor hace de senalizacion WebRTC para el modo local (la pantalla simula y el telefono
//               le habla directo). El modo relevo (todo por el servidor, como antes) sigue siendo el plan B.
// ============================================================
//
// Variables de entorno (todas opcionales):
//   PORT              puerto (los servicios de alojamiento lo ponen solos). Por defecto 3000
//   PUBLIC_URL        direccion publica, p. ej. https://highway-hero.onrender.com (si no, se deduce de la peticion)
//   MAX_ROOMS         partidas simultaneas maximas en este servidor (por defecto 150)
//   MAX_ROOMS_PER_IP  partidas simultaneas por direccion IP (por defecto 15)
//   STATS_KEY         clave para ver /stats?key=...  (si no se define, /stats esta desactivado)
//   FORCE_HTTP=1      no usar los certificados locales aunque existan
//   HH_START_HEAT     solo pruebas: empieza con ese nivel de calor (0..100)
//
// En local, si existe ../certs/key.pem y ../certs/cert.pem se usa HTTPS como siempre (el giroscopio del telefono lo
// exige). En un servicio de alojamiento no hay certificados: el servicio pone el HTTPS y aqui se sirve HTTP.

const express = require('express');
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const compression = require('compression');
const { Server } = require('socket.io');
const HHGame = require('../public/game-engine.js');   // motor del juego (el mismo que corre en la pantalla en modo local)
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 150;
const MAX_ROOMS_PER_IP = Number(process.env.MAX_ROOMS_PER_IP) || 15;
const STATS_KEY = process.env.STATS_KEY || '';
const ROOM_IDLE_MS = 10 * 60 * 1000;     // una sala sin actividad durante 10 min se cierra
const SCREEN_GRACE_MS = 30 * 1000;       // si la pantalla se cae, la partida espera 30 s a que vuelva
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(compression());
app.get('/healthz', (req, res) => res.type('text').send('ok'));      // comprobacion de salud para el servicio de alojamiento
app.use(express.static(PUBLIC_DIR, {
  setHeaders: (res, file) => {
    // html y js se revalidan siempre (ETag): una version nueva llega al instante y, si no cambio, no se vuelve a descargar
    if (/\.(html|js)$/.test(file)) res.setHeader('Cache-Control', 'no-cache');
  }
}));

let server;
let usingHttps = false;
const keyPath = path.join(__dirname, '..', 'certs', 'key.pem');
const certPath = path.join(__dirname, '..', 'certs', 'cert.pem');
if (!process.env.FORCE_HTTP && fs.existsSync(keyPath) && fs.existsSync(certPath)) {
  server = https.createServer({ key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) }, app);
  usingHttps = true;
  console.log('HTTPS local configurado (certificados en /certs)');
} else {
  server = http.createServer(app);
  console.log('Sirviendo HTTP (en un servicio de alojamiento el HTTPS lo pone el servicio)');
}

const io = new Server(server, {
  cors: { origin: '*' },
  perMessageDeflate: false,          // menos CPU por mensaje (se envian 60 por segundo)
  maxHttpBufferSize: 1e4             // lo que envian los clientes es diminuto: se rechaza lo grande
});

// ============================================================
// SALAS Y ESTADISTICAS
// ============================================================
const rooms = new Map();             // codigo de sala -> estado de la partida
const stats = { startedAt: Date.now(), connections: 0, roomsCreated: 0, gamesStarted: 0, continues: 0, peakRooms: 0 };
const clients = new Map();           // identificador anonimo del navegador -> { first, games, days:Set }

function dayKey() { return new Date().toISOString().slice(0, 10); }

function recordPlay(cid) {
  if (!cid) return;
  let c = clients.get(cid);
  if (!c) {
    if (clients.size >= 100000) return;          // tope de memoria
    c = { first: dayKey(), games: 0, days: new Set() };
    clients.set(cid, c);
  }
  c.games++;
  c.days.add(dayKey());
  if (c.days.size > 400) c.days.clear();
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newRoomCode() {
  for (let tries = 0; tries < 20; tries++) {
    const b = crypto.randomBytes(6);
    let code = '';
    for (let i = 0; i < 6; i++) code += ROOM_ALPHABET[b[i] % ROOM_ALPHABET.length];
    if (!rooms.has(code)) return code;
  }
  return null;
}

function roomsFromIp(ip) {
  let n = 0;
  rooms.forEach(r => { if (r.ip === ip) n++; });
  return n;
}

function destroyRoom(gs) {
  if (!gs) return;
  gs.running = false;
  gs.gameOver = true;
  rooms.delete(gs.roomId);
}

// Estado de UNA sala (una partida). Cada pestana de pantalla tiene la suya: varias personas pueden jugar a la vez.
function newRoomState(roomId, ip) {
  const gs = HHGame.createGameState();   // campos del juego (jugador, trafico, policia, calor...)
  gs.screenSocketId = null;
  gs.phoneSocketId = null;
  gs.roomId = roomId;
  gs.ip = ip;
  gs.createdAt = Date.now();
  gs.lastActivity = Date.now();
  gs.graceUntil = 0;
  gs.cid = null;
  gs.keyboardPlaying = false;
  gs.localMode = false;   // true cuando la pantalla simula en local (WebRTC directo)
  return gs;
}

// ============================================================
// CONSTANTES
// ============================================================
// BUCLE DEL JUEGO (60 FPS)
// ============================================================
// Planificador de paso fijo: el juego avanza EXACTAMENTE 60 pasos por segundo de media, aunque el temporizador del
// sistema sea impreciso. Si un aviso llega tarde se recuperan los pasos perdidos (maximo 8 de golpe). Cada paso
// actualiza TODAS las salas en curso.
const TICK_MS = 1000 / 60;
let tickLast = process.hrtime.bigint();
let tickAcc = 0;
let tickCount = 0;
let tickGapMax = 0;
setInterval(() => {
  const now = process.hrtime.bigint();
  tickAcc += Number(now - tickLast) / 1e6;
  tickLast = now;
  if (tickGapMax < tickAcc) tickGapMax = tickAcc;
  if (tickAcc > TICK_MS * 8) tickAcc = TICK_MS * 8;     // hasta ~130 ms de retraso se recuperan; mas se descarta
  while (tickAcc >= TICK_MS) {
    tickAcc -= TICK_MS;
    rooms.forEach(gs => {
      try {
        HHGame.gameTick(gs, {
          state: (snap) => { if (gs.screenSocketId) io.to(gs.screenSocketId).emit('game:state', snap); },
          over: (over) => {
            if (gs.screenSocketId) io.to(gs.screenSocketId).emit('game:over', over);
            if (gs.phoneSocketId) io.to(gs.phoneSocketId).emit('game:over', over);
          }
        });
      }
      catch (err) { console.error('Error en la sala ' + gs.roomId + ':', err); destroyRoom(gs); }   // una sala rota no tumba al resto
    });
    tickCount++;
  }
}, 4);

function runningRooms() {
  let n = 0;
  rooms.forEach(r => { if (r.running && !r.paused && !r.gameOver) n++; });
  return n;
}

// Aviso si el servidor no consigue dar 60 pasos/s mientras hay partidas (CPU saturada: demasiadas salas para este plan)
setInterval(() => {
  const active = runningRooms();
  if (active > 0) {
    const perSec = tickCount / 5;
    if (perSec < 55 || tickGapMax > 60) {
      console.log('[AVISO] ' + perSec.toFixed(0) + ' pasos/s con ' + active + ' partidas en curso (deberian ser 60); mayor retraso: ' +
        tickGapMax.toFixed(0) + ' ms. El servidor va justo de CPU: reduce MAX_ROOMS o usa un plan con mas CPU.');
    }
  }
  tickCount = 0;
  tickGapMax = 0;
}, 5000);

// Limpieza: salas abandonadas, o cuya pantalla no volvio a tiempo
setInterval(() => {
  const now = Date.now();
  rooms.forEach(gs => {
    if (!gs.screenSocketId && gs.graceUntil && now > gs.graceUntil) { destroyRoom(gs); return; }
    if (now - gs.lastActivity > ROOM_IDLE_MS) {
      if (gs.screenSocketId) io.to(gs.screenSocketId).emit('screen:expired');   // la pantalla se recarga sola
      destroyRoom(gs);
    }
  });
}, 15000);

// ============================================================
// ESTADISTICAS (solo si defines STATS_KEY):  /stats?key=TU_CLAVE
// ============================================================
app.get('/stats', (req, res) => {
  if (!STATS_KEY || req.query.key !== STATS_KEY) return res.status(404).type('text').send('Not found');
  let returning = 0, today = 0, games = 0;
  const d = dayKey();
  clients.forEach(c => { if (c.days.size >= 2) returning++; if (c.days.has(d)) today++; games += c.games; });
  res.json({
    uptimeMin: Math.round((Date.now() - stats.startedAt) / 60000),
    roomsNow: rooms.size,
    playingNow: runningRooms(),
    peakRooms: stats.peakRooms,
    connections: stats.connections,
    roomsCreated: stats.roomsCreated,
    gamesStarted: stats.gamesStarted,
    continuesWithAd: stats.continues,
    uniquePlayers: clients.size,
    playersToday: today,
    returningPlayers: returning,          // jugaron en 2 o mas dias distintos (se reinicia al reiniciar el servidor)
    gamesPerPlayer: clients.size ? Math.round(10 * games / clients.size) / 10 : 0
  });
});

// ============================================================
// SOCKET.IO
// ============================================================
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return 'localhost';
}

// Direccion base que se codifica en el QR para el telefono: la publica si existe; en local, la IP de la red
function publicBase(socket) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const h = socket.handshake.headers;
  const host = String(h['x-forwarded-host'] || h.host || '').split(',')[0].trim();
  const hostname = host.split(':')[0];
  const proto = String(h['x-forwarded-proto'] || (usingHttps ? 'https' : 'http')).split(',')[0].trim();
  if (!host || hostname === 'localhost' || hostname === '127.0.0.1') {
    return (usingHttps ? 'https' : 'http') + '://' + getLocalIP() + ':' + PORT;
  }
  return proto + '://' + host;
}

io.on('connection', (socket) => {
  socket.on('hh:ping', (cb) => { if (typeof cb === 'function') cb(); });   // medir latencia desde ?diag=1
  const ip = String(socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim();
  let gameState = null;              // la sala de ESTA conexion (la pantalla la crea; el telefono se une con el codigo)
  stats.connections++;

  const touch = () => { if (gameState) gameState.lastActivity = Date.now(); };
  const isScreen = () => !!gameState && socket.id === gameState.screenSocketId;

  // La pantalla se registra: se crea su sala y se genera el QR. Si la pantalla se cayo un momento y vuelve
  // (resume = codigo de su sala), recupera su partida en pausa.
  socket.on('screen:register', async (data) => {
    data = data && typeof data === 'object' ? data : {};
    const cid = typeof data.cid === 'string' && /^[\w-]{6,40}$/.test(data.cid) ? data.cid : null;

    if (typeof data.resume === 'string') {
      const old = rooms.get(data.resume);
      if (old && !old.screenSocketId && old.cid === cid) {
        gameState = old;
        old.screenSocketId = socket.id;
        old.graceUntil = 0;
        touch();
        socket.emit('screen:resumed', { room: old.roomId });
        return;
      }
    }

    if (gameState) destroyRoom(gameState);                         // si ya tenia una sala, se cierra
    if (rooms.size >= MAX_ROOMS) {
      socket.emit('screen:error', { message: 'El servidor esta lleno en este momento. Vuelve a intentarlo en unos minutos.' });
      return;
    }
    if (roomsFromIp(ip) >= MAX_ROOMS_PER_IP) {
      socket.emit('screen:error', { message: 'Demasiadas partidas abiertas desde tu conexion. Cierra otras pestanas del juego y recarga.' });
      return;
    }
    const id = newRoomCode();
    if (!id) { socket.emit('screen:error', { message: 'No se pudo crear la sala. Recarga la pagina.' }); return; }

    gameState = newRoomState(id, ip);
    gameState.cid = cid;
    gameState.screenSocketId = socket.id;
    rooms.set(id, gameState);
    stats.roomsCreated++;
    if (rooms.size > stats.peakRooms) stats.peakRooms = rooms.size;

    const phoneUrl = publicBase(socket) + '/phone.html?room=' + id;
    try {
      const qrDataUrl = await QRCode.toDataURL(phoneUrl);
      socket.emit('screen:qr', { qr: qrDataUrl, room: id, url: phoneUrl });
    } catch (err) {
      console.error('Error generando QR:', err);
    }
  });

  socket.on('phone:join', (data) => {
    const code = data && typeof data.room === 'string' ? data.room.trim().toUpperCase().slice(0, 12) : '';
    const gs = rooms.get(code);
    if (!gs || !gs.screenSocketId) {
      socket.emit('phone:error', { message: 'Sala no valida' });
      return;
    }
    gameState = gs;
    gs.phoneSocketId = socket.id;
    touch();
    socket.emit('phone:joined', { message: 'Conectado a la pantalla' });
    io.to(gs.screenSocketId).emit('phone:connected');
  });

  socket.on('phone:orientation', (data) => {
    if (!gameState || !gameState.running || gameState.gameOver) return;
    if (!data || typeof data.x !== 'number' || !isFinite(data.x)) return;
    gameState.player.targetX = HHGame.clamp(data.x, -1.2, 1.2);
    touch();
  });

  socket.on('phone:nitro', (data) => {
    if (!gameState || !gameState.running || gameState.gameOver) return;
    const active = !!(data && data.active);
    gameState.player.nitroActive = active && gameState.player.nitro > 0;
    touch();
  });

  socket.on('phone:pause', () => {
    if (!gameState || !gameState.running || gameState.gameOver) return;
    gameState.paused = true;
    touch();
  });

  socket.on('phone:resume', () => {
    if (!gameState || !gameState.running || gameState.gameOver) return;
    gameState.paused = false;
    gameState.lastUpdate = Date.now();
    touch();
  });

  // ---- Senalizacion WebRTC (modo local): el servidor SOLO pasa los mensajes entre la pantalla y el telefono.
  // La partida en si ya no pasa por aqui: la pantalla simula y el telefono le habla directo por el canal de datos.
  socket.on('rtc:offer', (data) => {
    if (!isScreen() || !gameState.phoneSocketId || !data || typeof data.sdp !== 'string') return;
    io.to(gameState.phoneSocketId).emit('rtc:offer', { sdp: data.sdp });
    touch();
  });

  socket.on('rtc:answer', (data) => {
    if (!gameState || socket.id !== gameState.phoneSocketId || !gameState.screenSocketId || !data || typeof data.sdp !== 'string') return;
    io.to(gameState.screenSocketId).emit('rtc:answer', { sdp: data.sdp });
    touch();
  });

  socket.on('rtc:ice', (data) => {
    if (!gameState || !data || !data.candidate) return;
    const other = socket.id === gameState.screenSocketId ? gameState.phoneSocketId
      : socket.id === gameState.phoneSocketId ? gameState.screenSocketId : null;
    if (other) io.to(other).emit('rtc:ice', { candidate: data.candidate });
    touch();
  });

  // La pantalla avisa de que el canal directo esta abierto: a partir de ahi ella simula la partida.
  socket.on('rtc:ready', () => {
    if (!isScreen()) return;
    gameState.localMode = true;
    touch();
  });

  // El canal directo se cerro: la proxima partida puede renegociar o seguir por el servidor.
  socket.on('rtc:closed', () => {
    if (!isScreen()) return;
    gameState.localMode = false;
    touch();
  });

  // Latido de la pantalla en modo local (la partida no genera trafico Socket.IO y la sala no debe caducar).
  socket.on('hh:keepalive', () => { touch(); });

  // La pantalla avisa cuando el jugador choca con un autobus estacionado en una parada (solo existe en la pantalla)
  socket.on('screen:obstacle-hit', (data) => {
    if (!isScreen()) return;
    if (!gameState.running || gameState.gameOver || gameState.paused) return;
    if (!data || data.type !== 'parked-bus') return;
    if (gameState.player.isJumping) return;
    gameState.pendingDamage += HHGame.CONSTANTS.OBSTACLE_DAMAGE;
    touch();
  });

  // Reinicia todo y arranca la partida (lo usan el telefono y el teclado / botones de la pantalla)
  function startGame() {
    HHGame.resetGame(gameState, { startHeat: Number(process.env.HH_START_HEAT) || 0 });
    stats.gamesStarted++;
    recordPlay(gameState.cid);
    touch();
    if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:start');
    if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:started');
  }

  // ---- Continuar viendo un anuncio -------------------------------------------------------------
  function canContinueNow() {
    return !!gameState && gameState.gameOver && !gameState.adPending && gameState.continuesUsed < HHGame.CONSTANTS.MAX_CONTINUES;
  }

  // El telefono pide continuar: la pantalla es la que muestra el anuncio
  socket.on('phone:continue-request', () => {
    if (!gameState || socket.id !== gameState.phoneSocketId || !canContinueNow()) return;
    gameState.adPending = true;
    touch();
    if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:ad-request');
    socket.emit('game:ad-started');
  });

  // La pantalla pide continuar (boton / tecla C)
  socket.on('screen:continue-request', () => {
    if (!isScreen() || !canContinueNow()) return;
    gameState.adPending = true;
    touch();
    socket.emit('game:ad-request');
    if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:ad-started');
  });

  // La pantalla informa del resultado del anuncio (ok = se vio completo)
  socket.on('screen:ad-result', (data) => {
    if (!isScreen() || !gameState.adPending) return;
    const ok = !!(data && data.ok);
    gameState.adPending = false;
    if (!ok || !gameState.gameOver || gameState.continuesUsed >= HHGame.CONSTANTS.MAX_CONTINUES) {
      io.to(gameState.screenSocketId).emit('game:ad-failed');
      if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:ad-failed');
      return;
    }
    const res = HHGame.applyContinue(gameState);
    stats.continues++;
    touch();
    io.to(gameState.screenSocketId).emit('game:continue', { health: res.health, invuln: res.invuln });
    if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:continued');
  });

  socket.on('phone:start', () => {
    if (!gameState || socket.id !== gameState.phoneSocketId) return;
    gameState.keyboardPlaying = false;
    startGame();
  });

  // Jugar desde la propia pantalla (teclado o botones tactiles): la pantalla inicia la partida sin necesitar telefono.
  // Despues reutiliza phone:orientation / phone:nitro / phone:pause / phone:resume.
  socket.on('screen:keyboard-start', () => {
    if (!isScreen()) return;
    gameState.keyboardPlaying = true;
    startGame();
  });

  socket.on('disconnect', () => {
    if (!gameState) return;
    if (socket.id === gameState.screenSocketId) {
      // La pantalla se cayo: la partida queda en pausa SCREEN_GRACE_MS por si vuelve (mala cobertura, cambio de pestana...)
      gameState.screenSocketId = null;
      gameState.paused = true;
      gameState.graceUntil = Date.now() + SCREEN_GRACE_MS;
      // En modo local la partida sigue en la pantalla aunque se caiga el socket: no se destruye la sala, solo se espera.
      if (!gameState.running && !gameState.localMode) destroyRoom(gameState);
    } else if (socket.id === gameState.phoneSocketId) {
      gameState.phoneSocketId = null;
      if (!gameState.keyboardPlaying) gameState.running = false;   // si se juega con el telefono, sin telefono no hay partida
    }
  });
});

server.listen(PORT, () => {
  const ip = getLocalIP();
  const proto = usingHttps ? 'https' : 'http';
  console.log('============================================');
  console.log('HIGHWAY HERO - Servidor iniciado');
  console.log('============================================');
  console.log('Servidor v2.1 (salas independientes, listo para publicar; juego v1.4: policia en varios carriles, helicopteros, tanques, continuar con anuncio; motor compartido + senalizacion WebRTC)');
  console.log('Puerto: ' + PORT + ' | Salas maximas: ' + MAX_ROOMS + ' | Por IP: ' + MAX_ROOMS_PER_IP + (STATS_KEY ? ' | /stats activado' : ''));
  if (PUBLIC_URL) console.log('Direccion publica: ' + PUBLIC_URL);
  console.log('Pantalla: ' + proto + '://localhost:' + PORT + '/screen.html   (en tu red: ' + proto + '://' + ip + ':' + PORT + '/screen.html)');
  if (usingHttps) console.log('Acepta el aviso de certificado en cada dispositivo');
  console.log('============================================');
});

// Cierre limpio cuando el servicio reinicia o detiene el proceso
function shutdown() {
  console.log('Cerrando servidor...');
  io.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.on('unhandledRejection', (e) => console.error('Promesa rechazada:', e));
process.on('uncaughtException', (e) => console.error('Error no controlado:', e));
