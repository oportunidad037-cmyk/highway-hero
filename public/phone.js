// ============================================================
// HIGHWAY HERO - Cliente de telefono (controlador)
// Version 0.5 - Selector de modo (inclinar el telefono / botones tactiles) + calibracion manual y fija
// ============================================================

const socket = io({ transports: ['websocket', 'polling'] });  // websocket primero: en el movil evita el polling HTTP lento
let orientationActive = false;
let nitroActive = false;
let isPaused = false;

// Calibración
let isCalibrated = false;
let neutralGamma = 0;      // Valor gamma capturado al calibrar
let currentGamma = 0;      // Último valor gamma leído

const urlParams = new URLSearchParams(window.location.search);
const room = urlParams.get('room');
const statusEl = document.getElementById('status');
const joinScreen = document.getElementById('joinScreen');
const gameScreen = document.getElementById('gameScreen');
const indicator = document.getElementById('indicator');
const nitroBtn = document.getElementById('nitroBtn');
const startBtn = document.getElementById('startBtn');
const pauseBtn = document.getElementById('pauseBtn');
const calibrateBtn = document.getElementById('calibrateBtn');
const calibrationHint = document.getElementById('calibrationHint');
const modeScreen = document.getElementById('modeScreen');
const modeTiltBtn = document.getElementById('modeTiltBtn');
const modeTouchBtn = document.getElementById('modeTouchBtn');
const tiltControls = document.getElementById('tiltControls');
const touchControls = document.getElementById('touchControls');
const leftBtn = document.getElementById('leftBtn');
const rightBtn = document.getElementById('rightBtn');
const changeModeBtn = document.getElementById('changeModeBtn');
const continueBtn = document.getElementById('continueBtn');

// Modo de control: null (sin elegir) | 'tilt' | 'touch'
let controlMode = null;
let gameRunning = false;
let calibBeforeOver = false;   // estaba calibrado al perder (para conservarlo si continua tras el anuncio)
let lastMode = null;
try { lastMode = localStorage.getItem('hh_mode'); } catch (e) {}

socket.on('connect', () => {
  console.log('Conectado al servidor');
  statusEl.textContent = 'Conectado. Uniendose a sala...';
  if (room) {
    socket.emit('phone:join', { room });
  } else {
    statusEl.textContent = 'No se especifico sala. Escanea el QR.';
  }
});

socket.on('phone:joined', () => {
  statusEl.textContent = 'Conectado a la pantalla';
  joinScreen.classList.add('hidden');
  showModeSelector();
});

socket.on('phone:error', ({ message }) => {
  statusEl.textContent = message;
});
// ============================================================
// MODO LOCAL (v3.15): canal de datos WebRTC directo con la pantalla.
//   La pantalla ofrece la conexion cuando el telefono se une; si el canal se abre,
//   las entradas van por ahi (~10-20 ms en el mismo Wi-Fi). Si no se abre, todo
//   sigue por Socket.IO con el servidor (modo relevo, plan B automatico).
//   El transporte se fija en cada inicio de partida: una partida empezada por
//   relevo sigue por relevo aunque el canal se abra a mitad de camino.
// ============================================================
let dc = null;               // canal de datos WebRTC con la pantalla
let pc = null;               // RTCPeerConnection con la pantalla
let dcOpen = false;
let phoneTransport = 'socket';   // transporte de la partida en curso: 'socket' | 'dc'

const PHONE_SOCKET_EVENT = {
  orientation: 'phone:orientation',
  nitro: 'phone:nitro',
  pause: 'phone:pause',
  resume: 'phone:resume',
  continue: 'phone:continue-request'
};

function sendInput(type, data) {
  if (type === 'start') {
    // El inicio decide el modo de la partida: directo si el canal esta abierto, relevo si no.
    if (dc && dc.readyState === 'open') { dc.send(JSON.stringify({ t: 'start' })); return; }
    socket.emit('phone:start');
    return;
  }
  if (phoneTransport === 'dc' && dc && dc.readyState === 'open') {
    dc.send(JSON.stringify(Object.assign({ t: type }, data || {})));
    return;
  }
  socket.emit(PHONE_SOCKET_EVENT[type], data);
}

function wireDataChannel(channel) {
  dc = channel;
  dc.onopen = () => {
    dcOpen = true;
    console.log('Canal directo con la pantalla abierto (WebRTC)');
    if (!gameRunning) statusEl.textContent = 'Conectado directo a la pantalla';
  };
  dc.onclose = () => {
    dcOpen = false;
    dc = null;
    console.log('Canal directo cerrado; se sigue por el servidor');
  };
  dc.onmessage = (ev) => {
    try { onDirectMessage(JSON.parse(ev.data)); } catch (e) {}
  };
}

