// ============================================================
// HIGHWAY HERO - Servidor principal
// Version 2.0 - Listo para publicar: una sala (partida) por pantalla, puerto y HTTPS configurables, QR publico,
//               limites anti-abuso, reconexion de la pantalla y estadisticas basicas. El juego en si es el de la v1.4.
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

// Redondea los numeros que se envian (0.30000000000000004 -> 0.3): el mensaje pesa mucho menos
function rnd(o) {
  const out = {};
  for (const k in o) { const v = o[k]; out[k] = typeof v === 'number' ? Math.round(v * 1000) / 1000 : v; }
  return out;
}

// Lo que recibe la pantalla 60 veces por segundo (mismo formato de siempre)
function snapshot(gs, paused) {
  return {
    player: rnd(gs.player),
    traffic: gs.traffic.map(rnd),
    police: gs.police.map(rnd),
    helis: gs.helis.map(rnd),
    tanks: gs.tanks.map(rnd),
    shells: gs.shells.map(rnd),
    nitroPicks: gs.nitroPicks.map(rnd),
    healthPicks: gs.healthPicks.map(rnd),
    heat: Math.round(gs.heat * 100) / 100,
    heatLevel: gs.heatLevel,
    gameOver: gs.gameOver,
    paused: paused ? true : gs.paused
  };
}

// Estado de UNA sala (una partida). Cada pestana de pantalla tiene la suya: varias personas pueden jugar a la vez.
function newRoomState(roomId, ip) {
  return {
    screenSocketId: null,
    phoneSocketId: null,
    roomId: roomId,
    ip: ip,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    graceUntil: 0,
    cid: null,
    keyboardPlaying: false,
    running: false,
    lastUpdate: Date.now(),
    player: {
      x: 0, targetX: 0, speed: 0.5, nitro: 100, nitroActive: false,
      health: 100, distance: 0, score: 0,
      // Salto
      isJumping: false,
      jumpHeight: 0,
      jumpVelocity: 0
    },
    traffic: [],
    police: [],
    helis: [],
    tanks: [],
    shells: [],
    nitroPicks: [],
    healthPicks: [],
    heat: 0,
    heatLevel: 1,
    gameOver: false,
    paused: false,
    pendingDamage: 0,  // dano avisado por la pantalla (se aplica en el siguiente tick)
    continuesUsed: 0,
    adPending: false,
    invulnTicks: 0
  };
}

