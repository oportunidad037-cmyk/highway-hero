// ============================================================
// HIGHWAY HERO - Motor del juego (simulacion)
// Version 3.15 - Motor compartido: el mismo codigo corre en el servidor
// (modo relevo, Render) y en el navegador de la pantalla (modo local).
// Sin dependencias: ni io, ni DOM, ni process. Se carga como script
// clasico en la pantalla (window.HHGame) y con require() en Node.
//
//   gameTick(gs, emit): avanza un paso de 60 Hz. emit = {
//     state: (snapshot, paused) => {},   // estado para renderizar (el servidor lo envia; en local no hace falta)
//     over:  (over) => {}                // { score, distance, canContinue } al perder
//   }
//   Las reglas, constantes y numeros son IDENTICOS a los del servidor v2.0:
//   nada de esto cambia el juego, solo donde corre.
// ============================================================
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HHGame = api;
})(typeof window !== 'undefined' ? window : this, function () {
'use strict';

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

// Estado de UNA partida (solo juego: sin salas, sin sockets, sin estadisticas).
// El servidor lo incrusta en su estado de sala; la pantalla lo usa tal cual.
function createGameState() {
  return {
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

function gameTick(gameState, emit) {
  if (!gameState.running || gameState.gameOver) return;

  if (gameState.paused) {
    emit.state(snapshot(gameState, true), true);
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
  emit.state(snapshot(gameState, false), false);

  // --- Game Over ---
  if (gameState.gameOver) {
    gameState.running = false;
    emit.over({ score: player.score, distance: player.distance, canContinue: gameState.continuesUsed < CONSTANTS.MAX_CONTINUES });
  }

}

function resetGame(gameState, opts) {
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
  gameState.heat = (opts && typeof opts.startHeat === 'number') ? opts.startHeat : 0;
  gameState.heatLevel = Math.min(6, Math.floor(gameState.heat / 20) + 1);
  gameState.gameOver = false;
  gameState.paused = false;
  gameState.pendingDamage = 0;
  gameState.continuesUsed = 0;
  gameState.adPending = false;
  gameState.invulnTicks = 0;
  gameState.running = true;
  gameState.lastUpdate = Date.now();
}

// Continuar tras perder viendo un anuncio: devuelve la partida con 60 de vida y 3 s de proteccion.
// El servidor y la pantalla (modo local) usan exactamente la misma logica.
function applyContinue(gameState) {
    gameState.continuesUsed++;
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
  return { health: gameState.player.health, invuln: CONSTANTS.CONTINUE_INVULN_TICKS / 60 };
}

return {
  CONSTANTS: CONSTANTS,
  clamp: clamp,
  randomLane: randomLane,
  randomTrafficLane: randomTrafficLane,
  snapshot: snapshot,
  createGameState: createGameState,
  resetGame: resetGame,
  gameTick: gameTick,
  applyContinue: applyContinue
};
});