function onDirectMessage(msg) {
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'started') { phoneTransport = 'dc'; onGameStarted(); }
  else if (msg.t === 'over') onGameOver(msg);
  else if (msg.t === 'ad-started') onAdStarted();
  else if (msg.t === 'ad-failed') onAdFailed();
  else if (msg.t === 'continued') onGameContinued();
  else if (msg.t === 'ping') {
    if (dc && dc.readyState === 'open') dc.send(JSON.stringify({ t: 'pong', id: msg.id }));
  }
}

socket.on('rtc:offer', async (data) => {
  if (!data || typeof data.sdp !== 'string' || typeof RTCPeerConnection === 'undefined') return;
  try {
    if (pc) { try { pc.close(); } catch (e) {} }
    pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    pc.onicecandidate = (ev) => { if (ev.candidate) socket.emit('rtc:ice', { candidate: ev.candidate }); };
    pc.ondatachannel = (ev) => { wireDataChannel(ev.channel); };
    await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit('rtc:answer', { sdp: answer.sdp });
  } catch (e) {
    console.log('WebRTC no disponible; se sigue por el servidor', e);
  }
});

socket.on('rtc:ice', (data) => {
  if (!pc || !data || !data.candidate) return;
  pc.addIceCandidate(data.candidate).catch(() => {});
});

// --- Eventos de partida: la misma logica para el relevo (Socket.IO) y el modo local (canal directo) ---
function onGameStarted() {
  continueBtn.classList.add('hidden');
  setRunning(true);
  statusEl.textContent = 'A huir!';
  startBtn.textContent = 'CORRIENDO!';
  startBtn.disabled = true;
  startBtn.style.background = '#666';
  pauseBtn.classList.remove('hidden');
  pauseBtn.textContent = 'PAUSA';
  pauseBtn.classList.remove('paused');
  isPaused = false;

  // El botón de calibrar sigue visible pero cambia de texto
  calibrateBtn.textContent = 'RECALIBRAR';
}

function onGameOver(data) {
  data = data || {};
  statusEl.textContent = 'Atrapado. Puntos: ' + Math.floor(data.score || 0);
  startBtn.textContent = 'REINTENTAR';
  startBtn.disabled = false;
  startBtn.style.background = '#0f0';
  pauseBtn.classList.add('hidden');
  isPaused = false;

  setRunning(false);
  steerTarget = 0; steerValue = 0;

  // Al reiniciar con el giroscopio hay que recalibrar (para poder cambiar de postura)
  calibBeforeOver = isCalibrated;
  if (controlMode === 'tilt') {
    isCalibrated = false;
    calibrateBtn.textContent = 'CALIBRAR';
    calibrateBtn.classList.remove('calibrated');
    calibrationHint.textContent = 'Recalibra antes de la siguiente partida';
  }

  if (data && data.canContinue) {
    continueBtn.disabled = false;
    continueBtn.textContent = '▶ VER ANUNCIO Y CONTINUAR';
    continueBtn.classList.remove('hidden');
  } else {
    continueBtn.classList.add('hidden');
  }
}

function onAdStarted() {
  statusEl.textContent = 'Viendo el anuncio en la pantalla...';
  continueBtn.disabled = true;
  continueBtn.textContent = 'Mira la pantalla...';
}

function onAdFailed() {
  statusEl.textContent = 'No se pudo mostrar el anuncio. Prueba otra vez.';
  continueBtn.disabled = false;
  continueBtn.textContent = '▶ VER ANUNCIO Y CONTINUAR';
}

function onGameContinued() {
  continueBtn.classList.add('hidden');
  statusEl.textContent = 'A huir!';
  isPaused = false;
  setRunning(true);
  startBtn.textContent = 'CORRIENDO!';
  startBtn.disabled = true;
  startBtn.style.background = '#666';
  pauseBtn.classList.remove('hidden');
  pauseBtn.textContent = 'PAUSA';
  pauseBtn.classList.remove('paused');
  // Se conserva la calibracion que tenia al perder
  if (controlMode === 'tilt' && calibBeforeOver) {
    isCalibrated = true;
    calibrateBtn.textContent = 'RECALIBRAR';
    calibrateBtn.classList.add('calibrated');
  }
}