// ============================================================
// CONSTANTES
// ============================================================
const CONSTANTS = {
  LANE_WIDTH: 0.3,
  NUM_LANES: 5,

  TRAFFIC_SPAWN_RATE: 0.015,
  POLICE_SPAWN_RATE: 0.003,
  NITRO_SPAWN_RATE: 0.012,
  HEALTH_SPAWN_RATE: 0.004,
  SPAWN_DISTANCE: 25,

  NITRO_DRAIN: 0.4,
  NITRO_PICKUP: 20,
  MAX_NITRO_PICKS: 6,

  HEALTH_PICKUP: 30,
  MAX_HEALTH_PICKS: 1,

  HEAT_INCREASE: 0.008,

  BASE_PLAYER_SPEED: 0.2,
  MAX_PLAYER_SPEED: 0.7,
  BASE_TRAFFIC_SPEED: 0.15,
  SPEED_RAMP_FACTOR: 0,        // 0 = la velocidad del coche NO sube con el nivel (se queda como en el nivel 1); el reto lo pone la policia
  POLICE_SPEED: 0.4,

  MAX_TRAFFIC: 12,
  MAX_POLICE: 6,
  COLLISION_DISTANCE: 0.15,
  PLAYER_SPEED_LERP: 0.15,

  // Policia por nivel de persecucion (heatLevel 1..6):
  //   max: cuantas a la vez | rate: probabilidad de aparecer por paso | squad: en grupos de cuantas
  //   speed: velocidad | track: cuanto corrigen su posicion hacia ti por paso | commit: a que distancia dejan de
  //   seguirte y se lanzan en linea recta (cuanto MENOR, mas tarde se "comprometen" y mas dificil es esquivarlas)
  //   damage: dano al chocar. Se esquivan moviendote hacia un lado cuando ya estan comprometidas.
  POLICE_LEVELS: [
    { max: 2, rate: 0.0034, squad: 1, speed: 0.36, track: 0.030, commit: 8.5, damage: 16 },
    { max: 3, rate: 0.0044, squad: 1, speed: 0.38, track: 0.033, commit: 7.5, damage: 18 },
    { max: 4, rate: 0.0050, squad: 1, speed: 0.40, track: 0.036, commit: 7,   damage: 20 },
    { max: 4, rate: 0.0054, squad: 2, speed: 0.41, track: 0.038, commit: 6.5, damage: 21 },
    { max: 5, rate: 0.0068, squad: 2, speed: 0.43, track: 0.040, commit: 6,   damage: 23 },
    { max: 6, rate: 0.0078, squad: 2, speed: 0.45, track: 0.044, commit: 6,   damage: 25 }
  ],
  POLICE_LANE_OFFSETS: [-0.9, -0.45, 0, 0.45, 0.9],   // carriles (respecto a ti) por los que vienen; cada coche toma uno distinto
  POLICE_SPAWN_DISTANCE: 45,   // aparecen mas lejos: se las ve venir (~2 s de margen)
  POLICE_SQUAD_SPREAD: 0.8,    // separacion entre los coches de un grupo (se puede pasar por el hueco)
  POLICE_PREDICT_LEVEL: 4,     // desde este nivel apuntan a donde VAS (targetX) y no a donde estas

  // Helicopteros (heatLevel 3..6): se ponen delante, un foco blanco te sigue por la carretera; cuando se pone ROJO se
  // bloquea y, tras 'lock' pasos (60 = 1 s), cae un impacto en ese circulo. Se esquiva saliendo del circulo (o saltando).
  //   max: cuantos a la vez | rate: prob. de aparecer por paso | track: cuanto sigue el foco | trackTicks: tiempo siguiendote
  //   lock: tiempo de aviso en rojo (menor = mas dificil) | radius: radio del impacto | damage | attacks: ataques antes de irse
  HELI_LEVELS: [
    null, null,
    { max: 1, rate: 0.0016, track: 0.030, trackTicks: 110, lock: 58, radius: 0.30, damage: 12, attacks: 2 },
    { max: 1, rate: 0.0022, track: 0.036, trackTicks: 95,  lock: 50, radius: 0.32, damage: 14, attacks: 3 },
    { max: 1, rate: 0.0030, track: 0.042, trackTicks: 80,  lock: 40, radius: 0.34, damage: 16, attacks: 3 },
    { max: 2, rate: 0.0036, track: 0.048, trackTicks: 70,  lock: 34, radius: 0.36, damage: 18, attacks: 4 }
  ],
  // Tanques de guerra (solo niveles 5 y 6): van por delante, se detienen a TANK_DISTANCE, apuntan con la torreta,
  // un LASER ROJO marca el carril del disparo y 'lock' pasos despues sale el proyectil recto hacia ti (se esquiva
  // cambiando de carril o saltando). Pocos y espaciados para no saturar la pantalla.
  //   max | rate: prob. de aparecer por paso | track: cuanto siguen tu carril | aimTicks: tiempo apuntando
  //   lock: aviso con el laser rojo (pasos) | shots: disparos antes de irse | shell: velocidad del proyectil
  //   cooldown: pausa entre disparos | damage
  TANK_LEVELS: [
    null, null, null, null,
    { max: 1, rate: 0.0014, track: 0.014, aimTicks: 90, lock: 46, shots: 3, shell: 0.50, cooldown: 50, damage: 20 },
    { max: 2, rate: 0.0018, track: 0.018, aimTicks: 75, lock: 38, shots: 4, shell: 0.55, cooldown: 40, damage: 24 }
  ],
  TANK_DISTANCE: 20,
  TANK_MAX_THREATS: 3,         // tanques + helicopteros a la vez (tope para no saturar)

  HELI_HOVER_DISTANCE: 7,      // a cuanta distancia por delante vuela
  HELI_TARGET_DISTANCE: 1.2,   // el circulo del foco cae un poco por delante del coche

  // Rampas y saltos
  RAMP_TRUCK_CHANCE: 0.4,      // 40% de los camiones tienen rampa
  JUMP_INITIAL_VELOCITY: 0.15, // Velocidad inicial del salto
  JUMP_GRAVITY: 0.008,         // Gravedad (más bajo = salto más largo)
  JUMP_MAX_HEIGHT: 2.5,        // Altura máxima del salto
  JUMP_DURATION_MIN: 1.2,      // Duración mínima del salto en segundos
  RAMP_HIT_ZONE: 0.5,          // Distancia para detectar el impacto con la rampa

  // Autopista dividida. La pantalla dibuja x_mundo = x_servidor * 2.5, con carriles de 1.2 de ancho:
  // los centros en el mundo estan en -1.8, -0.6 (izquierda: sentido CONTRARIO) y 0.6, 1.8 (derecha: mismo sentido que el jugador).
  TRAFFIC_LANES: [-0.72, -0.24, 0.24, 0.72],
  ONCOMING_SPAWN_DISTANCE: 70, // los coches que vienen de frente aparecen mas lejos porque se acercan mas rapido
  OBSTACLE_DAMAGE: 25,         // dano al chocar con un autobus estacionado (lo avisa la pantalla)

  // Continuar tras perder viendo un anuncio (la pantalla muestra el anuncio y avisa con screen:ad-result)
  MAX_CONTINUES: 2,            // continuaciones por partida (anuncios): 0 = desactivado, Infinity = sin limite
  CONTINUE_HEALTH: 60,         // vida con la que se continua
  CONTINUE_INVULN_TICKS: 180,  // 3 s sin recibir dano al continuar
  CONTINUE_CLEAR_DISTANCE: 45  // se retira el trafico y la policia mas cercanos que esto
};