// ============================================================
// PERMISOS DE ORIENTACION
// ============================================================
function requestOrientationPermission() {
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    // iOS 13+
    DeviceOrientationEvent.requestPermission()
      .then(response => {
        if (response === 'granted') {
          window.addEventListener('deviceorientation', handleOrientation);
          orientationActive = true;
          statusEl.textContent = 'Sensores activados. Pulsa CALIBRAR.';
        } else {
          statusEl.textContent = 'Permiso denegado. Recarga y acepta.';
        }
      })
      .catch(err => {
        statusEl.textContent = 'Error: ' + err.message;
      });
  } else {
    // Android
    window.addEventListener('deviceorientation', handleOrientation);
    orientationActive = true;
    statusEl.textContent = 'Sensores activados. Pulsa CALIBRAR.';
  }
}

// ============================================================
// LECTURA DE ORIENTACION
// ============================================================
function handleOrientation(event) {
  if (!orientationActive || controlMode !== 'tilt') return;

  currentGamma = event.gamma || 0;

  // Si NO está calibrado, no enviar nada (el coche se queda quieto)
  if (!isCalibrated) return;

  // Calcular diferencia respecto al punto neutral FIJO
  let adjusted = currentGamma - neutralGamma;
  let normalized = Math.max(-1, Math.min(1, adjusted / 45));

  // Actualizar indicador visual
  const rotation = normalized * 60;
  indicator.style.transform = 'translateX(-50%) rotate(' + rotation + 'deg)';

  // Enviar al servidor
  sendInput('orientation', { x: normalized });
}

// ============================================================
// CALIBRAR (botón manual)
// ============================================================
calibrateBtn.addEventListener('click', () => {
  if (!orientationActive) {
    statusEl.textContent = 'Espera a que los sensores esten activos';
    return;
  }

  // Fijar el valor actual como neutral
  neutralGamma = currentGamma;
  isCalibrated = true;

  // Feedback visual
  calibrateBtn.textContent = '✓ CALIBRADO';
  calibrateBtn.classList.add('calibrated');
  calibrationHint.textContent = 'Punto neutral fijado en ' + neutralGamma.toFixed(1) + '°';

  // Restaurar el texto después de 2 segundos
  setTimeout(() => {
    calibrateBtn.textContent = 'RECALIBRAR';
  }, 2000);

  console.log('Calibrado en gamma = ' + neutralGamma);
});

// ============================================================
// NITRO
// ============================================================
function activateNitro() {
  if (nitroActive) return;
  nitroActive = true;
  nitroBtn.classList.add('active');
  sendInput('nitro', { active: true });
}

function deactivateNitro() {
  if (!nitroActive) return;
  nitroActive = false;
  nitroBtn.classList.remove('active');
  sendInput('nitro', { active: false });
}

nitroBtn.addEventListener('touchstart', (e) => { e.preventDefault(); activateNitro(); });
nitroBtn.addEventListener('touchend', (e) => { e.preventDefault(); deactivateNitro(); });
nitroBtn.addEventListener('mousedown', activateNitro);
nitroBtn.addEventListener('mouseup', deactivateNitro);
nitroBtn.addEventListener('mouseleave', deactivateNitro);

// ============================================================
// INICIAR PARTIDA
// ============================================================
function tryStart() {
  // Solo el modo inclinar necesita calibrar
  if (controlMode === 'tilt' && !isCalibrated) {
    statusEl.textContent = '⚠️ Debes calibrar antes de iniciar';
    calibrationHint.textContent = 'Pulsa CALIBRAR primero';
    calibrationHint.style.color = '#ffaa00';
    setTimeout(() => {
      calibrationHint.style.color = '#888';
      calibrationHint.textContent = 'Manten el telefono en posicion neutral y pulsa CALIBRAR antes de jugar';
    }, 3000);
    return;
  }

  sendInput('start');
  setRunning(true);
  startBtn.textContent = 'CORRIENDO!';
  startBtn.disabled = true;
  startBtn.style.background = '#666';
  pauseBtn.classList.remove('hidden');
  pauseBtn.textContent = 'PAUSA';
  pauseBtn.classList.remove('paused');
  isPaused = false;
}
startBtn.addEventListener('click', tryStart);

socket.on('game:started', () => { phoneTransport = 'socket'; onGameStarted(); });

// ============================================================
// PAUSA
// ============================================================
pauseBtn.addEventListener('click', () => {
  if (isPaused) {
    sendInput('resume');
    pauseBtn.textContent = 'PAUSA';
    pauseBtn.classList.remove('paused');
    statusEl.textContent = 'A huir!';
    isPaused = false;
  } else {
    sendInput('pause');
    pauseBtn.textContent = 'REANUDAR';
    pauseBtn.classList.add('paused');
    statusEl.textContent = 'PAUSADO';
    isPaused = true;
  }
});

// ============================================================
// GAME OVER
// ============================================================
socket.on('game:over', (data) => { onGameOver(data); });

// ============================================================
// CONTINUAR VIENDO UN ANUNCIO (el anuncio se muestra en la pantalla grande)
// ============================================================


continueBtn.addEventListener('click', () => {
  continueBtn.disabled = true;
  continueBtn.textContent = 'Mira la pantalla...';
  sendInput('continue');
});

socket.on('game:ad-started', () => { onAdStarted(); });

socket.on('game:ad-failed', () => { onAdFailed(); });

socket.on('game:continued', () => { onGameContinued(); });

// ============================================================
// SELECTOR DE MODO
// ============================================================
function showModeSelector() {
  gameScreen.classList.add('hidden');
  modeScreen.classList.remove('hidden');
  modeTiltBtn.classList.toggle('last', lastMode === 'tilt');
  modeTouchBtn.classList.toggle('last', lastMode === 'touch');
  statusEl.textContent = 'Conectado a la pantalla';
}

function setRunning(running) {
  gameRunning = running;
  changeModeBtn.classList.toggle('hidden', running);   // no se puede cambiar de modo en carrera
}

function selectMode(mode) {
  controlMode = mode;
  lastMode = mode;
  try { localStorage.setItem('hh_mode', mode); } catch (e) {}
  steerTarget = 0;
  steerValue = 0;
  indicator.style.transform = 'translateX(-50%) rotate(0deg)';
  sendInput('orientation', { x: 0 });

  modeScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');
  tiltControls.classList.toggle('hidden', mode !== 'tilt');
  touchControls.classList.toggle('hidden', mode !== 'touch');
  setRunning(gameRunning);

  if (mode === 'tilt') {
    // Se pide el permiso aqui: en iOS tiene que ser dentro de un toque del usuario
    if (orientationActive) {
      statusEl.textContent = 'Sensores activados. Pulsa CALIBRAR.';
    } else {
      requestOrientationPermission();
    }
  } else {
    statusEl.textContent = 'Modo botones. Pulsa INICIAR.';
  }
}

modeTiltBtn.addEventListener('click', () => selectMode('tilt'));
modeTouchBtn.addEventListener('click', () => selectMode('touch'));
changeModeBtn.addEventListener('click', () => {
  if (gameRunning) return;
  steerTarget = 0;
  steerValue = 0;
  sendInput('orientation', { x: 0 });
  controlMode = null;
  showModeSelector();
});

// ============================================================
// MODO BOTONES: direccion con ◀ ▶ (sube y baja con suavidad)
// ============================================================
const STEER_RATE = 4.0;      // por segundo mientras se mantiene pulsado (-1..1); al soltar se queda donde esta (sin recentrado)
const STEER_RECENTER = 3;    // al pulsar ambos botones a la vez vuelve al centro
let steerTarget = 0;
let steerValue = 0;
let leftDown = false;
let rightDown = false;
let lastSteerSent = 0;
let lastSteerTime = performance.now();

function updateSteerTarget() {
  steerTarget = (rightDown ? 1 : 0) - (leftDown ? 1 : 0);
  leftBtn.classList.toggle('down', leftDown);
  rightBtn.classList.toggle('down', rightDown);
}

function bindSteerButton(el, setDown) {
  const down = (e) => { e.preventDefault(); setDown(true); updateSteerTarget(); };
  const up = (e) => { e.preventDefault(); setDown(false); updateSteerTarget(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindSteerButton(leftBtn, (v) => { leftDown = v; });
bindSteerButton(rightBtn, (v) => { rightDown = v; });

setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - lastSteerTime) / 1000);
  lastSteerTime = now;
  if (controlMode !== 'touch') return;

  if (leftDown && rightDown) {
    steerValue += Math.max(-STEER_RECENTER * dt, Math.min(STEER_RECENTER * dt, -steerValue));
  } else if (leftDown || rightDown) {
    steerValue = Math.max(-1, Math.min(1, steerValue + (rightDown ? 1 : -1) * STEER_RATE * dt));
  }
  if (Math.abs(steerValue) < 0.001) steerValue = 0;

  if (Math.abs(steerValue - lastSteerSent) > 0.005) {
    lastSteerSent = steerValue;
    indicator.style.transform = 'translateX(-50%) rotate(' + (steerValue * 60) + 'deg)';
    sendInput('orientation', { x: steerValue });
  }
}, 16);

// ============================================================
// PREVENIR SCROLL Y ZOOM
// ============================================================
document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());