function randomLane() {
  return (Math.random() * 2 - 1) * (CONSTANTS.NUM_LANES / 2) * CONSTANTS.LANE_WIDTH;
}

// Carril fijo del trafico (los coches ya no aparecen en cualquier x: no pisan las rayas)
function randomTrafficLane() {
  const lanes = CONSTANTS.TRAFFIC_LANES;
  return lanes[Math.floor(Math.random() * lanes.length)];
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

// ============================================================
// BUCLE DEL JUEGO (60 FPS)
// ============================================================
function gameTick(gameState) {
  if (!gameState.running || gameState.gameOver) return;

  if (gameState.paused) {
    if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:state', snapshot(gameState, true));
    return;
  }

  const dt = (Date.now() - gameState.lastUpdate) / 1000;
  gameState.lastUpdate = Date.now();
  const player = gameState.player;
  if (gameState.invulnTicks > 0) gameState.invulnTicks--;

  // --- Dano avisado por la pantalla (autobus estacionado) ---
  if (gameState.pendingDamage > 0 && gameState.invulnTicks > 0) gameState.pendingDamage = 0;
  if (gameState.pendingDamage > 0) {
    player.health -= gameState.pendingDamage;
    gameState.pendingDamage = 0;
    if (player.health <= 0) {
      player.health = 0;
      gameState.gameOver = true;
    }
  }

  // --- Movimiento lateral (solo si no está saltando) ---
  if (!player.isJumping) {
    player.x += (player.targetX - player.x) * CONSTANTS.PLAYER_SPEED_LERP;
    player.x = clamp(player.x, -1.2, 1.2);
  }

  // --- Calor ---
  gameState.heat += CONSTANTS.HEAT_INCREASE;
  if (gameState.heat > 100) gameState.heat = 100;
  gameState.heatLevel = Math.min(6, Math.floor(gameState.heat / 20) + 1);

  // --- Velocidad base ---
  const heatBonus = (gameState.heatLevel - 1) * CONSTANTS.SPEED_RAMP_FACTOR;
  const baseSpeed = Math.min(
    CONSTANTS.MAX_PLAYER_SPEED,
    CONSTANTS.BASE_PLAYER_SPEED + heatBonus
  );

  // --- Nitro ---
  if (player.nitroActive && player.nitro > 0) {
    player.nitro -= CONSTANTS.NITRO_DRAIN;
    if (player.nitro < 0) player.nitro = 0;
    player.speed = baseSpeed * 1.6;
  } else {
    player.speed = baseSpeed;
  }
  if (player.nitro <= 0) {
    player.nitroActive = false;
    player.nitro = 0;
  }

  // --- Física del salto ---
  if (player.isJumping) {
    player.jumpVelocity -= CONSTANTS.JUMP_GRAVITY;
    player.jumpHeight += player.jumpVelocity;

    // Si llegó al suelo
    if (player.jumpHeight <= 0) {
      player.jumpHeight = 0;
      player.isJumping = false;
      player.jumpVelocity = 0;
    }
  }

  // --- Distancia y puntuación ---
  player.distance += player.speed;
  player.score += player.speed * (1 + gameState.heatLevel * 0.2);

  // --- Generar tráfico ---
  if (gameState.traffic.length < CONSTANTS.MAX_TRAFFIC && Math.random() < CONSTANTS.TRAFFIC_SPAWN_RATE) {
    const x = randomTrafficLane();
    const oncoming = x < 0;                    // mitad izquierda: viene de frente
    const isTruck = Math.random() < 0.25;
    // La rampa solo existe en el sentido del jugador: se sube desde atras
    const hasRamp = isTruck && !oncoming && Math.random() < CONSTANTS.RAMP_TRUCK_CHANCE;
    gameState.traffic.push({
      id: Math.random().toString(36).substr(2, 9),
      x: x,
      y: oncoming ? CONSTANTS.ONCOMING_SPAWN_DISTANCE : CONSTANTS.SPAWN_DISTANCE,
      z: isTruck ? 2 : 1,
      type: isTruck ? 'truck' : 'car',
      hasRamp: hasRamp,
      speed: CONSTANTS.BASE_TRAFFIC_SPEED + Math.random() * 0.1
    });
  }

  // --- Mover tráfico y detectar colisiones ---
  gameState.traffic.forEach(t => {
    const prevY = t.y;
    if (t.x < 0) {
      t.y -= player.speed + t.speed;           // sentido contrario: se acerca a la velocidad del jugador mas la suya
    } else {
      t.y -= t.speed * (1 + player.speed);     // mismo sentido (igual que antes)
    }

    // Colisión con el jugador (solo si NO está saltando).
    // Barrida: el coche puede cruzar toda la zona del jugador en un solo tick (sobre todo los que vienen de frente).
    if (!player.isJumping && gameState.invulnTicks <= 0 &&
        prevY >= -0.2 && t.y <= 0.2 &&
        Math.abs(t.x - player.x) < CONSTANTS.COLLISION_DISTANCE) {

      // ¿Es un camión con rampa y lo golpeamos desde atrás?
      if (t.hasRamp && prevY > 0) {
        // ¡SALTO!
        player.isJumping = true;
        player.jumpVelocity = CONSTANTS.JUMP_INITIAL_VELOCITY;
        player.jumpHeight = 0.1;
        // Marcar el camión como usado para no repetir el salto
        t.hasRamp = false;
      } else {
        // Colisión normal
        player.health -= 25;
        t.y = -10;
        if (player.health <= 0) {
          player.health = 0;
          gameState.gameOver = true;
        }
      }
    }

    // Detección de salto al pasar SOBRE un camión con rampa
    if (t.hasRamp && !player.isJumping &&
        t.y < CONSTANTS.RAMP_HIT_ZONE && t.y > 0 &&
        Math.abs(t.x - player.x) < CONSTANTS.COLLISION_DISTANCE * 2) {
      player.isJumping = true;
      player.jumpVelocity = CONSTANTS.JUMP_INITIAL_VELOCITY;
      player.jumpHeight = 0.1;
      t.hasRamp = false;
    }
  });
  gameState.traffic = gameState.traffic.filter(t => t.y > -5);

  // --- Generar policía (mas, mas rapida y mas agresiva a medida que sube el nivel) ---
  const PL = CONSTANTS.POLICE_LEVELS[Math.min(CONSTANTS.POLICE_LEVELS.length, gameState.heatLevel) - 1];
  if (gameState.police.length + PL.squad <= PL.max && Math.random() < PL.rate) {
    // Cada coche se asigna un CARRIL (desfase respecto a tu posicion) distinto al de los demas que vienen en camino,
    // para que no lleguen todos en fila: uno suele ir a por tu carril y los otros por los carriles de al lado.
    const OFFS = CONSTANTS.POLICE_LANE_OFFSETS;
    const used = gameState.police.filter(q => q.y > 10).map(q => q.off);
    const mine = [];
    for (let i = 0; i < PL.squad; i++) {
      let free = OFFS.filter(o => !used.includes(o) && !mine.includes(o));
      if (!free.length) free = OFFS.filter(o => !mine.includes(o));
      // los de un mismo grupo se separan para dejar hueco entre ellos
      const apart = free.filter(o => mine.every(m => Math.abs(m - o) >= CONSTANTS.POLICE_SQUAD_SPREAD - 0.01));
      if (apart.length) free = apart;
      let off = free.includes(0) && Math.random() < 0.6 ? 0 : free[Math.floor(Math.random() * free.length)];
      mine.push(off);
      gameState.police.push({
        id: Math.random().toString(36).substr(2, 9),
        x: clamp(player.x + off + (Math.random() - 0.5) * 0.2, -1.1, 1.1),
        y: CONSTANTS.POLICE_SPAWN_DISTANCE + i * 3 + Math.random() * 3,
        off: off,
        speed: PL.speed + (Math.random() - 0.5) * 0.03,
        track: PL.track,
        commit: PL.commit,
        damage: PL.damage
      });
    }
  }

  // --- Mover policía ---
  const aimX = gameState.heatLevel >= CONSTANTS.POLICE_PREDICT_LEVEL ? player.targetX : player.x;
  gameState.police.forEach(p => {
    const prevY = p.y;
    if (p.y > p.commit) {                 // mientras estan lejos te siguen; al comprometerse siguen recto
      const dx = clamp(aimX + (p.off || 0), -1.1, 1.1) - p.x;
      p.x += clamp(dx, -p.track, p.track);
    }
    p.y -= p.speed * (1 + player.speed * 0.5);

    // Colision (solo si NO esta saltando). Barrida: a nivel alto avanzan mas de lo que mide la zona de impacto en un paso
    if (!player.isJumping && gameState.invulnTicks <= 0 &&
        prevY >= -0.3 && p.y <= 0.3 &&
        Math.abs(p.x - player.x) < CONSTANTS.COLLISION_DISTANCE) {
      player.health -= p.damage;
      p.y = -10;
      if (player.health <= 0) {
        player.health = 0;
        gameState.gameOver = true;
      }
    }
  });
  gameState.police = gameState.police.filter(p => p.y > -5);

  // --- Helicopteros: foco que te sigue (blanco) -> se bloquea (rojo) -> impacto en el circulo ---
  const HL = CONSTANTS.HELI_LEVELS[Math.min(6, gameState.heatLevel) - 1];
  if (HL && gameState.helis.length < HL.max && Math.random() < HL.rate) {
    gameState.helis.push({
      id: Math.random().toString(36).substr(2, 9),
      x: clamp(player.x + (Math.random() - 0.5) * 1.2, -1.1, 1.1),
      y: 70,                                   // llega volando desde lejos
      tx: player.x,                            // donde apunta el foco
      phase: 'arrive', t: 0, attacks: HL.attacks, lockFrac: 0, r: HL.radius
    });
  }
  const hAim = gameState.heatLevel >= CONSTANTS.POLICE_PREDICT_LEVEL ? player.targetX : player.x;
  gameState.helis.forEach(h => {
    h.t++;
    if (h.phase === 'arrive') {
      h.y += (CONSTANTS.HELI_HOVER_DISTANCE - h.y) * 0.04;
      h.x += (player.x - h.x) * 0.03;
      h.tx += clamp(hAim - h.tx, -HL.track, HL.track);
      if (h.y < CONSTANTS.HELI_HOVER_DISTANCE + 1.5) { h.phase = 'track'; h.t = 0; }
    } else if (h.phase === 'track') {
      h.x += (h.tx - h.x) * 0.06;
      h.tx += clamp(hAim - h.tx, -HL.track, HL.track);
      if (h.t >= HL.trackTicks) { h.phase = 'lock'; h.t = 0; }
    } else if (h.phase === 'lock') {       // foco rojo, ya no se mueve: hay que salir del circulo
      h.x += (h.tx - h.x) * 0.06;
      h.lockFrac = h.t / HL.lock;
      if (h.t >= HL.lock) {
        h.phase = 'boom'; h.t = 0;
        if (!player.isJumping && gameState.invulnTicks <= 0 && Math.abs(h.tx - player.x) < HL.radius) {
          player.health -= HL.damage;
          if (player.health <= 0) { player.health = 0; gameState.gameOver = true; }
        }
      }
    } else if (h.phase === 'boom') {        // la pantalla dibuja la explosion mientras dura
      if (h.t >= 40) {
        h.attacks--;
        h.phase = h.attacks > 0 ? 'track' : 'leave'; h.t = 0; h.lockFrac = 0;
      }
    } else if (h.phase === 'leave') {
      h.y += 0.5;
    }
  });
  gameState.helis = gameState.helis.filter(h => h.y < 90);

  // --- Tanques: apuntan -> laser rojo -> disparo recto por su carril ---
  const TL = CONSTANTS.TANK_LEVELS[Math.min(6, gameState.heatLevel) - 1];
  if (TL && gameState.tanks.length < TL.max &&
      gameState.tanks.length + gameState.helis.length < CONSTANTS.TANK_MAX_THREATS && Math.random() < TL.rate) {
    gameState.tanks.push({
      id: Math.random().toString(36).substr(2, 9),
      x: clamp(player.x + (Math.random() - 0.5) * 1.4, -1.0, 1.0),
      y: 70, phase: 'arrive', t: 0, shots: TL.shots, lockFrac: 0
    });
  }
  gameState.tanks.forEach(k => {
    k.t++;
    if (k.phase === 'arrive') {
      k.y += (CONSTANTS.TANK_DISTANCE - k.y) * 0.05;
      k.x += clamp(player.x - k.x, -TL.track, TL.track);
      if (k.y < CONSTANTS.TANK_DISTANCE + 1.5) { k.phase = 'aim'; k.t = 0; }
    } else if (k.phase === 'aim') {          // sigue tu carril poco a poco
      k.x += clamp(player.x - k.x, -TL.track, TL.track);
      if (k.t >= TL.aimTicks) { k.phase = 'lock'; k.t = 0; }
    } else if (k.phase === 'lock') {         // laser rojo fijo: el disparo ira por ESTE carril
      k.lockFrac = k.t / TL.lock;
      if (k.t >= TL.lock) {
        gameState.shells.push({ id: Math.random().toString(36).substr(2, 9), x: k.x, y: k.y, speed: TL.shell, damage: TL.damage });
        k.phase = 'fire'; k.t = 0; k.lockFrac = 0;
      }
    } else if (k.phase === 'fire') {
      if (k.t >= 14) { k.phase = 'cool'; k.t = 0; }
    } else if (k.phase === 'cool') {
      if (k.t >= TL.cooldown) { k.shots--; k.phase = k.shots > 0 ? 'aim' : 'leave'; k.t = 0; }
    } else if (k.phase === 'leave') {
      k.y += 0.35;
    }
  });
  gameState.tanks = gameState.tanks.filter(k => k.y < 90);
  gameState.shells.forEach(sh => {
    const prevY = sh.y;
    sh.y -= sh.speed;
    if (!player.isJumping && gameState.invulnTicks <= 0 &&
        prevY >= -0.3 && sh.y <= 0.3 && Math.abs(sh.x - player.x) < CONSTANTS.COLLISION_DISTANCE + 0.03) {
      player.health -= sh.damage;
      sh.y = -10;
      if (player.health <= 0) { player.health = 0; gameState.gameOver = true; }
    }
  });
  gameState.shells = gameState.shells.filter(sh => sh.y > -5);

  // --- Generar bombonitas ---
  if (gameState.nitroPicks.length < CONSTANTS.MAX_NITRO_PICKS && Math.random() < CONSTANTS.NITRO_SPAWN_RATE) {
    gameState.nitroPicks.push({
      id: Math.random().toString(36).substr(2, 9),
      x: randomLane(),
      y: CONSTANTS.SPAWN_DISTANCE
    });
  }

  // --- Mover bombonitas ---
  gameState.nitroPicks.forEach(n => {
    n.y -= player.speed * 1.2;
    if (!player.isJumping &&
        n.y < 0.2 && n.y > -0.2 &&
        Math.abs(n.x - player.x) < CONSTANTS.COLLISION_DISTANCE * 1.5) {
      player.nitro = Math.min(100, player.nitro + CONSTANTS.NITRO_PICKUP);
      n.y = -10;
    }
  });
  gameState.nitroPicks = gameState.nitroPicks.filter(n => n.y > -5);

  // --- Generar cajas de salud ---
  if (gameState.healthPicks.length < CONSTANTS.MAX_HEALTH_PICKS &&
      player.health < 100 &&
      Math.random() < CONSTANTS.HEALTH_SPAWN_RATE) {
    gameState.healthPicks.push({
      id: Math.random().toString(36).substr(2, 9),
      x: randomLane(),
      y: CONSTANTS.SPAWN_DISTANCE
    });
  }

  // --- Mover cajas de salud ---
  gameState.healthPicks.forEach(h => {
    h.y -= player.speed * 1.2;
    if (!player.isJumping &&
        h.y < 0.2 && h.y > -0.2 &&
        Math.abs(h.x - player.x) < CONSTANTS.COLLISION_DISTANCE * 1.5) {
      player.health = Math.min(100, player.health + CONSTANTS.HEALTH_PICKUP);
      h.y = -10;
    }
  });
  gameState.healthPicks = gameState.healthPicks.filter(h => h.y > -5);

  // --- Enviar estado ---
  if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:state', snapshot(gameState, false));

  // --- Game Over ---
  if (gameState.gameOver) {
    gameState.running = false;
    const over = { score: player.score, distance: player.distance, canContinue: gameState.continuesUsed < CONSTANTS.MAX_CONTINUES };
    if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:over', over);
    if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:over', over);
  }

}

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
      try { gameTick(gs); }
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
    gameState.player.targetX = clamp(data.x, -1.2, 1.2);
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

  // La pantalla avisa cuando el jugador choca con un autobus estacionado en una parada (solo existe en la pantalla)
  socket.on('screen:obstacle-hit', (data) => {
    if (!isScreen()) return;
    if (!gameState.running || gameState.gameOver || gameState.paused) return;
    if (!data || data.type !== 'parked-bus') return;
    if (gameState.player.isJumping) return;
    gameState.pendingDamage += CONSTANTS.OBSTACLE_DAMAGE;
    touch();
  });

  // Reinicia todo y arranca la partida (lo usan el telefono y el teclado / botones de la pantalla)
  function startGame() {
    gameState.player = {
      x: 0, targetX: 0, speed: 0.5, nitro: 100, nitroActive: false,
      health: 100, distance: 0, score: 0,
      isJumping: false,
      jumpHeight: 0,
      jumpVelocity: 0
    };
    gameState.traffic = [];
    gameState.police = [];
    gameState.helis = [];
    gameState.tanks = [];
    gameState.shells = [];
    gameState.nitroPicks = [];
    gameState.healthPicks = [];
    gameState.heat = Number(process.env.HH_START_HEAT) || 0;   // solo para pruebas: HH_START_HEAT=90 node app/index.js
    gameState.heatLevel = Math.min(6, Math.floor(gameState.heat / 20) + 1);
    gameState.gameOver = false;
    gameState.paused = false;
    gameState.pendingDamage = 0;
    gameState.continuesUsed = 0;
    gameState.adPending = false;
    gameState.invulnTicks = 0;
    gameState.running = true;
    gameState.lastUpdate = Date.now();
    stats.gamesStarted++;
    recordPlay(gameState.cid);
    touch();
    if (gameState.screenSocketId) io.to(gameState.screenSocketId).emit('game:start');
    if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:started');
  }

  // ---- Continuar viendo un anuncio -------------------------------------------------------------
  function canContinueNow() {
    return !!gameState && gameState.gameOver && !gameState.adPending && gameState.continuesUsed < CONSTANTS.MAX_CONTINUES;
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
    if (!ok || !gameState.gameOver || gameState.continuesUsed >= CONSTANTS.MAX_CONTINUES) {
      io.to(gameState.screenSocketId).emit('game:ad-failed');
      if (gameState.phoneSocketId) io.to(gameState.phoneSocketId).emit('game:ad-failed');
      return;
    }
    gameState.continuesUsed++;
    stats.continues++;
    const p = gameState.player;
    p.health = CONSTANTS.CONTINUE_HEALTH;
    p.isJumping = false; p.jumpHeight = 0; p.jumpVelocity = 0;
    p.nitroActive = false;
    p.targetX = p.x;
    const far = CONSTANTS.CONTINUE_CLEAR_DISTANCE;
    gameState.traffic = gameState.traffic.filter(t => t.y > far);   // se quita lo que esta cerca para no morir al instante
    gameState.police = gameState.police.filter(q => q.y > far);
    gameState.helis = [];
    gameState.tanks = [];
    gameState.shells = [];
    gameState.gameOver = false;
    gameState.paused = false;
    gameState.pendingDamage = 0;
    gameState.invulnTicks = CONSTANTS.CONTINUE_INVULN_TICKS;
    gameState.running = true;
    gameState.lastUpdate = Date.now();
    touch();
    io.to(gameState.screenSocketId).emit('game:continue', { health: p.health, invuln: CONSTANTS.CONTINUE_INVULN_TICKS / 60 });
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
      if (!gameState.running) destroyRoom(gameState);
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
  console.log('Servidor v2.0 (salas independientes, listo para publicar; juego v1.4: policia en varios carriles, helicopteros, tanques, continuar con anuncio)');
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
