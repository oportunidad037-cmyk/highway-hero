// ============================================================
// HIGHWAY HERO - Cliente de pantalla (Three.js)
// Version 3.17 - Segunda ronda movil: sombras apagadas en tactil desde el nivel inicial (los coches ya
// llevan sombra de contacto), el gobernador ya no destruye la resolucion (piso 0.85), mas fusion de
// piezas (arboles, marquesinas, nubes y azoteas instanciadas) y topes de densidad en tactil.
// (v3.15) - Modo local: el juego corre en la pantalla (WebRTC directo con el telefono, relevo por servidor).
// (v3.14) - Modelos GLB reales (Kenney Car Kit 3.1, CC0) para el jugador y el trafico; color sRGB + ACES.
// (v3.13) - Movil: sin MSAA y direccion tactil mas rapida (menos retraso al girar).
// (v3.12) - Movil: resolucion nativa (hasta 1.5x) para que no se vea borroso + diagnostico con ?diag=1 (FPS, estados/s, ping).
// (v3.11) - Listo para publicar: botones tactiles para jugar desde el movil, reconexion, identificador anonimo del navegador, mensajes de servidor lleno
// (v3.10) - Jugar con el teclado del ordenador (flechas, espacio = turbo, enter = iniciar/pausa) sin necesidad de QR
// (v3.0) - Paisajes por tramos: ciudad, litoral, serra y mata, polo industrial y sertao (terreno, mar, lotes, arboles, siluetas y portico de bienvenida)
// (v2.9) Dano visible en el coche (humo, llamas, grietas, pintura chamuscada) y secuencia de game over (explosion, camara lenta, orbita, mundo en gris)
// (v2.8) Ruedas de una malla, personas de 5 mallas, pasos de cebra fusionados, nubes mas ligeras (~50% menos objetos por fotograma que la v2.5)
// (v2.7) Cielo (fundido dia/atardecer/noche, rayos, bruma, estrellas que titilan, estrella fugaz), nubes de una malla, menos mallas en arboles/edificios/paradas
// (v2.6) Trafico variado (modelos y colores), policia de frente con detalle, coches/autobuses con mallas fusionadas
// (v2.5) Carriles fijos y sentido contrario reales (servidor 0.6); trafico de frente sin truco visual
// (v2.4) Camiones con la rampa detras (mismo sentido que el jugador); autopista dividida: derecha mismo sentido, izquierda sentido contrario
// (v2.3) Autobus de parada solido (explota al chocar), carriles calibrados con el trafico, sol de frente con sombras hacia la camara, rayas en textura
// (v2.2) Autobuses 15% mas grandes, estacionados en las paradas con pasajeros que suben y bajan
// (v2.1) Coches apoyados en el asfalto: sombra de contacto, ruedas que ruedan a su velocidad real, giro e inclinacion al cambiar de carril
// (v2.0) Sin tiendas; calle mas poblada (2 filas de edificios por lado); taxis y autobuses escolares amarillos
// (v1.9) Peatones animados con detalle, paradas de autobus con marquesina
// (v1.8) Carretera: asfalto/cesped/acera con textura animada, arboles y palmeras, farolas detalladas
// (v1.7) Efectos: sombras, humo/chispas/polvo, rayas de nitro, vineta, camara
// (v1.6) Entorno v2: fachadas con ventanas, sol/luna, cielo dia-atardecer-noche, nubes con volumen
// (v1.5: coches v2 con ruedas que giran, faros, sirena de policia, llamas de nitro)
// ============================================================

const socket = io({ transports: ['websocket', 'polling'] });  // websocket primero: evita el polling HTTP lento
// Telefono / tablet sin teclado: se juega con botones tactiles en la propia pantalla (v3.11)
const IS_TOUCH = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(pointer: fine)').matches);
let scene, camera, renderer;
let playerCar, trafficCars = {}, policeCars = {}, nitroPicks = {}, healthPicks = {};
let heliObjs = {};   // helicopteros (v3.7), por id
let tankObjs = {}, shellObjs = {};   // tanques y proyectiles (v3.8), por id
let buildings = [], clouds = [], stars = [], trafficLights = [], laneMarks = [];
let cloudInstances = null;   // InstancedMesh de nubes (v3.17); clouds guarda solo la logica (posicion/deriva)
let trees = [], streetLamps = [], pedestrians = [], busStops = [], billboards = [], crosswalks = [];
let gameRunning = false;
let buildingSpawnTimer = 0;
let treeSpawnTimer = 0;
let lampSpawnTimer = 0;
let pedestrianSpawnTimer = 0;
let busStopSpawnTimer = 0;
let billboardSpawnTimer = 0;
let crosswalkSpawnTimer = 0;
let currentJumpHeight = 0;

// ============================================================
// INICIALIZAR THREE.JS
// ============================================================
function initThree() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x4a7abe);
  scene.fog = new THREE.Fog(0x6a9ace, 20, 100);

  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
  camera.position.set(0, 3, 6);
  camera.lookAt(0, 0, 0);

  renderer = new THREE.WebGLRenderer({ antialias: !IS_TOUCH });   // movil: sin MSAA (muy costoso); la resolucion alta compensa los bordes
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.outputEncoding = THREE.sRGBEncoding;   // los modelos GLB (colormap sRGB) y las texturas de canvas se ven con sus colores reales
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  document.body.appendChild(renderer.domElement);

  const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
  ambientLight.name = 'ambientLight';
  scene.add(ambientLight);
  const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
  dirLight.position.set(5, 10, 5);
  dirLight.castShadow = true;
  dirLight.name = 'dirLight';
  scene.add(dirLight);

  createSky();
  createStars();
  createClouds();
  createSun();

  // Césped
  const grassGeo = new THREE.PlaneGeometry(200, 300);
  const grassMat = createGrassMaterial();
  const grass = new THREE.Mesh(grassGeo, grassMat);
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.55;
  grass.receiveShadow = true;
  scene.add(grass);

  // Asfalto
  const roadGeometry = new THREE.PlaneGeometry(6, 300);
  const roadMaterial = createAsphaltMaterial();
  const road = new THREE.Mesh(roadGeometry, roadMaterial);
  road.rotation.x = -Math.PI / 2;
  road.position.y = -0.5;
  road.receiveShadow = true;
  scene.add(road);

  // Aceras
  const sidewalkGeo = new THREE.BoxGeometry(1.2, 0.15, 300);
  const sidewalkMat = createSidewalkMaterials();
  const sidewalkL = new THREE.Mesh(sidewalkGeo, sidewalkMat);
  sidewalkL.position.set(-3.6, -0.42, 0);
  sidewalkL.receiveShadow = true;
  scene.add(sidewalkL);
  const sidewalkR = new THREE.Mesh(sidewalkGeo, sidewalkMat);
  sidewalkR.position.set(3.6, -0.42, 0);
  sidewalkR.receiveShadow = true;
  scene.add(sidewalkR);

  // Bordillos
  const curbGeo = new THREE.BoxGeometry(0.15, 0.25, 300);
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xcccccc });
  const curbL = new THREE.Mesh(curbGeo, curbMat);
  curbL.position.set(-3.0, -0.38, 0);
  scene.add(curbL);
  const curbR = new THREE.Mesh(curbGeo, curbMat);
  curbR.position.set(3.0, -0.38, 0);
  scene.add(curbR);

  // Rayas discontinuas: ahora van dibujadas en la textura del asfalto (ver drawAsphalt); laneMarks queda vacio

  // Líneas amarillas
  const yellowLineGeo = new THREE.PlaneGeometry(0.1, 300);
  const yellowLineMat = new THREE.MeshStandardMaterial({ color: 0xffff00 });
  const yellowL = new THREE.Mesh(yellowLineGeo, yellowLineMat);
  yellowL.rotation.x = -Math.PI / 2;
  yellowL.position.set(-2.9, -0.48, 0);
  scene.add(yellowL);
  const yellowR = new THREE.Mesh(yellowLineGeo, yellowLineMat);
  yellowR.rotation.x = -Math.PI / 2;
  yellowR.position.set(2.9, -0.48, 0);
  scene.add(yellowR);

  playerCar = createCar(0xff0000);
  addPlayerExtras(playerCar);
  playerCar.position.set(0, -0.5, 0);   // apoyado en el asfalto
  scene.add(playerCar);

  populateWorld();
  initEffects();

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
}

// ============================================================
// POBLAR EL MUNDO
// ============================================================
function populateWorld() {
  resetBiomes();            // tramos: la distancia vuelve a 0 (empieza en la ciudad)
  spawnBuildingRows();
  for (let i = 0; i < 4; i++) spawnTrafficLight(-80 + i * 25);
  for (let i = 0; i < 8; i++) spawnTree(-80 + i * 10);
  for (let i = 0; i < 5; i++) spawnStreetLamp(-80 + i * 18);
  for (let i = 0; i < 2; i++) spawnBusStop(-80 + i * 40);
  for (let i = 0; i < 2; i++) spawnBillboard(-80 + i * 50);
  for (let i = 0; i < 2; i++) spawnCrosswalk(-80 + i * 60);
  for (let i = 0; i < 5; i++) spawnPedestrian(-80 + i * 18);
}

function clearWorld() {
  buildings.forEach(b => {
    scene.remove(b);
    b.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  });
  buildings = [];
  trees.forEach(t => {
    scene.remove(t);
    t.traverse(o => { if (o.geometry) o.geometry.dispose(); });   // cada arbol tiene sus geometrias fusionadas
  });
  trees = [];
  streetLamps.forEach(l => scene.remove(l));
  streetLamps = [];
  pedestrians.forEach(p => {
    scene.remove(p);
    p.traverse(o => { if (o.geometry) o.geometry.dispose(); });   // cada persona tiene sus geometrias fusionadas
  });
  pedestrians = [];
  busStops.forEach(b => {
    scene.remove(b);
    (b.userData.actors || []).forEach(a => a.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); }));   // pasajeros
  });
  busStops = [];
  billboards.forEach(b => scene.remove(b));
  billboards = [];
  crosswalks.forEach(c => scene.remove(c));
  crosswalks = [];
  trafficLights.forEach(t => scene.remove(t));
  trafficLights = [];
}

// ============================================================
// CIELO
// ============================================================
// Marca una textura de canvas como sRGB (compatible con versiones viejas y nuevas de Three.js)
function setSRGB(tex) {
  if (typeof renderer === 'undefined' || !renderer) return;
  if (renderer.outputColorSpace !== undefined) {            // Three r152+
    if (renderer.outputColorSpace === THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  } else if (THREE.sRGBEncoding !== undefined && renderer.outputEncoding === THREE.sRGBEncoding) {  // Three viejo
    tex.encoding = THREE.sRGBEncoding;
  }
}

// Cielo con 3 degradados (dia / atardecer / noche). Se cambia el mapa segun heatLevel en updateEnvironment().
// El horizonte esta en la mitad de la esfera: la franja de cielo que ve la camara es la que queda justo encima.
function createSky() {
  const makeMap = (stops) => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 0, 0, 1024);
    stops.forEach(s => gradient.addColorStop(s[0], s[1]));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 2, 1024);
    const tex = new THREE.CanvasTexture(canvas);
    setSRGB(tex);
    return tex;
  };
  const maps = {
    day: makeMap([[0, '#1a3a6e'], [0.3, '#2a5a9e'], [0.44, '#3d6eb0'], [0.5, '#6a9ace'], [1, '#6a9ace']]),
    dusk: makeMap([[0, '#0f0a26'], [0.25, '#2a1450'], [0.37, '#5e2a62'], [0.43, '#a8445a'], [0.47, '#f0803a'], [0.49, '#ffb25a'], [0.5, '#7a3a22'], [1, '#4a2a1a']]),
    night: makeMap([[0, '#02020a'], [0.3, '#05051a'], [0.44, '#0a0a24'], [0.48, '#16183a'], [0.5, '#0a0a1a'], [1, '#0a0a1a']])
  };
  // Dos cupulas: 'sky' muestra el degradado actual y 'skyB' (translucida, mas pequena) se desvanece sobre el
  // hacia el siguiente: el cambio dia -> atardecer -> noche es una transicion suave, no un salto
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 32, 15), new THREE.MeshBasicMaterial({ map: maps.day, side: THREE.BackSide, fog: false }));
  sky.name = 'sky';
  sky.userData.maps = maps;
  scene.add(sky);
  const skyB = new THREE.Mesh(new THREE.SphereGeometry(199, 32, 15), new THREE.MeshBasicMaterial({
    map: maps.day, side: THREE.BackSide, fog: false, transparent: true, opacity: 0, depthWrite: false
  }));
  skyB.name = 'skyB';
  scene.add(skyB);
}

// ============================================================
// SOL Y LUNA (sprites con brillo aditivo, quedan detras de edificios y nubes)
// ============================================================
function makeGlowTexture(stops) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(s => g.addColorStop(s[0], s[1]));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  setSRGB(tex);
  return tex;
}

function createSun() {
  const group = new THREE.Group();
  group.name = 'sun';
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture([[0, 'rgba(255,255,255,1)'], [0.2, 'rgba(255,240,190,0.7)'], [0.45, 'rgba(255,210,120,0.22)'], [1, 'rgba(255,200,100,0)']]),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  glow.scale.set(48, 48, 1);
  group.add(glow);
  const core = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture([[0, 'rgba(255,255,255,1)'], [0.62, 'rgba(255,255,245,1)'], [0.7, 'rgba(255,255,230,0)'], [1, 'rgba(255,255,230,0)']]),
    transparent: true, depthWrite: false, fog: false
  }));
  core.scale.set(13, 13, 1);
  group.add(core);
  // Rayos que giran muy despacio alrededor del sol
  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 256;
  const rg = rc.getContext('2d');
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const grad = rg.createRadialGradient(128, 128, 10, 128, 128, 126);
    grad.addColorStop(0, 'rgba(255,245,200,0.55)');
    grad.addColorStop(1, 'rgba(255,245,200,0)');
    rg.fillStyle = grad;
    rg.beginPath();
    rg.moveTo(128, 128);
    rg.arc(128, 128, 126, a, a + 0.07);
    rg.closePath();
    rg.fill();
  }
  const rayTex = new THREE.CanvasTexture(rc);
  setSRGB(rayTex);
  const rays = new THREE.Sprite(new THREE.SpriteMaterial({
    map: rayTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  rays.name = 'rays';
  rays.scale.set(95, 95, 1);
  group.add(rays);
  group.position.set(-5, 17, -150);
  scene.add(group);

  // Luna (solo se ve en la noche)
  const mc = document.createElement('canvas');
  mc.width = 256;
  mc.height = 256;
  const mx = mc.getContext('2d');
  const halo = mx.createRadialGradient(128, 128, 20, 128, 128, 128);
  halo.addColorStop(0, 'rgba(200,215,255,0.5)');
  halo.addColorStop(1, 'rgba(200,215,255,0)');
  mx.fillStyle = halo;
  mx.fillRect(0, 0, 256, 256);
  mx.fillStyle = '#e8eefc';
  mx.beginPath();
  mx.arc(128, 128, 46, 0, Math.PI * 2);
  mx.fill();
  mx.fillStyle = 'rgba(150,165,195,0.45)';
  [[112, 112, 11], [144, 124, 8], [124, 148, 9], [150, 146, 5]].forEach(c => {
    mx.beginPath();
    mx.arc(c[0], c[1], c[2], 0, Math.PI * 2);
    mx.fill();
  });
  const moonTex = new THREE.CanvasTexture(mc);
  setSRGB(moonTex);
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: moonTex, transparent: true, depthWrite: false, fog: false
  }));
  moon.name = 'moon';
  moon.scale.set(30, 30, 1);
  moon.position.set(12, 19, -150);
  moon.visible = false;
  scene.add(moon);

  // Bruma luminosa a lo largo del horizonte (blanca de dia, naranja al atardecer, azul de noche)
  const hz = document.createElement('canvas');
  hz.width = 8;
  hz.height = 128;
  const hg = hz.getContext('2d');
  const hgrad = hg.createLinearGradient(0, 0, 0, 128);
  hgrad.addColorStop(0, 'rgba(255,255,255,0)');
  hgrad.addColorStop(0.5, 'rgba(255,255,255,0.9)');
  hgrad.addColorStop(1, 'rgba(255,255,255,0)');
  hg.fillStyle = hgrad;
  hg.fillRect(0, 0, 8, 128);
  const hazeTex = new THREE.CanvasTexture(hz);
  setSRGB(hazeTex);
  const haze = new THREE.Sprite(new THREE.SpriteMaterial({
    map: hazeTex, transparent: true, opacity: 0.2, color: 0xaad0ff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  haze.name = 'haze';
  haze.scale.set(320, 34, 1);
  haze.position.set(-5, 6, -175);
  scene.add(haze);

  // Estrella fugaz (solo de noche, de vez en cuando)
  const sc = document.createElement('canvas');
  sc.width = 128;
  sc.height = 8;
  const sg = sc.getContext('2d');
  const sgrad = sg.createLinearGradient(0, 0, 128, 0);
  sgrad.addColorStop(0, 'rgba(255,255,255,0)');
  sgrad.addColorStop(1, 'rgba(255,255,255,1)');
  sg.fillStyle = sgrad;
  sg.fillRect(0, 2, 128, 4);
  const shootTex = new THREE.CanvasTexture(sc);
  setSRGB(shootTex);
  const shoot = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.22), new THREE.MeshBasicMaterial({
    map: shootTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  }));
  shoot.name = 'shootingStar';
  shoot.visible = false;
  shoot.position.z = -150;
  shoot.userData.life = 0;
  scene.add(shoot);
}

// ============================================================
// AMBIENTE SEGUN heatLevel: cielo, sol/luna, nubes, ventanas y luces (transicion suave)
// ============================================================
function updateEnvironment(level) {
  const env = updateEnvironment.env || (updateEnvironment.env = {
    tmp: new THREE.Color(),
    sky: scene.getObjectByName('sky'),
    sun: scene.getObjectByName('sun'),
    moon: scene.getObjectByName('moon'),
    amb: scene.getObjectByName('ambientLight'),
    dir: scene.getObjectByName('dirLight'),
    fill: scene.getObjectByName('fillLight'),
    skyB: scene.getObjectByName('skyB'),
    haze: scene.getObjectByName('haze'),
    shoot: scene.getObjectByName('shootingStar'),
    stars: scene.getObjectByName('stars'),
    skyKey: 'day', skyTarget: 'day', fade: 1,
    fogCol: null, bgCol: null
  });
  const PRESETS = {
    day:   { sunY: 17, sun: 0xffffff, cloud: 0xffffff, shade: 0xaebcd2, haze: 0xaad0ff, hazeOp: 0.2, rays: 0.5, win: 0.0, lamp: 0, elev: 1.0, amb: 0.6,  ambC: 0xffffff, dir: 0.8,  dirC: 0xffffff },
    dusk:  { sunY: 7,  sun: 0xff8a40, cloud: 0xff9a70, shade: 0xa8604a, haze: 0xff8a50, hazeOp: 0.85, rays: 0.35, win: 0.9, lamp: 0.9, elev: 0.45, amb: 0.55, ambC: 0xffd2b0, dir: 0.7,  dirC: 0xff9a60 },
    night: { sunY: 7,  sun: 0xff8a40, cloud: 0x2e3650, shade: 0x1a2030, haze: 0x3a4a8a, hazeOp: 0.14, rays: 0, win: 1.7, lamp: 1, elev: 0.6, amb: 0.45, ambC: 0xaabbff, dir: 0.5,  dirC: 0x8899dd }
  };
  const key = level >= 4 ? 'night' : (level >= 3 ? 'dusk' : 'day');
  const P = PRESETS[key];
  const k = 0.04;

  // Cielo: fundido suave entre degradados (la cupula B se desvanece sobre la A)
  if (env.sky && env.skyB && env.sky.userData.maps) {
    const maps = env.sky.userData.maps;
    if (key !== env.skyTarget) {
      if (env.skyTarget !== env.skyKey) env.sky.material.map = maps[env.skyTarget];   // cambio durante un fundido: cierra el anterior
      env.skyKey = env.skyTarget;
      env.skyTarget = key;
      env.fade = 0;
      env.skyB.material.map = maps[key];
    }
    if (env.skyKey !== env.skyTarget) {
      env.fade = Math.min(1, env.fade + 0.02);
      env.skyB.material.opacity = env.fade;
      if (env.fade >= 1) {
        env.sky.material.map = maps[env.skyTarget];
        env.skyKey = env.skyTarget;
        env.skyB.material.opacity = 0;
      }
    }
  }

  if (env.sun) {
    env.sun.visible = key !== 'night';
    env.sun.position.y += (P.sunY - env.sun.position.y) * k;
    env.tmp.setHex(P.sun);
    env.sun.children.forEach(s => s.material.color.lerp(env.tmp, k));
  }
  if (env.moon) env.moon.visible = key === 'night';

  const cm = getCloudMats();
  cm.mat.color.lerp(env.tmp.setHex(P.cloud), k);
  cm.cirrusMat.color.lerp(env.tmp, k);

  getFacadeShared().mats.forEach(m => {
    m.emissiveIntensity += (P.win - m.emissiveIntensity) * k;
  });

  const rs = getRoadsideShared();
  rs.lensMat.emissiveIntensity += ((0.15 + P.lamp * 2.4) - rs.lensMat.emissiveIntensity) * k;
  rs.coneMat.opacity += (P.lamp * 0.1 - rs.coneMat.opacity) * k;
  rs.glowMat.opacity += (P.lamp - rs.glowMat.opacity) * k;
  rs.poolMat.opacity += (P.lamp * 0.55 - rs.poolMat.opacity) * k;

  const st = getStopShared();
  st.posterMats.forEach(m => {
    m.emissiveIntensity += ((0.25 + P.lamp * 1.2) - m.emissiveIntensity) * k;
  });
  st.signMat.emissiveIntensity += ((0.4 + P.lamp * 0.9) - st.signMat.emissiveIntensity) * k;
  st.lightMat.emissiveIntensity += ((0.2 + P.lamp * 2.2) - st.lightMat.emissiveIntensity) * k;

  if (env.amb) {
    env.amb.intensity += (P.amb - env.amb.intensity) * k;
    env.amb.color.lerp(env.tmp.setHex(P.ambC), k);
  }
  if (env.dir) {
    env.dir.intensity += (P.dir - env.dir.intensity) * k;
    env.dir.color.lerp(env.tmp.setHex(P.dirC), k);
    env.elev = env.elev === undefined ? P.elev : env.elev + (P.elev - env.elev) * k;
    placeSunLight(env.dir, env.elev);
    if (env.fill) {
      env.fill.intensity += (P.dir * 0.45 - env.fill.intensity) * k;
      env.fill.color.copy(env.dir.color);
    }
  }

  // Bruma del horizonte y rayos del sol
  if (env.haze) {
    env.haze.material.color.lerp(env.tmp.setHex(P.haze), k);
    env.haze.material.opacity += (P.hazeOp - env.haze.material.opacity) * k;
  }
  if (env.sun) {
    const rays = env.sun.getObjectByName('rays');
    if (rays) {
      rays.material.opacity += (P.rays - rays.material.opacity) * k;
      rays.material.rotation += 0.0015;
    }
  }

  // Estrellas que titilan y estrella fugaz ocasional
  if (env.stars) {
    const t = Date.now() / 1000;
    env.stars.material.opacity = 0.6 + 0.3 * Math.sin(t * 2.3);
    const s2 = env.stars.getObjectByName('stars2');
    if (s2) s2.material.opacity = 0.6 + 0.3 * Math.sin(t * 1.7 + 2);
  }
  if (env.shoot) {
    const m = env.shoot, u = m.userData;
    if (u.life > 0) {
      u.life--;
      m.position.x += u.vx;
      m.position.y += u.vy;
      m.material.opacity = Math.max(0, Math.min(1, u.life / 12, (40 - u.life) / 6));
      if (u.life === 0) m.visible = false;
    } else if (key === 'night' && Math.random() < 0.0012) {
      u.life = 40;
      u.vx = (Math.random() < 0.5 ? -1 : 1) * (1.2 + Math.random() * 1.2);
      u.vy = -(0.15 + Math.random() * 0.3);
      m.position.set(-60 + Math.random() * 120, 11 + Math.random() * 10, -150);
      m.rotation.z = Math.atan2(u.vy, u.vx);
      m.visible = true;
    }
  }

  // Niebla y fondo: se acercan poco a poco al color que fija el bloque de calor (antes saltaban de golpe)
  if (scene.fog) {
    if (!env.fogCol) env.fogCol = scene.fog.color.clone();
    env.fogCol.lerp(scene.fog.color, 0.05);
    scene.fog.color.copy(env.fogCol);
  }
  if (scene.background && scene.background.isColor) {
    if (!env.bgCol) env.bgCol = scene.background.clone();
    env.bgCol.lerp(scene.background, 0.05);
    scene.background.copy(env.bgCol);
  }
}

// ============================================================
// ESTRELLAS
// ============================================================
function createStars() {
  const starsGeo = new THREE.BufferGeometry();
  const starsCount = 800;
  const positions = new Float32Array(starsCount * 3);
  for (let i = 0; i < starsCount; i++) {
    const r = 180;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(Math.random() * 2 - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = Math.abs(r * Math.cos(phi)) + 20;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  starsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const starsMat = new THREE.PointsMaterial({
    color: 0xffffff, size: 0.8, transparent: true, opacity: 0.8, fog: false
  });
  const starsPoints = new THREE.Points(starsGeo, starsMat);
  starsPoints.name = 'stars';
  starsPoints.visible = false;
  scene.add(starsPoints);
  // Estrellas extra concentradas en la franja de cielo que ve la camara (cerca del horizonte, de frente)
  const n2 = 600;
  const p2 = new Float32Array(n2 * 3);
  for (let i = 0; i < n2; i++) {
    const az = (Math.random() - 0.5) * 1.6;
    const el = 0.03 + Math.random() * 0.25;
    p2[i * 3] = 175 * Math.cos(el) * Math.sin(az);
    p2[i * 3 + 1] = 175 * Math.sin(el);
    p2[i * 3 + 2] = -175 * Math.cos(el) * Math.cos(az);
  }
  const g2 = new THREE.BufferGeometry();
  g2.setAttribute('position', new THREE.BufferAttribute(p2, 3));
  const stars2 = new THREE.Points(g2, new THREE.PointsMaterial({
    color: 0xffffff, size: 0.9, transparent: true, opacity: 0.8, fog: false
  }));
  stars2.name = 'stars2';
  starsPoints.add(stars2);
  stars = starsPoints;
}

// ============================================================
// NUBES (v3.17: instanciadas)
// Antes: 16 nubes = 16 llamadas, cada una con su geometria unica. Ahora hay 6 plantillas
// (4 cumulos + 2 cirros) y un InstancedMesh por plantilla (6 llamadas); cada nube logica
// guarda posicion/deriva/escala/rotacion y syncClouds escribe su matriz cada fotograma.
// Mismo estilo y mismos materiales compartidos (el tinte por hora del dia sigue igual);
// las siluetas se repiten con distinta escala/rotacion, imperceptible con niebla a esa
// distancia. Las plantillas usan un RNG local para no alterar la secuencia de Math.random
// con la que se genera el resto del mundo.
// ============================================================
function createClouds() {
  const cm = getCloudMats();
  const templates = [];
  for (let i = 0; i < 4; i++) templates.push({ geo: createCloudGeometry(false, 1000 + i * 77), mat: cm.mat, slots: [] });
  for (let i = 0; i < 2; i++) templates.push({ geo: createCloudGeometry(true, 5000 + i * 131), mat: cm.cirrusMat, slots: [] });
  let rotSeed = 4242;
  const rotRnd = () => { rotSeed = (rotSeed * 1103515245 + 12345) & 0x7fffffff; return rotSeed / 0x7fffffff; };
  for (let i = 0; i < 16; i++) {
    const cirrus = i >= 12;                 // las 4 ultimas son cirros altos y finos
    const t = templates[cirrus ? 4 + (i % 2) : i % 4];
    const cloud = new THREE.Object3D();
    cloud.position.set(
      (Math.random() - 0.5) * 100,
      (cirrus ? 22 : 15) + Math.random() * 10,
      -50 - Math.random() * 200
    );
    cloud.scale.setScalar(cirrus ? 2.4 + Math.random() * 1.2 : 1.4 + Math.random() * 0.8);
    cloud.rotation.y = rotRnd() * Math.PI * 2;
    cloud.userData.driftSpeed = 0.005 + Math.random() * 0.01;
    cloud.userData.template = t;
    cloud.userData.slot = t.slots.length;
    t.slots.push(cloud);
    clouds.push(cloud);
  }
  cloudInstances = templates.map(t => {
    const m = new THREE.InstancedMesh(t.geo, t.mat, Math.max(1, t.slots.length));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;   // las instancias cubren todo el cielo
    m.count = t.slots.length;
    t.mesh = m;
    scene.add(m);
    return m;
  });
  syncClouds();
}

const _cloudM = new THREE.Matrix4();
function syncClouds() {
  if (!cloudInstances) return;
  clouds.forEach(cloud => {
    const t = cloud.userData.template;
    if (!t || !t.mesh) return;
    _cloudM.compose(cloud.position, cloud.quaternion, cloud.scale);
    t.mesh.setMatrixAt(cloud.userData.slot, _cloudM);
  });
  cloudInstances.forEach(m => { m.instanceMatrix.needsUpdate = true; });
}

// Materiales compartidos de las nubes. Cada nube es UNA malla fusionada con color por vertice
// (abajo sombreada y azulada, arriba clara = volumen); el color del material la tine segun la hora.
function getCloudMats() {
  if (getCloudMats.cache) return getCloudMats.cache;
  getCloudMats.cache = {
    geo: new THREE.SphereGeometry(1, 8, 6),
    mat: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    cirrusMat: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, transparent: true, opacity: 0.5, depthWrite: false })
  };
  return getCloudMats.cache;
}

// Geometria de una plantilla de nube: UNA malla fusionada con color por vertice
// (abajo sombreada y azulada, arriba clara = volumen). RNG local con semilla.
function createCloudGeometry(cirrus, seed) {
  const cm = getCloudMats();
  const parts = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  let sd = seed >>> 0;
  const rnd = () => { sd = (sd * 1103515245 + 12345) & 0x7fffffff; return sd / 0x7fffffff; };
  const puff = (x, y, z, sx, sy, sz) => {
    m4.compose(p.set(x, y, z), q, s.set(sx, sy, sz));
    parts.push({ geo: cm.geo, matrix: m4.clone() });
  };
  if (cirrus) {
    const n = 5 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) puff((i / (n - 1) - 0.5) * 22 + rnd(), rnd() * 0.4, (rnd() - 0.5) * 2, 3 + rnd() * 3, 0.18 + rnd() * 0.12, 0.7 + rnd() * 0.5);
  } else {
    const n = 9 + Math.floor(rnd() * 6);
    const spread = 8 + rnd() * 6;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const arch = Math.sin(t * Math.PI);                 // 0 en los extremos, 1 en el centro
      const size = 1.2 + arch * 1.8 + rnd() * 0.9;
      puff((t - 0.5) * spread + (rnd() - 0.5) * 1.2, arch * 0.7 + rnd() * 0.5, (rnd() - 0.5) * 1.6, size, size * 0.62, size * 0.85);
    }
    for (let i = 0; i < 4; i++) puff((rnd() - 0.5) * spread * 0.5, 1.1 + rnd() * 0.9, (rnd() - 0.5) * 1.0, 1.2 + rnd() * 1.1, 0.9 + rnd() * 0.6, 1.0 + rnd() * 0.8);   // cumulo superior
    puff(0, -0.45, 0, spread * 0.5, 0.5, 1.5);                                                                                                           // base plana
  }
  const geo = mergeParts(parts);
  const pos = geo.attributes.position;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - lo) / ((hi - lo) || 1);
    const k = t * t * (3 - 2 * t);                        // transicion suave sombra -> luz
    const base = cirrus ? 0.8 : 0.62;
    col[i * 3] = base + (1 - base) * k;
    col[i * 3 + 1] = base + 0.06 + (0.94 - base) * k;
    col[i * 3 + 2] = base + 0.2 + (0.8 - base) * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// ============================================================
// TEXTURAS DE CARRETERA (generadas con canvas, se desplazan con worldSpeed)
// ============================================================
// Dibuja el asfalto en un lienzo (6 x 12 m): grano, huellas de neumaticos, aceite, parches, grietas y las
// lineas discontinuas de carril. Usa un generador con semilla: al redibujar el grano es identico y solo cambian
// las lineas y las huellas (ver applyLaneLayout).
function drawAsphalt(canvas, centers, lines) {
  const W = canvas.width, H = canvas.height, sx = W / 256;
  const a = canvas.getContext('2d');
  let seed = 20240607;
  const rand = () => {
    seed |= 0;
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const rnd = (lo, hi) => lo + rand() * (hi - lo);
  const px = (x) => (x + 3) / 6 * W;

  a.fillStyle = '#2c2c2e';
  a.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {                       // manchas amplias de desgaste
    const w = rnd(30, 90) * sx, h = rnd(20, 70) * sx;
    a.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)';
    a.fillRect(rnd(0, W - w), rnd(0, H - h), w, h);
  }
  centers.forEach(cx => {                              // huellas de neumaticos en cada carril
    [-0.32, 0.32].forEach(o => {
      const x = px(cx + o), hw = 9 * sx;
      const g = a.createLinearGradient(x - hw, 0, x + hw, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.20)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      a.fillStyle = g;
      a.fillRect(x - hw, 0, hw * 2, H);
    });
  });
  for (let i = 0; i < 3; i++) {                        // manchas de aceite
    const x = px(rnd(-2.2, 2.2)), y = rnd(0.08, 0.92) * H, r = rnd(14, 26) * sx;
    const g = a.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(0,0,0,0.35)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    a.fillStyle = g;
    a.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 2; i++) {                        // parches de reparacion
    const x = rnd(10, 170) * sx, y = rnd(0.04, 0.86) * H;
    a.fillStyle = 'rgba(0,0,0,0.10)';
    a.fillRect(x, y, 70 * sx, 40 * sx);
    a.strokeStyle = 'rgba(255,255,255,0.05)';
    a.lineWidth = 1;
    a.strokeRect(x + 0.5, y + 0.5, 70 * sx, 40 * sx);
  }
  lines.forEach(lx => {                                // lineas discontinuas de carril (0.6 m raya / 0.6 m hueco)
    if (Math.abs(lx) < 0.35) return;                   // el centro lo ocupa la doble linea amarilla
    const dw = 0.08 / 6 * W, x0 = px(lx) - dw / 2, dl = 0.6 / 12 * H;
    a.fillStyle = 'rgba(235,235,235,0.92)';
    for (let i = 0; i < 10; i++) a.fillRect(x0, i * 1.2 / 12 * H, dw, dl);
  });
  // Doble linea amarilla continua en el centro: separa las dos vias (derecha = mismo sentido que el jugador,
  // izquierda = sentido contrario)
  const yw = 0.06 / 6 * W;
  a.fillStyle = 'rgba(230,190,0,0.95)';
  [-0.07, 0.07].forEach(o => a.fillRect(px(o) - yw / 2, 0, yw, H));
  for (let i = 0, n = Math.floor(9000 * sx * sx); i < n; i++) {   // grano del asfalto (tambien desgasta las rayas)
    a.fillStyle = rand() < 0.5
      ? 'rgba(200,200,200,' + (0.05 + rand() * 0.14).toFixed(2) + ')'
      : 'rgba(0,0,0,' + (0.10 + rand() * 0.20).toFixed(2) + ')';
    a.fillRect(rand() * (W - 1), rand() * (H - 1), (1 + rand() * 1.5) * sx * 0.7, (1 + rand() * 1.5) * sx * 0.7);
  }
  a.strokeStyle = 'rgba(0,0,0,0.5)';                   // grietas
  a.lineWidth = Math.max(1, sx * 0.8);
  for (let i = 0; i < 7; i++) {
    let x = rnd(20, 236) * sx, y = rnd(0.04, 0.9) * H;
    a.beginPath();
    a.moveTo(x, y);
    for (let s = 0; s < 6; s++) {
      x += rnd(-12, 12) * sx;
      y += rnd(8, 18) * sx;
      a.lineTo(x, y);
    }
    a.stroke();
  }
}

function getRoadTextures() {
  if (getRoadTextures.cache) return getRoadTextures.cache;
  const maxAniso = (typeof renderer !== 'undefined' && renderer) ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const mkCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const mkTex = (canvas, repX, repY) => {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repX, repY);
    t.anisotropy = maxAniso;
    setSRGB(t);
    return t;
  };

  // --- Asfalto: 6 x 12 m por baldosa; las lineas de carril van dibujadas en el lienzo (drawAsphalt)
  //     y se desplazan con el resto de la textura: sin las 1250 mallas de rayas que habia antes ---
  const ac = mkCanvas(512, 1024);
  drawAsphalt(ac, [-1.8, -0.6, 0.6, 1.8], [-2.4, -1.2, 0, 1.2, 2.4]);

  // --- Cesped: 8 x 8 m por baldosa ---
  const gc = mkCanvas(256, 256);
  const g2 = gc.getContext('2d');
  g2.fillStyle = '#2d5016';
  g2.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16; i++) {                       // parches claros y oscuros
    const r = rnd(20, 50);
    g2.fillStyle = Math.random() < 0.5 ? 'rgba(70,125,35,0.18)' : 'rgba(18,45,10,0.22)';
    g2.beginPath();
    g2.arc(rnd(r, 256 - r), rnd(r, 256 - r), r, 0, Math.PI * 2);
    g2.fill();
  }
  for (let i = 0; i < 3500; i++) {                     // briznas
    g2.fillStyle = Math.random() < 0.5 ? 'rgba(100,170,55,0.35)' : 'rgba(18,42,10,0.40)';
    g2.fillRect(Math.random() * 255, Math.random() * 252, 1, 2 + Math.random() * 2);
  }

  // --- Acera: losas de 1.2 x 1.2 m ---
  const sc = mkCanvas(128, 256);
  const s2 = sc.getContext('2d');
  s2.fillStyle = '#8c8c8c';
  s2.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 1400; i++) {
    s2.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.10)';
    s2.fillRect(Math.random() * 127, Math.random() * 255, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  s2.fillStyle = '#666666';                            // juntas entre losas
  s2.fillRect(0, 0, 128, 3);
  s2.fillRect(0, 128, 128, 3);
  s2.fillStyle = 'rgba(255,255,255,0.14)';
  s2.fillRect(0, 3, 128, 1);
  s2.fillRect(0, 131, 128, 1);

  getRoadTextures.cache = {
    asphalt: mkTex(ac, 1, 25), asphaltRep: 25, asphaltCanvas: ac,
    grass: mkTex(gc, 25, 37.5), grassRep: 37.5,
    sidewalk: mkTex(sc, 1, 125), sidewalkRep: 125
  };
  return getRoadTextures.cache;
}

function createAsphaltMaterial() {
  return new THREE.MeshStandardMaterial({ map: getRoadTextures().asphalt, roughness: 0.92, metalness: 0 });
}

function createGrassMaterial() {
  return new THREE.MeshStandardMaterial({ map: getRoadTextures().grass, roughness: 1, metalness: 0 });
}

// BoxGeometry: [+x, -x, +y (superficie), -y, +z, -z] -> solo la cara de arriba lleva textura
function createSidewalkMaterials() {
  const plain = new THREE.MeshStandardMaterial({ color: 0x888888 });
  const top = new THREE.MeshStandardMaterial({ map: getRoadTextures().sidewalk, roughness: 0.95, metalness: 0 });
  return [plain, plain, top, plain, plain, plain];
}

// Desplaza las texturas hacia la camara a la misma velocidad que el resto del mundo (+Z)
function updateRoadScroll(worldSpeed) {
  const t = getRoadTextures();
  t.asphalt.offset.y = (t.asphalt.offset.y + worldSpeed * t.asphaltRep / 300) % 1;
  t.grass.offset.y = (t.grass.offset.y + worldSpeed * t.grassRep / 300) % 1;
  t.sidewalk.offset.y = (t.sidewalk.offset.y + worldSpeed * t.sidewalkRep / 300) % 1;
}

// ============================================================
// ÁRBOLES
// ============================================================
// Esfera irregular de bajo poligono (desplazamiento determinista por posicion: sin grietas entre caras)
function jitteredIco(seed) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = Math.sin(Math.round(x * 1000 + seed * 37) * 12.9898 + Math.round(y * 1000) * 78.233 + Math.round(z * 1000) * 37.719) * 43758.5453;
    const f = 0.82 + (n - Math.floor(n)) * 0.36;
    pos.setXYZ(i, x * f, y * f * 0.9, z * f);
  }
  geo.computeVertexNormals();
  return geo;
}

// Recursos compartidos de arboles y farolas
function getRoadsideShared() {
  if (getRoadsideShared.cache) return getRoadsideShared.cache;
  const mat = (hex, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: hex, roughness: 0.9 }, extra || {}));

  // Brazo curvo de la farola (apunta a +X; se espeja con scale.x = -1)
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 4.85, 0), new THREE.Vector3(0, 5.25, 0), new THREE.Vector3(0.25, 5.42, 0),
    new THREE.Vector3(0.8, 5.45, 0), new THREE.Vector3(1.45, 5.4, 0)
  ]);

  const frondGeo = new THREE.ConeGeometry(0.16, 1.5, 4);
  frondGeo.translate(0, 0.75, 0);

  getRoadsideShared.cache = {
    // arboles
    trunkMat: mat(0x5a3a1a),
    palmTrunkMat: mat(0x8a6a44),
    foliageMats: [0x2d6b1a, 0x3a8a25, 0x4a9a35, 0x2f7a2a].map(h => mat(h, { flatShading: true })),
    coniferMats: [0x1f5a2a, 0x2a6b32, 0x357a3a].map(h => mat(h, { flatShading: true })),
    palmMat: mat(0x3f9a3a, { flatShading: true, side: THREE.DoubleSide }),
    coconutMat: mat(0x4a3320),
    foliageGeos: [0, 1, 2, 3].map(jitteredIco),
    trunkGeo: new THREE.CylinderGeometry(0.1, 0.16, 1, 7),
    coneGeo: new THREE.ConeGeometry(1, 1, 8),
    frondGeo: frondGeo,
    coconutGeo: new THREE.SphereGeometry(0.07, 6, 5),
    // farolas
    poleMat: mat(0x3d4348, { metalness: 0.5, roughness: 0.5 }),
    baseMat: mat(0x777777),
    headMat: mat(0x2b2f33, { metalness: 0.4, roughness: 0.5 }),
    lensMat: new THREE.MeshStandardMaterial({ color: 0xfff1b8, emissive: 0xffe08a, emissiveIntensity: 0.15 }),
    coneMat: new THREE.MeshBasicMaterial({
      color: 0xffe9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide
    }),
    glowMat: new THREE.SpriteMaterial({
      map: makeGlowTexture([[0, 'rgba(255,240,190,1)'], [0.25, 'rgba(255,215,130,0.55)'], [1, 'rgba(255,200,100,0)']]),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    }),
    poolMat: new THREE.MeshBasicMaterial({
      map: makeGlowTexture([[0, 'rgba(255,225,150,0.9)'], [0.5, 'rgba(255,210,120,0.35)'], [1, 'rgba(255,200,100,0)']]),
      transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false
    }),
    poleGeo: new THREE.CylinderGeometry(0.045, 0.075, 5, 8),
    baseGeo: new THREE.CylinderGeometry(0.14, 0.17, 0.14, 8),
    armGeo: new THREE.TubeGeometry(armCurve, 14, 0.035, 6, false),
    headGeo: new THREE.BoxGeometry(0.55, 0.08, 0.22),
    lensGeo: new THREE.BoxGeometry(0.46, 0.02, 0.16),
    lampConeGeo: new THREE.ConeGeometry(1.5, 5.3, 16, 1, true),
    poolGeo: new THREE.PlaneGeometry(3.6, 3.6)
  };
  return getRoadsideShared.cache;
}

// Cada arbol se construye con un lote de color por vertice (v3.17): troncos y copas se
// fusionan en 2 mallas por arbol (antes 3-5, una por material). Mismos colores y formas.
function addTreeMeshes(group, B) {
  B.build().forEach(it => {
    const mesh = new THREE.Mesh(it.geo, it.mat);
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;   // geometria ya transformada, malla en el origen del grupo
    group.add(mesh);
  });
}

function buildBroadleaf(group, s) {
  const B = createLotBatcher();
  B.add(s.trunkGeo, s.trunkMat, { y: 0.55, sy: 1.1 });
  for (let i = 0; i < 4; i++) {
    const size = 0.5 + Math.random() * 0.3;
    B.add(s.foliageGeos[i % s.foliageGeos.length], s.foliageMats[Math.floor(Math.random() * s.foliageMats.length)], {
      x: (Math.random() - 0.5) * 0.7, y: 1.2 + i * 0.18 + Math.random() * 0.2, z: (Math.random() - 0.5) * 0.6,
      ry: Math.random() * Math.PI, sx: size, sy: size, sz: size
    });
  }
  addTreeMeshes(group, B);
}

function buildConifer(group, s) {
  const B = createLotBatcher();
  B.add(s.trunkGeo, s.trunkMat, { y: 0.3, sx: 0.8, sy: 0.6, sz: 0.8 });
  const tiers = 3 + Math.floor(Math.random() * 2);
  for (let i = 0; i < tiers; i++) {
    const r = 0.8 - i * 0.14;
    B.add(s.coneGeo, s.coniferMats[Math.min(i, s.coniferMats.length - 1)], { y: 0.75 + i * 0.42, sx: r, sy: 0.75, sz: r });
  }
  addTreeMeshes(group, B);
}

// Pino con nieve (v3.9): cada piso verde lleva encima un cono blanco
function buildSnowPine(group, s) {
  const B = createLotBatcher();
  B.add(s.trunkGeo, s.trunkMat, { y: 0.3, sx: 0.8, sy: 0.6, sz: 0.8 });
  const tiers = 3 + Math.floor(Math.random() * 2);
  for (let i = 0; i < tiers; i++) {
    const r = 0.8 - i * 0.14, y = 0.75 + i * 0.42;
    B.add(s.coneGeo, s.coniferMats[Math.min(i, s.coniferMats.length - 1)], { y: y, sx: r, sy: 0.75, sz: r });
    B.add(s.coneGeo, getFlatMat(0xf4f9fd, true), { y: y + 0.13, sx: r * 0.82, sy: 0.5, sz: r * 0.82 });
  }
  addTreeMeshes(group, B);
}

function buildPalm(group, s) {
  const B = createLotBatcher();
  const bend = (Math.random() < 0.5 ? -1 : 1) * (0.25 + Math.random() * 0.35);
  const segs = 5, segH = 0.42;
  let px = 0, py = 0;
  for (let i = 0; i < segs; i++) {
    const t = (i + 1) / segs;
    const nx = bend * t * t, ny = (i + 1) * segH;
    const dx = nx - px, dy = ny - py;
    const len = Math.sqrt(dx * dx + dy * dy);
    const taper = 1 - i * 0.1;
    B.add(s.trunkGeo, s.palmTrunkMat, { x: (px + nx) / 2, y: (py + ny) / 2, rz: -Math.atan2(dx, dy), sx: 0.8 * taper, sy: len + 0.02, sz: 0.8 * taper });
    px = nx;
    py = ny;
  }
  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    B.add(s.frondGeo, s.palmMat, { x: px, y: py, ry: (i / fronds) * Math.PI * 2 + Math.random() * 0.4, rz: -(0.95 + Math.random() * 0.7), sz: 0.3 });
  }
  for (let i = 0; i < 3; i++) {
    B.add(s.coconutGeo, s.coconutMat, { x: px + (Math.random() - 0.5) * 0.18, y: py - 0.06, z: (Math.random() - 0.5) * 0.18 });
  }
  addTreeMeshes(group, B);
}

// ============================================================
// FAROLAS
// ============================================================
// Las farolas se dibujaban en 8 llamadas cada una (~40 en total). Ahora las 7 piezas
// se dibujan con un InstancedMesh por pieza (7 llamadas en total) + el sprite de brillo
// por farola (no se puede instanciar). Los grupos logicos (posicion, lado, visible)
// se conservan intactos: syncStreetLamps escribe las matrices de instancia desde
// ellos en cada fotograma (ver syncInstancedWorld, llamado en animate antes de dibujar).
// El brazo se espejaba con scale.x = -1; aqui se usa rotacion Y de 180 grados, que es
// identica porque todas las piezas del brazo son simetricas en Z.
let lampInstances = null;
const _lampM1 = new THREE.Matrix4(), _lampM2 = new THREE.Matrix4();
function getLampInstances() {
  if (lampInstances) return lampInstances;
  const s = getRoadsideShared();
  const MAX = 8;   // el spawn no crea mas de 8 farolas
  const mk = (geo, mat, cast) => {
    const m = new THREE.InstancedMesh(geo, mat, MAX);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;   // las instancias cubren toda la calle; el bound de la geometria no sirve
    m.castShadow = !!cast;
    m.count = 0;
    scene.add(m);
    return m;
  };
  lampInstances = {
    base: mk(s.baseGeo, s.baseMat, false),
    pole: mk(s.poleGeo, s.poleMat, true),
    arm: mk(s.armGeo, s.poleMat, true),
    head: mk(s.headGeo, s.headMat, false),
    lens: mk(s.lensGeo, s.lensMat, false),
    cone: mk(s.lampConeGeo, s.coneMat, false),
    pool: mk(s.poolGeo, s.poolMat, false)
  };
  return lampInstances;
}
function syncStreetLamps() {
  if (!lampInstances && !streetLamps.length) return;
  const I = getLampInstances();
  const n = Math.min(streetLamps.length, 8);
  for (let i = 0; i < n; i++) {
    const l = streetLamps[i];
    const mir = l.position.x > 0;   // lado +1: el brazo apunta a -X
    const set = (mesh, px, py, pz, rx) => {
      if (!l.visible) { _lampM1.makeScale(0, 0, 0); }
      else {
        _lampM1.makeRotationY(mir ? Math.PI : 0);
        _lampM2.makeRotationX(rx || 0);
        _lampM1.multiply(_lampM2);
        _lampM1.setPosition(l.position.x + (mir ? -px : px), l.position.y + py, l.position.z + (mir ? -pz : pz));
      }
      mesh.setMatrixAt(i, _lampM1);
    };
    set(I.base, 0, 0.07, 0, 0);
    set(I.pole, 0, 2.5, 0, 0);
    set(I.arm, 0, 0, 0, 0);
    set(I.head, 1.45, 5.4, 0, 0);
    set(I.lens, 1.45, 5.34, 0, 0);
    set(I.cone, 1.45, 2.65, 0, 0);
    set(I.pool, 1.45, 0.16, 0, -Math.PI / 2);
  }
  Object.values(I).forEach(m => { m.count = n; m.instanceMatrix.needsUpdate = true; });
  // v3.17: de dia el cono, el charco y el brillo tienen opacidad 0 pero igual se enviaban
  // a dibujar (2 llamadas instanciadas + 1 sprite por farola). Se esconden hasta el atardecer.
  const rs = getRoadsideShared();
  I.cone.visible = rs.coneMat.opacity > 0.01;
  I.pool.visible = rs.poolMat.opacity > 0.01;
  const glowOn = rs.glowMat.opacity > 0.01;
  streetLamps.forEach(l => { if (l.children[0]) l.children[0].visible = glowOn; });
}

function spawnStreetLamp(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const group = new THREE.Group();
  const s = getRoadsideShared();

  // Las piezas se dibujan instanciadas (ver syncStreetLamps); aqui solo queda el
  // sprite de brillo, que no se puede instanciar. El grupo sigue siendo la
  // referencia logica de posicion/lado/visibilidad (reglas de bioma, reciclado).
  const glow = new THREE.Sprite(s.glowMat);
  glow.scale.set(1.8, 1.8, 1);
  glow.position.set(side > 0 ? -1.45 : 1.45, 5.25, 0);
  group.add(glow);

  group.position.set(side * 4.5, -0.5, z);
  scene.add(group);
  streetLamps.push(group);
  getLampInstances();   // crea los InstancedMesh al primer uso
}

// ============================================================
// PEATONES
// ============================================================
// Recursos compartidos de los peatones
function getPeopleShared() {
  if (getPeopleShared.cache) return getPeopleShared.cache;
  const mat = (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85 });
  getPeopleShared.cache = {
    skin: [0xf1c9a5, 0xd9a577, 0xb07a4f, 0x8a5a38, 0x5e3a24].map(mat),
    hair: [0x1a1410, 0x3a2616, 0x6a4a2a, 0xb08a4a, 0x8a2a1a].map(mat),
    shirt: [0xe84a4a, 0x3a6ae8, 0x3ab86a, 0xf2c230, 0xd04ad0, 0xf2f2f2, 0xff8a2a, 0x22b8c8].map(mat),
    pants: [0x2a3a5a, 0x3a3a3a, 0x5a4a3a, 0x1a1a2a, 0x6a6a7a].map(mat),
    pack: [0x2a2a2a, 0xc0392b, 0x2c5aa0].map(mat),
    shoe: mat(0x1a1a1a),
    legGeo: new THREE.BoxGeometry(0.065, 0.3, 0.075),
    shoeGeo: new THREE.BoxGeometry(0.07, 0.04, 0.115),
    torsoGeo: new THREE.BoxGeometry(0.2, 0.26, 0.11),
    armGeo: new THREE.BoxGeometry(0.05, 0.24, 0.06),
    handGeo: new THREE.BoxGeometry(0.05, 0.05, 0.055),
    headGeo: new THREE.SphereGeometry(0.07, 8, 6),
    hairGeo: new THREE.SphereGeometry(0.076, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.55),
    packGeo: new THREE.BoxGeometry(0.14, 0.2, 0.07),
    visorGeo: new THREE.BoxGeometry(0.1, 0.012, 0.06)
  };
  const c = getPeopleShared.cache;
  c.skinC = [0xf1c9a5, 0xd9a577, 0xb07a4f, 0x8a5a38, 0x5e3a24];
  c.hairC = [0x1a1410, 0x3a2616, 0x6a4a2a, 0xb08a4a, 0x8a2a1a];
  c.shirtC = [0xe84a4a, 0x3a6ae8, 0x3ab86a, 0xf2c230, 0xd04ad0, 0xf2f2f2, 0xff8a2a, 0x22b8c8];
  c.pantsC = [0x2a3a5a, 0x3a3a3a, 0x5a4a3a, 0x1a1a2a, 0x6a6a7a];
  c.packC = [0x2a2a2a, 0xc0392b, 0x2c5aa0];
  c.personMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  return getPeopleShared.cache;
}

// Persona de bajo poligono. lite = version ligera (sin zapatos, manos, mochila ni sombra) para los pasajeros de las paradas.
// Piernas y brazos (articulados) y el cuerpo son 5 mallas con color por vertice (antes ~12 piezas sueltas).
function createPerson(lite) {
  const group = new THREE.Group();
  const s = getPeopleShared();
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const col = (hex) => new THREE.Color(hex);
  const mesh = (B, cast) => {
    const m = new THREE.Mesh(B.build()[0].geo, s.personMat);
    m.castShadow = cast;
    m.matrixAutoUpdate = false;   // geometria ya transformada; lo que se mueve es el pivote
    return m;
  };

  const inner = new THREE.Group();     // apoya los pies sobre la acera
  inner.position.y = 0.075;
  group.add(inner);

  const skin = col(pick(s.skinC)), pants = col(pick(s.pantsC)), shirt = col(pick(s.shirtC));

  // Piernas (el pivote esta en la cadera para poder balancearlas)
  const limbs = {};
  [-1, 1].forEach(sd => {
    const B = createBatcher();
    B.add(s.legGeo, s.personMat, { y: -0.15, color: pants });
    if (!lite) B.add(s.shoeGeo, s.personMat, { y: -0.29, z: 0.02, color: col(0x1a1a1a) });
    const pivot = new THREE.Group();
    pivot.position.set(sd * 0.05, 0.3, 0);
    pivot.add(mesh(B, !lite));
    inner.add(pivot);
    limbs[sd < 0 ? 'legL' : 'legR'] = pivot;
  });

  // Brazos (pivote en el hombro)
  [-1, 1].forEach(sd => {
    const B = createBatcher();
    B.add(s.armGeo, s.personMat, { y: -0.11, color: shirt });
    if (!lite) B.add(s.handGeo, s.personMat, { y: -0.26, color: skin });
    const pivot = new THREE.Group();
    pivot.position.set(sd * 0.125, 0.55, 0);
    pivot.add(mesh(B, false));
    inner.add(pivot);
    limbs[sd < 0 ? 'armL' : 'armR'] = pivot;
  });

  // Cuerpo: torso, cabeza, pelo o gorra y mochila
  const B = createBatcher();
  B.add(s.torsoGeo, s.personMat, { y: 0.43, color: shirt });
  B.add(s.headGeo, s.personMat, { y: 0.635, color: skin });
  const hasCap = !lite && Math.random() < 0.3;
  const hairColor = hasCap ? col(pick(s.shirtC)) : col(pick(s.hairC));
  B.add(s.hairGeo, s.personMat, { y: 0.64, z: -0.004, color: hairColor });
  if (hasCap) B.add(s.visorGeo, s.personMat, { y: 0.652, z: 0.075, color: hairColor });
  if (!lite && Math.random() < 0.35) B.add(s.packGeo, s.personMat, { y: 0.45, z: -0.09, color: col(pick(s.packC)) });
  inner.add(mesh(B, !lite));

  group.userData.walkSpeed = 0.005 + Math.random() * 0.01;
  group.userData.walkPhase = Math.random() * Math.PI * 2;
  group.userData.gait = Math.random() * Math.PI * 2;
  group.userData.limbs = limbs;
  return group;
}

function spawnPedestrian(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const group = createPerson(false);
  group.rotation.y = Math.random() < 0.5 ? 0 : Math.PI;   // unos caminan hacia la camara y otros se alejan
  group.position.set(side * 3.6, -0.42, z);
  scene.add(group);
  pedestrians.push(group);
}

// Balanceo de brazos y piernas (se llama cada frame desde el bucle de peatones de updateScene)
function animatePedestrian(p) {
  const l = p.userData.limbs;
  if (!l) return;
  p.userData.gait += 0.12 + p.userData.walkSpeed * 6;
  const sw = Math.sin(p.userData.gait) * 0.6;
  l.legL.rotation.x = sw;
  l.legR.rotation.x = -sw;
  l.armL.rotation.x = -sw * 0.8;
  l.armR.rotation.x = sw * 0.8;
}

// ============================================================
// PARADAS DE AUTOBÚS
// ============================================================
// Recursos compartidos de las paradas de autobus
function getStopShared() {
  if (getStopShared.cache) return getStopShared.cache;
  const maxAniso = (typeof renderer !== 'undefined' && renderer) ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
  const mk = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const canvasTex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = maxAniso;
    setSRGB(t);
    return t;
  };
  const mat = (hex, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: hex, roughness: 0.7 }, extra || {}));

  // Carteles publicitarios (retroiluminados de noche)
  const posters = [['FESTA', '#ff4f9a', '#5a1a8a'], ['CINEMA', '#ffb02e', '#a02a2a'], ['BANCO', '#2e9bff', '#0a2a6a'], ['SORVETE', '#7be0b4', '#1a7a6a']];
  const posterMats = posters.map(p => {
    const c = mk(128, 256);
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, p[1]);
    grad.addColorStop(1, p[2]);
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 256);
    g.fillStyle = 'rgba(255,255,255,0.22)';
    g.beginPath(); g.arc(64, 120, 46, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.beginPath(); g.arc(64, 120, 26, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 26px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(p[0], 64, 214);
    g.fillRect(24, 190, 80, 3);
    const t = canvasTex(c);
    return new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.25, roughness: 0.4 });
  });

  // Cartel de parada con pictograma de autobus
  const sc = mk(128, 128);
  const sg = sc.getContext('2d');
  sg.fillStyle = '#0a5fb4';
  sg.fillRect(0, 0, 128, 128);
  sg.strokeStyle = '#ffffff';
  sg.lineWidth = 5;
  sg.strokeRect(5, 5, 118, 118);
  sg.fillStyle = '#ffffff';
  sg.fillRect(26, 28, 76, 48);          // carroceria del bus
  sg.fillStyle = '#0a5fb4';
  sg.fillRect(32, 34, 20, 18);
  sg.fillRect(56, 34, 20, 18);
  sg.fillRect(80, 34, 16, 18);
  sg.fillStyle = '#ffffff';
  sg.beginPath(); sg.arc(42, 80, 8, 0, Math.PI * 2); sg.fill();
  sg.beginPath(); sg.arc(86, 80, 8, 0, Math.PI * 2); sg.fill();
  sg.font = 'bold 16px Arial, sans-serif';
  sg.textAlign = 'center';
  sg.textBaseline = 'middle';
  sg.fillText('ÔNIBUS', 64, 106);
  const signTex = canvasTex(sc);

  getStopShared.cache = {
    posterMats: posterMats,
    signMat: new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.4, side: THREE.DoubleSide }),
    glassMat: new THREE.MeshStandardMaterial({ color: 0x9fd0e6, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.3, depthWrite: false }),
    metalMat: mat(0x333a40, { metalness: 0.5, roughness: 0.5 }),
    roofMat: mat(0x2a2f34),
    woodMat: mat(0x8b6a3a),
    binMat: mat(0x4a5a4a),
    binLidMat: mat(0x222222),
    lightMat: new THREE.MeshStandardMaterial({ color: 0xfff1c0, emissive: 0xffe9a0, emissiveIntensity: 0.2 }),
    postGeo: new THREE.BoxGeometry(0.05, 2.2, 0.05),
    roofGeo: new THREE.BoxGeometry(2.2, 0.06, 1.0),
    lightGeo: new THREE.BoxGeometry(1.8, 0.02, 0.1),
    glassSideGeo: new THREE.BoxGeometry(0.03, 1.5, 0.75),
    glassBackGeo: new THREE.BoxGeometry(1.0, 1.5, 0.03),
    posterGeo: new THREE.BoxGeometry(0.9, 1.5, 0.05),
    seatGeo: new THREE.BoxGeometry(1.2, 0.06, 0.3),
    backGeo: new THREE.BoxGeometry(1.2, 0.3, 0.04),
    benchLegGeo: new THREE.BoxGeometry(0.05, 0.4, 0.25),
    poleGeo: new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8),
    signGeo: new THREE.PlaneGeometry(0.5, 0.5),
    binGeo: new THREE.CylinderGeometry(0.12, 0.1, 0.5, 8),
    binLidGeo: new THREE.CylinderGeometry(0.13, 0.13, 0.04, 8)
  };
  return getStopShared.cache;
}

function getShelterTemplate() {
  if (getShelterTemplate.cache) return getShelterTemplate.cache;
  const s = getStopShared();
  // v3.17: lote de color por vertice: techo/banco/papelera se fusionan en 1 malla
  // (antes 4); quedan metal, cartel, cristal, luz y poste. 9 -> 6 mallas por parada.
  const B = createLotBatcher();
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(p => B.add(s.postGeo, s.metalMat, { x: p[0], y: 1.1, z: p[1] * 0.38 }));
  B.add(s.roofGeo, s.roofMat, { y: 2.22, z: 0.02, rx: 0.04 });
  B.add(s.lightGeo, s.lightMat, { y: 2.17, z: -0.2 });
  B.add(s.posterGeo, 'poster', { x: 0.5, y: 0.95, z: -0.36 });
  B.add(s.glassBackGeo, s.glassMat, { x: -0.5, y: 0.95, z: -0.37 });
  B.add(s.glassSideGeo, s.glassMat, { x: -1.0, y: 0.95 });
  B.add(s.seatGeo, s.woodMat, { y: 0.45, z: -0.2 });
  B.add(s.backGeo, s.woodMat, { y: 0.62, z: -0.33, rx: -0.12 });
  B.add(s.benchLegGeo, s.metalMat, { x: -0.5, y: 0.22, z: -0.2 });
  B.add(s.benchLegGeo, s.metalMat, { x: 0.5, y: 0.22, z: -0.2 });
  B.add(s.poleGeo, s.metalMat, { x: 1.35, y: 1.3, z: 0.2 });
  B.add(s.signGeo, s.signMat, { x: 1.35, y: 2.4, z: 0.2, ry: Math.PI / 2 });
  B.add(s.binGeo, s.binMat, { x: -1.35, y: 0.25, z: 0.25 });
  B.add(s.binLidGeo, s.binLidMat, { x: -1.35, y: 0.52, z: 0.25 });
  // Proyectan sombra el metal y la malla fusionada de colores lisos (techo/banco/papelera);
  // no el cristal, el cartel, la luz ni el poster.
  const items = B.build();
  items.forEach(it => { it.shadow = !(it.mat === 'poster' || it.mat === s.glassMat || it.mat === s.signMat || it.mat === s.lightMat); });
  getShelterTemplate.cache = items;
  return items;
}

// Marquesina con banco, cartel publicitario, papelera y poste de parada. Abierta hacia la carretera.
function spawnBusStop(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const group = new THREE.Group();
  const s = getStopShared();
  // Marquesina con banco, cartel publicitario, papelera y poste de parada (plantilla fusionada compartida)
  const poster = s.posterMats[Math.floor(Math.random() * s.posterMats.length)];
  getShelterTemplate().forEach(it => {
    const mesh = new THREE.Mesh(it.geo, it.mat === 'poster' ? poster : it.mat);
    mesh.castShadow = it.shadow;
    mesh.matrixAutoUpdate = false;   // geometria ya transformada, malla en el origen del grupo
    group.add(mesh);
  });

  // Autobus escolar estacionado junto al bordillo + pasajeros que suben y bajan (ver updateBusStop)
  const bus = createSchoolBus();
  bus.rotation.y = Math.PI / 2;
  bus.position.set(0, -0.155, 1.4);        // y local -0.155 = nivel del asfalto
  group.add(bus);
  group.userData.bus = bus;
  const scorchShared = getContactShadowShared();      // mancha quemada que deja el autobus al explotar
  const scorch = new THREE.Mesh(scorchShared.geo, scorchShared.mat);
  scorch.scale.set(1.3, 1, 2.9);
  scorch.position.set(0, -0.14, 1.4);
  scorch.visible = false;
  group.add(scorch);
  group.userData.scorch = scorch;
  group.userData.actors = [];
  for (let i = 0; i < 4; i++) {
    const person = createPerson(true);
    group.add(person);
    group.userData.actors.push({ obj: person, state: 'wait', t: 0 });
  }

  group.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;   // el frente abierto mira a la carretera
  group.position.set(side * 3.85, -0.345, z);
  scene.add(group);
  busStops.push(group);
  resetBusStop(group);
}

// ============================================================
// PARADA CON AUTOBUS Y PASAJEROS
// Coordenadas locales de la parada: x = a lo largo de la calle, z = hacia la carretera, y = 0 es la acera.
// El autobus esta en el arcen (x mundo +-2.45); la puerta cae en local (-0.63, 1.04).
// Es decorativo (el servidor no lo conoce): si un vehiculo invade su hueco, desaparece.
// ============================================================
function placeActor(a, x, z, visible) {
  a.obj.position.set(x, -0.075, z);
  a.obj.visible = visible;
  a.obj.scale.setScalar(1);
}

function resetBusStop(stop) {
  const u = stop.userData;
  if (!u.actors) return;
  u.busPresent = Math.random() < 0.75;
  u.busDestroyed = false;
  u.burn = 0;
  if (u.scorch) u.scorch.visible = false;
  u.bus.visible = u.busPresent;
  u.bus.userData.stopArm.rotation.y = 0;
  u.bus.userData.door.scale.z = 1;
  const DOOR_X = -0.63;
  u.actors.forEach((a, i) => {
    const r = Math.random();
    a.obj.rotation.y = 0;
    if (u.busPresent && r > 0.7) {                    // acaba de bajar: sale por la puerta
      placeActor(a, DOOR_X, 1.0, true);
      a.state = 'out';
      a.stage = 0;
      a.sinceExit = 0;
      a.ex = (Math.random() < 0.5 ? -1 : 1) * (1.7 + Math.random() * 0.8);
    } else if (u.busPresent && r > 0.4) {             // dentro del autobus (invisible)
      placeActor(a, DOOR_X, 1.0, false);
      a.state = 'inside';
      a.t = 15 + Math.random() * 90;
    } else {                                          // esperando junto a la marquesina
      a.state = 'wait';
      a.t = 15 + Math.random() * 110;
      placeActor(a, -0.7 + i * 0.47 + (Math.random() - 0.5) * 0.12, 0.58 + Math.random() * 0.1, true);
    }
  });
}

// Mueve al actor hacia (tx, tz); devuelve true al llegar
function actorMove(a, tx, tz, speed) {
  const o = a.obj;
  const dx = tx - o.position.x, dz = tz - o.position.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (d < speed) {
    o.position.x = tx;
    o.position.z = tz;
    return true;
  }
  o.position.x += dx / d * speed;
  o.position.z += dz / d * speed;
  o.rotation.y = Math.atan2(dx, dz);
  animatePedestrian(o);
  return false;
}

function actorIdle(o) {
  const l = o.userData.limbs;
  l.legL.rotation.x *= 0.8;
  l.legR.rotation.x *= 0.8;
  l.armL.rotation.x *= 0.8;
  l.armR.rotation.x *= 0.8;
}

// Explosion grande: bola de fuego, chispas y humo negro (se queda quieta en el mundo)
function fxExplosion(x, y, z) {
  const fx = initEffects.fx;
  if (!fx) return;
  fx.shake = 1.4;
  fx.flash = 0.7;
  fx.flashEl.style.background = fx.flashRed;
  const r = () => Math.random() - 0.5;
  for (let i = 0; i < 8; i++) {                           // bola de fuego
    fxSpawn('spark', x + r() * 0.8, y + Math.random() * 0.6, z + r() * 1.6,
      r() * 0.03, 0.01 + Math.random() * 0.02, r() * 0.03, 16 + Math.floor(Math.random() * 10), 0.9, 2.4, 0xffaa33, 0);
  }
  for (let i = 0; i < 24; i++) {                          // chispas
    fxSpawn('spark', x + r() * 0.6, y + Math.random() * 0.4, z + r() * 1.2,
      r() * 0.25, 0.05 + Math.random() * 0.12, r() * 0.2, 20 + Math.floor(Math.random() * 16), 0.3, 0.05, 0xffffff, 0.006);
  }
  for (let i = 0; i < 14; i++) {                          // humo negro
    fxSpawn('smoke', x + r() * 0.8, y + 0.2 + Math.random() * 0.5, z + r() * 1.6,
      r() * 0.02, 0.012 + Math.random() * 0.02, 0, 55 + Math.floor(Math.random() * 25), 0.6, 2.4, 0x2a2a2a, 0);
  }
}

// El jugador choca con el autobus de la parada: explota, deja una mancha quemada y los pasajeros huyen.
// OJO: la vida la gestiona el servidor. Se emite 'screen:obstacle-hit' para que el servidor aplique el dano.
function explodeBus(stop, bx) {
  const u = stop.userData;
  u.busDestroyed = true;
  u.burn = 150;
  if (u.scorch) u.scorch.visible = true;
  fxExplosion(bx, -0.1, stop.position.z);
  u.actors.forEach(a => {
    if (a.state === 'toDoor' || a.state === 'inside' || a.state === 'out') {
      if (a.state === 'inside') placeActor(a, -0.63, 1.0, true);
      a.state = 'fade';
      a.f = 1;
    }
  });
  hhReportObstacleHit(bx, stop.position.z);
}

function updateBusStop(stop) {
  const u = stop.userData;
  if (!u.actors || !stop.visible) return;      // oculta en este tramo (ver reglas de bioma)
  const bus = u.bus;
  const DOOR_X = -0.63;

  // El autobus es solido para el jugador: al chocar explota (ver explodeBus)
  const bx = stop.position.x > 0 ? 2.45 : -2.45;
  let parked = u.busPresent && !u.busDestroyed;
  if (parked && !startGameOver.seq && Math.abs(playerCar.position.x - bx) < 0.6 && Math.abs(playerCar.position.z - stop.position.z) < 1.45 &&
      playerCar.position.y < 0.2) {                       // y < 0.2: no esta saltando por encima
    explodeBus(stop, bx);
    parked = false;
  }
  bus.visible = parked;
  if (u.burn > 0) {                                       // el restos humea unos segundos
    u.burn--;
    if (u.burn % 3 === 0) {
      fxSpawn('smoke', bx + (Math.random() - 0.5) * 0.8, -0.2, stop.position.z + (Math.random() - 0.5) * 1.6,
        (Math.random() - 0.5) * 0.01, 0.012 + Math.random() * 0.012, 0, 60, 0.5, 1.8, 0x2a2a2a, 0);
    }
  }

  // Brazo de STOP extendido mientras esta parado
  const arm = bus.userData.stopArm;
  arm.rotation.y += ((parked ? Math.PI / 2 : 0) - arm.rotation.y) * 0.08;

  let doorWants = false;
  u.actors.forEach(a => {
    const o = a.obj;
    switch (a.state) {
      case 'wait':                                   // de pie junto a la marquesina
        actorIdle(o);
        if (--a.t <= 0) {
          if (parked) {
            a.state = 'toDoor';
            a.stage = 0;
          } else {
            a.state = 'wander';
            a.tx = (Math.random() - 0.5) * 3;
            a.tz = 0.55 + Math.random() * 0.25;
          }
        }
        break;
      case 'wander':                                 // sin autobus: pasea por la acera
        if (actorMove(a, a.tx, a.tz, 0.014)) {
          a.state = 'wait';
          a.t = 40 + Math.random() * 120;
          o.rotation.y = 0;
        }
        break;
      case 'toDoor':                                 // camina a la puerta y sube
        if (!parked) {
          a.state = 'wait';
          a.t = 60;
          break;
        }
        if (a.stage === 0) {
          if (actorMove(a, DOOR_X, 0.8, 0.02)) a.stage = 1;
        } else {
          doorWants = true;
          if (actorMove(a, DOOR_X, 1.0, 0.02)) {
            o.visible = false;
            a.state = 'inside';
            a.t = 40 + Math.random() * 90;
          }
        }
        break;
      case 'inside':                                 // dentro del autobus (invisible)
        if (--a.t <= 0) {
          placeActor(a, DOOR_X, 1.0, true);
          a.state = 'out';
          a.stage = 0;
          a.sinceExit = 0;
          a.ex = (Math.random() < 0.5 ? -1 : 1) * (1.7 + Math.random() * 0.8);
        }
        break;
      case 'out':                                    // baja y se aleja por la acera
        a.sinceExit++;
        if (a.sinceExit < 50) doorWants = true;
        if (a.stage === 0) {
          if (actorMove(a, DOOR_X, 0.7, 0.02)) a.stage = 1;
        } else if (actorMove(a, a.ex, 0.6, 0.02)) {
          a.state = 'fade';
          a.f = 1;
        }
        break;
      case 'fade':
        actorIdle(o);
        a.f -= 0.07;
        o.scale.setScalar(Math.max(a.f, 0.01));
        if (a.f <= 0) {
          o.visible = false;
          a.state = 'gone';
          a.t = 20 + Math.random() * 70;
        }
        break;
      case 'gone':
        if (--a.t <= 0) {
          placeActor(a, -0.7 + Math.random() * 1.4, 0.58 + Math.random() * 0.1, true);
          o.scale.setScalar(0.01);
          o.rotation.y = 0;
          a.state = 'appear';
          a.f = 0;
        }
        break;
      case 'appear':
        a.f += 0.07;
        o.scale.setScalar(Math.min(a.f, 1));
        if (a.f >= 1) {
          a.state = 'wait';
          a.t = 30 + Math.random() * 100;
        }
        break;
    }
  });

  // Puerta: se abre mientras alguien sube o acaba de bajar
  const door = bus.userData.door;
  door.scale.z += ((doorWants ? 0.12 : 1) - door.scale.z) * 0.15;
}

// ============================================================
// VALLAS PUBLICITARIAS
// ============================================================
function spawnBillboard(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const group = new THREE.Group();

  const poleGeo = new THREE.CylinderGeometry(0.08, 0.08, 4, 8);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x333333 });

  // Los dos postes en una sola malla (antes 2 llamadas)
  const poles = new THREE.Mesh(mergeParts([
    { geo: poleGeo, matrix: new THREE.Matrix4().makeTranslation(-0.8, 2, 0) },
    { geo: poleGeo, matrix: new THREE.Matrix4().makeTranslation(0.8, 2, 0) }
  ]), poleMat);
  group.add(poles);

  const boardGeo = new THREE.BoxGeometry(2.2, 1.2, 0.1);
  const boardColors = [0xff3366, 0x33ff66, 0x3366ff, 0xffff33, 0xff33ff];
  const boardMat = new THREE.MeshStandardMaterial({
    color: boardColors[Math.floor(Math.random() * boardColors.length)],
    emissive: 0x222222, emissiveIntensity: 0.3
  });
  const board = new THREE.Mesh(boardGeo, boardMat);
  board.position.set(0, 3.5, 0);
  board.castShadow = true;
  group.add(board);

  // Las 5 letras en una sola malla (antes 5 llamadas)
  const letterGeo = new THREE.BoxGeometry(0.25, 0.3, 0.02);
  const textMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const letters = new THREE.Mesh(mergeParts(
    [0, 1, 2, 3, 4].map(i => ({ geo: letterGeo, matrix: new THREE.Matrix4().makeTranslation(-0.7 + i * 0.35, 3.5, 0.06) }))
  ), textMat);
  group.add(letters);

  group.position.set(side * 7, -0.5, z);
  group.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  scene.add(group);
  billboards.push(group);
}

// ============================================================
// PASOS DE CEBRA
// ============================================================
function getCrosswalkTemplate() {
  if (getCrosswalkTemplate.cache) return getCrosswalkTemplate.cache;
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
  const B = createBatcher();
  const flat = { y: -0.48, rx: -Math.PI / 2, rz: Math.PI / 2 };
  B.add(new THREE.PlaneGeometry(0.5, 6), stripeMat, Object.assign({ x: 0 }, flat));          // banda central (como antes)
  for (let i = 0; i < 8; i++) B.add(new THREE.PlaneGeometry(0.3, 6), stripeMat, Object.assign({ x: -2.5 + i * 0.7 }, flat));
  getCrosswalkTemplate.cache = B.build();
  return getCrosswalkTemplate.cache;
}

function spawnCrosswalk(z) {
  const group = new THREE.Group();
  getCrosswalkTemplate().forEach(it => group.add(new THREE.Mesh(it.geo, it.mat)));   // una sola malla en vez de 16
  group.position.set(0, 0, z);
  scene.add(group);
  crosswalks.push(group);
}

// ============================================================
// EDIFICIOS
// ============================================================
// Texturas de fachada generadas por codigo (sin archivos externos): ventanas con marco, cristal y luces encendidas.
// Cada variante tiene mapa de color + mapa emisivo (las ventanas encendidas brillan de noche).
function getFacadeShared() {
  if (getFacadeShared.cache) return getFacadeShared.cache;
  const defs = [
    { wall: '#6a6a72', frame: '#4a4a52', glass: '#1d2733', lit: '#ffe9a0' },  // concreto
    { wall: '#8a5a44', frame: '#5a3a2a', glass: '#222a33', lit: '#ffd98a' },  // ladrillo
    { wall: '#4a5a72', frame: '#33425a', glass: '#16222f', lit: '#d8f0ff' },  // oficina azul
    { wall: '#9a9484', frame: '#6a6556', glass: '#243038', lit: '#fff0b0' },  // beige
    { wall: '#55555c', frame: '#3a3a40', glass: '#1a2530', lit: '#ffe0a0' },  // gris oscuro
    { wall: '#3a4a4a', frame: '#2a3636', glass: '#12202a', lit: '#c8ffe8' }   // verdoso
  ];
  const COLS = 4, ROWS = 8, CELL = 64;
  const W = COLS * CELL, H = ROWS * CELL;
  const maxAniso = (typeof renderer !== 'undefined' && renderer) ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;

  const mats = defs.map(def => {
    const cm = document.createElement('canvas');
    cm.width = W; cm.height = H;
    const ce = document.createElement('canvas');
    ce.width = W; ce.height = H;
    const x = cm.getContext('2d');
    const e = ce.getContext('2d');

    x.fillStyle = def.wall;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 300; i++) {   // grano sutil de pared
      x.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.05)';
      x.fillRect(Math.random() * W, Math.random() * H, 2 + Math.random() * 10, 1 + Math.random() * 3);
    }
    e.fillStyle = '#000000';
    e.fillRect(0, 0, W, H);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const px = c * CELL, py = r * CELL;
        x.fillStyle = def.frame;
        x.fillRect(px, py + CELL - 8, CELL, 8);             // losa entre plantas
        x.fillRect(px + 10, py + 10, CELL - 20, CELL - 22); // marco de la ventana
        const gx = px + 13, gy = py + 13, gw = CELL - 26, gh = CELL - 28;
        x.fillStyle = def.glass;
        x.fillRect(gx, gy, gw, gh);
        const sheen = x.createLinearGradient(gx, gy, gx + gw, gy + gh);
        sheen.addColorStop(0, 'rgba(255,255,255,0.18)');
        sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
        x.fillStyle = sheen;
        x.fillRect(gx, gy, gw, gh);
        if (Math.random() < 0.3) {                           // ventana encendida
          x.globalAlpha = 0.55;
          x.fillStyle = def.lit;
          x.fillRect(gx, gy, gw, gh);
          x.globalAlpha = 1;
          e.fillStyle = def.lit;
          e.fillRect(gx, gy, gw, gh);
        }
        x.fillStyle = def.frame;                             // travesano central
        x.fillRect(gx + gw / 2 - 1, gy, 2, gh);
        e.fillStyle = '#000000';
        e.fillRect(gx + gw / 2 - 1, gy, 2, gh);
      }
    }

    const map = new THREE.CanvasTexture(cm);
    const emi = new THREE.CanvasTexture(ce);
    [map, emi].forEach(t => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = maxAniso;
      setSRGB(t);
    });
    return new THREE.MeshStandardMaterial({
      map: map, emissiveMap: emi, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0,
      roughness: 0.85, metalness: 0.05
    });
  });

  getFacadeShared.cache = {
    mats: mats,
    roofMat: new THREE.MeshStandardMaterial({ color: 0x333338, roughness: 1 }),
    propMat: new THREE.MeshStandardMaterial({ color: 0x555560, roughness: 0.8 }),
    antennaLightMat: new THREE.MeshBasicMaterial({ color: 0xff2222 })
  };
  return getFacadeShared.cache;
}

// Reagrupa la caja para dibujarla en 2 llamadas en vez de 6: caras laterales (pared)
// en el grupo 0 y techo/suelo en el grupo 1. No toca vertices ni UVs, solo el indice.
// (Orden de caras de BoxGeometry: +x, -x, +y, -y, +z, -z; 6 indices por cara.)
function regroupFacadeBox(geo) {
  const idx = geo.index.array;
  const ni = new Uint16Array(36);
  [0, 1, 4, 5, 2, 3].forEach((f, k) => { for (let j = 0; j < 6; j++) ni[k * 6 + j] = idx[f * 6 + j]; });
  geo.setIndex(new THREE.BufferAttribute(ni, 1));
  geo.clearGroups();
  geo.addGroup(0, 24, 0);
  geo.addGroup(24, 12, 1);
  return geo;
}

// Ajusta los UV de la caja para que la textura encaje en numero entero de ventanas
function applyFacadeUV(geo, w, h, d) {
  const uv = geo.attributes.uv;
  const rows = Math.max(2, Math.round(h / 0.4));
  const colsX = Math.max(2, Math.round(d / 0.4));   // caras +X / -X
  const colsZ = Math.max(2, Math.round(w / 0.4));   // caras +Z / -Z
  const su = [colsX / 4, colsX / 4, 0, 0, colsZ / 4, colsZ / 4];
  const sv = rows / 8;
  const offV = Math.floor(Math.random() * 8) / 8;
  for (let f = 0; f < 6; f++) {
    if (su[f] === 0) continue;                       // techo / suelo sin ventanas
    const offU = Math.floor(Math.random() * 4) / 4;
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * su[f] + offU, uv.getY(idx) * sv + offV);
    }
  }
  uv.needsUpdate = true;
}

// Edificios en dos filas: fila delantera (junto a la calle) y fila trasera mas alta (skyline).
// spawnBuilding(z) sigue funcionando como antes; row y side son opcionales. Devuelve el edificio.
function makeBuilding(z, row, side) {
  row = row || 'front';
  if (!side) side = Math.random() < 0.5 ? -1 : 1;
  const back = row === 'back';

  const width = back ? 2 + Math.random() * 2 : 1.8 + Math.random() * 1.4;
  const depth = back ? 2.5 + Math.random() * 2 : 2 + Math.random() * 1.6;
  const height = back ? 9 + Math.random() * 10 : 4 + Math.random() * 8;
  const innerX = back ? 14.5 + Math.random() * 2.5 : 10.2;   // cara interior (hacia la carretera)

  const shared = getFacadeShared();
  const wall = shared.mats[Math.floor(Math.random() * shared.mats.length)];

  const buildingGeo = new THREE.BoxGeometry(width, height, depth);
  applyFacadeUV(buildingGeo, width, height, depth);
  regroupFacadeBox(buildingGeo);   // 2 llamadas (paredes + techo/suelo) en vez de 6
  // Orden de caras de BoxGeometry: +x, -x, +y (techo), -y, +z, -z
  const building = new THREE.Mesh(buildingGeo, [wall, shared.roofMat]);
  building.position.set(side * (innerX + width / 2), -0.5 + height / 2, z);
  building.castShadow = false;       // con la luz casi cenital sus sombras no llegan a la calle
  building.receiveShadow = true;
  building.userData.row = row;
  building.userData.side = side;
  building.userData.d = depth;
  building.userData.biome = 'city';

  // Detalles de azotea: aire acondicionado (fila delantera) y antena con luz roja en los
  // edificios altos. v3.17: ya no son mallas hijas (1-2 llamadas por edificio); se guardan
  // los datos y syncBuildingProps los dibuja instanciados (3 llamadas en total).
  if (!back && Math.random() < 0.7) {
    building.userData.propAC = {
      w: 0.35 + Math.random() * 0.25, d: 0.35 + Math.random() * 0.25,
      x: (Math.random() - 0.5) * width * 0.5, y: height / 2 + 0.1, z: (Math.random() - 0.5) * depth * 0.5
    };
  }
  if (height > 7 && Math.random() < 0.6) building.userData.propAntenna = height / 2;

  return building;
}

// Llena la calle con dos filas de edificios a cada lado (se llama desde populateWorld)
function spawnBuildingRows() {
  [-1, 1].forEach(side => {
    let z = -96 + Math.random() * 3;
    while (z < 2) {
      const b = spawnBuilding(z, 'front', side);
      z += b.userData.d + 1.2 + Math.random() * 2.3;
    }
    z = -96 + Math.random() * 6;
    while (z < 2) {
      const b = spawnBuilding(z, 'back', side);
      z += b.userData.d + 1.5 + Math.random() * 4;
    }
  });
}

// Azoteas instanciadas (v3.17): aires acondicionados, mastiles de antena y luces rojas de
// todos los edificios de ciudad en 3 llamadas. Los edificios de lote (biomas) no llevan
// estos datos y se saltan. syncBuildingProps corre cada fotograma desde syncInstancedWorld.
let buildingPropInstances = null;
const _propM = new THREE.Matrix4(), _propQ = new THREE.Quaternion(), _propP = new THREE.Vector3(), _propS = new THREE.Vector3();
function getBuildingPropInstances() {
  if (buildingPropInstances) return buildingPropInstances;
  const shared = getFacadeShared();
  const MAX = 96;   // mas que el numero de edificios en las dos filas
  const mk = (geo, mat) => {
    const m = new THREE.InstancedMesh(geo, mat, MAX);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;   // las instancias cubren toda la calle
    m.count = 0;
    scene.add(m);
    return m;
  };
  buildingPropInstances = {
    ac: mk(new THREE.BoxGeometry(1, 0.2, 1), shared.propMat),
    mast: mk(new THREE.CylinderGeometry(0.015, 0.015, 1.2, 5), shared.propMat),
    tip: mk(new THREE.SphereGeometry(0.05, 6, 6), shared.antennaLightMat)
  };
  return buildingPropInstances;
}
function syncBuildingProps() {
  if (!buildingPropInstances && !buildings.length) return;
  const I = getBuildingPropInstances();
  let na = 0, nm = 0;
  buildings.forEach(b => {
    const u = b.userData;
    if (u.propAC && na < 96) {
      _propP.set(b.position.x + u.propAC.x, b.position.y + u.propAC.y, b.position.z + u.propAC.z);
      _propS.set(u.propAC.w, 1, u.propAC.d);
      _propM.compose(_propP, _propQ, _propS);
      I.ac.setMatrixAt(na++, _propM);
    }
    if (u.propAntenna !== undefined && nm < 96) {
      _propS.set(1, 1, 1);
      _propP.set(b.position.x, b.position.y + u.propAntenna + 0.6, b.position.z);
      _propM.compose(_propP, _propQ, _propS);
      I.mast.setMatrixAt(nm, _propM);
      _propP.y += 0.6;
      _propM.compose(_propP, _propQ, _propS);
      I.tip.setMatrixAt(nm, _propM);
      nm++;
    }
  });
  I.ac.count = na; I.mast.count = nm; I.tip.count = nm;
  I.ac.instanceMatrix.needsUpdate = true;
  I.mast.instanceMatrix.needsUpdate = true;
  I.tip.instanceMatrix.needsUpdate = true;
}

// ============================================================
// SEMÁFOROS
// ============================================================
// ============================================================
// SEMAFOROS INSTANCIADOS
// Antes: 6 llamadas por semaforo (poste, brazo, caja y 3 luces sueltas, con geometrias
// y materiales nuevos en cada spawn). Ahora: un InstancedMesh por pieza (4 en total);
// las 3 luces comparten un InstancedMesh con color por instancia (la activa en su
// color, las demas en gris apagado). La luz activa es fija por semaforo (no cicla).
// Los grupos logicos se conservan: syncTrafficLights escribe las matrices desde ellos.
let lightInstances = null;
const _lightM1 = new THREE.Matrix4();
const _lightCol = new THREE.Color();
function getLightInstances() {
  if (lightInstances) return lightInstances;
  const MAX = 8;
  const mk = (geo, mat, count) => {
    const m = new THREE.InstancedMesh(geo, mat, count);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
    return m;
  };
  lightInstances = {
    pole: mk(new THREE.CylinderGeometry(0.05, 0.05, 3, 8), new THREE.MeshStandardMaterial({ color: 0x333333 }), MAX),
    arm: mk(new THREE.BoxGeometry(1.5, 0.08, 0.08), new THREE.MeshStandardMaterial({ color: 0x333333 }), MAX),
    box: mk(new THREE.BoxGeometry(0.2, 0.5, 0.15), new THREE.MeshStandardMaterial({ color: 0x111111 }), MAX),
    spheres: mk(new THREE.SphereGeometry(0.06, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX * 3)
  };
  return lightInstances;
}
function syncTrafficLights() {
  if (!lightInstances && !trafficLights.length) return;
  const I = getLightInstances();
  const n = Math.min(trafficLights.length, 8);
  const colors = [0xff0000, 0xffff00, 0x00ff00];
  for (let i = 0; i < n; i++) {
    const t = trafficLights[i];
    const ax = t.position.x > 0 ? -1 : 1;   // brazo/caja/luces van hacia la carretera
    const put = (mesh, slot, x, y, z) => {
      if (!t.visible) _lightM1.makeScale(0, 0, 0);
      else { _lightM1.identity(); _lightM1.setPosition(t.position.x + x, t.position.y + y, t.position.z + z); }
      mesh.setMatrixAt(slot, _lightM1);
    };
    put(I.pole, i, 0, 1.5, 0);
    put(I.arm, i, ax * 0.75, 3, 0);
    put(I.box, i, ax * 1.5, 3, 0);
    for (let j = 0; j < 3; j++) {
      put(I.spheres, i * 3 + j, ax * 1.5, 3 + 0.15 - j * 0.15, 0.08);
      _lightCol.setHex(j === t.userData.activeIndex ? colors[j] : 0x222222);
      I.spheres.setColorAt(i * 3 + j, _lightCol);
    }
  }
  I.pole.count = n; I.arm.count = n; I.box.count = n; I.spheres.count = n * 3;
  I.pole.instanceMatrix.needsUpdate = true;
  I.arm.instanceMatrix.needsUpdate = true;
  I.box.instanceMatrix.needsUpdate = true;
  I.spheres.instanceMatrix.needsUpdate = true;
  if (I.spheres.instanceColor) I.spheres.instanceColor.needsUpdate = true;
}

function spawnTrafficLight(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const group = new THREE.Group();
  group.userData.activeIndex = Math.floor(Math.random() * 3);   // luz activa fija (no cicla)
  group.position.set(side * 3.4, -0.5, z);
  scene.add(group);
  trafficLights.push(group);
  getLightInstances();   // crea los InstancedMesh al primer uso
}

// Escribe las matrices de los meshes instanciados (farolas, semaforos) desde los
// grupos logicos. Se llama en cada fotograma antes de dibujar (ver animate).
function syncInstancedWorld() {
  syncStreetLamps();
  syncTrafficLights();
  syncClouds();
  syncBuildingProps();
}

// ============================================================
// COCHE v2: carrocería con perfil, cristales, ruedas con llanta que giran,
// faros delanteros y luces traseras. Firma intacta: createCar(color, isTruck, hasRamp)
// Convención: los coches avanzan hacia -Z (frente = -Z); la cámara ve la parte trasera (+Z).
// En los camiones la cabina ya estaba en +Z y se respeta (cabina = frente del camión).
// ============================================================

// ============================================================
// RENDIMIENTO: fusionar piezas estaticas en una sola malla por material
// (cada pieza suelta es una llamada de dibujo; fusionadas bajan de ~50 a ~25 por coche)
// ============================================================
function mergeParts(parts) {
  let n = 0, ni = 0;
  parts.forEach(p => {
    const c = p.geo.attributes.position.count;
    n += c;
    ni += p.geo.index ? p.geo.index.count : c;
  });
  const hasColor = parts.some(p => p.color);
  const hasUV = parts.every(p => p.geo.attributes.uv);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const col = hasColor ? new Float32Array(n * 3) : null;
  const uvs = hasUV ? new Float32Array(n * 2) : null;
  const idx = n < 65535 ? new Uint16Array(ni) : new Uint32Array(ni);   // 16 bits si cabe (compatible con cualquier WebGL)
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let o = 0, oi = 0;
  parts.forEach(p => {
    const g = p.geo, pa = g.attributes.position, na = g.attributes.normal, ua = g.attributes.uv;
    nm.getNormalMatrix(p.matrix);
    for (let i = 0; i < pa.count; i++) {
      const k = (o + i) * 3;
      v.fromBufferAttribute(pa, i).applyMatrix4(p.matrix);
      pos[k] = v.x; pos[k + 1] = v.y; pos[k + 2] = v.z;
      v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      nor[k] = v.x; nor[k + 1] = v.y; nor[k + 2] = v.z;
      if (col) {
        const c = p.color || { r: 1, g: 1, b: 1 };
        col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
      }
      if (uvs) {
        uvs[(o + i) * 2] = ua.getX(i);
        uvs[(o + i) * 2 + 1] = ua.getY(i);
      }
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[oi++] = g.index.getX(k) + o;
    else for (let i = 0; i < pa.count; i++) idx[oi++] = o + i;
    o += pa.count;
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uvs) out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.userData.owned = true;
  return out;
}

// Acumula piezas (geometria + material + transformacion) y las agrupa por material y etiqueta.
// add(geo, mat, { x, y, z, rx, ry, rz, sx, sy, sz, color, tag }) ; mat puede ser un material o un nombre de ranura ('paint', 'accent')
function createBatcher() {
  const buckets = new Map();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  return {
    add(geo, mat, o) {
      o = o || {};
      e.set(o.rx || 0, o.ry || 0, o.rz || 0);
      q.setFromEuler(e);
      p.set(o.x || 0, o.y || 0, o.z || 0);
      s.set(o.sx === undefined ? 1 : o.sx, o.sy === undefined ? 1 : o.sy, o.sz === undefined ? 1 : o.sz);
      m.compose(p, q, s);
      const tag = o.tag || '';
      const key = tag + '#' + (typeof mat === 'string' ? mat : mat.uuid);
      let b = buckets.get(key);
      if (!b) {
        b = { mat: mat, tag: tag, parts: [] };
        buckets.set(key, b);
      }
      b.parts.push({ geo: geo, matrix: m.clone(), color: o.color });
    },
    build() {
      const out = [];
      buckets.forEach(b => out.push({ geo: mergeParts(b.parts), mat: b.mat, tag: b.tag }));
      return out;
    }
  };
}

// Recursos compartidos (geometrías y materiales) para no crear objetos nuevos por cada coche
function getCarShared() {
  if (getCarShared.cache) return getCarShared.cache;
  const blurTex = makeWheelBlurTexture();
  const c = {
    blurGeo: new THREE.CircleGeometry(0.1, 16),
    blurMat: new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    tireGeo: new THREE.CylinderGeometry(0.13, 0.13, 0.12, 14),
    rimGeo: new THREE.CylinderGeometry(0.075, 0.075, 0.125, 10),
    spokeAGeo: new THREE.BoxGeometry(0.13, 0.15, 0.022),
    spokeBGeo: new THREE.BoxGeometry(0.13, 0.022, 0.15),
    lampGeo: new THREE.BoxGeometry(0.13, 0.055, 0.03),
    tailGeo: new THREE.BoxGeometry(0.14, 0.055, 0.03),
    tailBarGeo: new THREE.BoxGeometry(0.24, 0.02, 0.02),
    plateGeo: new THREE.BoxGeometry(0.17, 0.055, 0.01),
    bumperGeo: new THREE.BoxGeometry(0.62, 0.045, 0.03),
    mirrorGeo: new THREE.BoxGeometry(0.05, 0.035, 0.035),
    windshieldGeo: new THREE.BoxGeometry(0.4, 0.13, 0.01),
    sideGlassGeo: new THREE.BoxGeometry(0.01, 0.12, 0.3),
    beamGeo: new THREE.ConeGeometry(0.26, 2.2, 14, 1, true),
    tireMat: new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 }),
    rimMat: new THREE.MeshStandardMaterial({ color: 0xc0c4c8, metalness: 0.7, roughness: 0.3 }),
    spokeMat: new THREE.MeshStandardMaterial({ color: 0x555a60, metalness: 0.5, roughness: 0.5 }),
    glassMat: new THREE.MeshStandardMaterial({ color: 0x14202e, metalness: 0.6, roughness: 0.2 }),
    darkMat: new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 }),
    plateMat: new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.6 }),
    cargoMat: new THREE.MeshStandardMaterial({ color: 0xc9cdd2, roughness: 0.7 }),
    headMat: new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xffee99, emissiveIntensity: 1.2 }),
    tailMat: new THREE.MeshStandardMaterial({ color: 0xaa0000, emissive: 0xff0000, emissiveIntensity: 1.2 }),
    beamMat: new THREE.MeshBasicMaterial({
      color: 0xfff2b0, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    })
  };
  // Cubo de rueda (llanta + 2 radios, color por vertice) y disco borroso (2 caras): una malla cada uno
  const I = new THREE.Matrix4();
  const rotZ = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
  c.wheelGeo = mergeParts([
    { geo: c.tireGeo, matrix: rotZ, color: new THREE.Color(0x111111) },
    { geo: c.rimGeo, matrix: rotZ, color: new THREE.Color(0xc0c4c8) },
    { geo: c.spokeAGeo, matrix: I, color: new THREE.Color(0x555a60) },
    { geo: c.spokeBGeo, matrix: I, color: new THREE.Color(0x555a60) }
  ]);
  c.wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.6 });
  const discMatrix = (sd) => new THREE.Matrix4().compose(
    new THREE.Vector3(sd * 0.0645, 0, 0),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, sd * Math.PI / 2, 0)),
    new THREE.Vector3(1, 1, 1));
  c.blur2Geo = mergeParts([{ geo: c.blurGeo, matrix: discMatrix(-1) }, { geo: c.blurGeo, matrix: discMatrix(1) }]);
  // Camion con rampa (naranja emisivo, muy visible) y piezas de carga
  c.rampPaintMat = new THREE.MeshStandardMaterial({ color: 0xff6600, emissive: 0xff3300, emissiveIntensity: 0.5 });
  c.rampCabMat = new THREE.MeshStandardMaterial({ color: 0xcc4400, emissive: 0x661100, emissiveIntensity: 0.3 });
  c.rampSurfaceMat = new THREE.MeshStandardMaterial({ color: 0xffaa00, emissive: 0x553300, emissiveIntensity: 0.3 });
  c.rampStripeMat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
  c.woodMat = new THREE.MeshStandardMaterial({ color: 0x9c7a4a, roughness: 0.9 });
  c.paintCache = {};
  c.accentCache = {};
  getCarShared.cache = c;
  return c;
}

// Extruye un perfil lateral [[x, y], ...] (x+ = frente) a lo ancho del coche, con bordes redondeados
function extrudeProfile(points, width, bevel) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  const depth = width - bevel * 2;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    steps: 1
  });
  geo.rotateY(Math.PI / 2);        // x del perfil -> -z del coche, extrusión -> ancho (x)
  geo.translate(-depth / 2, 0, 0); // centrar a lo ancho
  return geo;
}

// Rueda: una malla (neumatico + llanta + radios) y un disco borroso que aparece a alta velocidad
function addWheel(group, x, z, scale, shared, wheels) {
  const pivot = new THREE.Group();
  const wheel = new THREE.Mesh(shared.wheelGeo, shared.wheelMat);    // children[0]
  wheel.castShadow = true;
  pivot.add(wheel);
  const blur = new THREE.Mesh(shared.blur2Geo, shared.blurMat);      // children[1]: se muestra a alta velocidad
  blur.visible = false;
  pivot.add(blur);
  pivot.scale.setScalar(scale);
  pivot.position.set(x, 0.13 * scale, z);
  group.add(pivot);
  wheels.push(pivot);
}

// ------------------------------------------------------------
// Catalogo de modelos. Cada modelo se construye UNA vez como plantilla (mallas fusionadas) y se reutiliza.
// Convencion: frente = -Z. Perfiles [x, y] con x+ = frente (ver extrudeProfile).
// ------------------------------------------------------------
function getCarModels() {
  if (getCarModels.cache) return getCarModels.cache;
  const PI = Math.PI;
  const M = {};

  // ---- Turismos de perfil extruido ----
  M.sedan = {
    hl: 0.5, W: 0.6, roofY: 0.5325, hoodY: 0.285,
    body: [[-0.48, 0.08], [0.48, 0.08], [0.48, 0.24], [0.42, 0.28], [0.2, 0.29], [-0.34, 0.29], [-0.44, 0.28], [-0.48, 0.24]], bodyW: 0.6,
    cab: [[0.2, 0.3], [0.07, 0.5], [-0.2, 0.5], [-0.34, 0.3]], cabW: 0.5,
    roof: { w: 0.5, l: 0.3, y: 0.52, z: 0.065 },
    lampX: 0.2, lampY: 0.18, tailY: 0.18, tailBar: true, bumperY: 0.085, bumperW: 0.62, plateY: 0.135,
    mirror: { x: 0.29, y: 0.34, z: -0.1 },
    wheels: { x: 0.31, zs: [-0.33, 0.33], scale: 1 }, shadow: [0.9, 1.35]
  };
  M.hatch = {
    hl: 0.45, W: 0.58, roofY: 0.5425, hoodY: 0.285,
    body: [[-0.43, 0.08], [0.43, 0.08], [0.43, 0.24], [0.38, 0.28], [0.18, 0.29], [-0.43, 0.29]], bodyW: 0.58,
    cab: [[0.18, 0.3], [0.06, 0.52], [-0.3, 0.52], [-0.43, 0.34]], cabW: 0.5,
    roof: { w: 0.5, l: 0.36, y: 0.54, z: 0.12 },
    lampX: 0.19, lampY: 0.18, tailY: 0.21, tailBar: false, bumperY: 0.085, bumperW: 0.6, plateY: 0.15,
    mirror: { x: 0.28, y: 0.34, z: -0.08 },
    wheels: { x: 0.3, zs: [-0.29, 0.29], scale: 1 }, shadow: [0.85, 1.25]
  };
  M.suv = {
    hl: 0.525, W: 0.66, roofY: 0.6125, hoodY: 0.34,
    body: [[-0.5, 0.1], [0.5, 0.1], [0.5, 0.28], [0.46, 0.33], [0.26, 0.34], [-0.5, 0.34]], bodyW: 0.66,
    cab: [[0.24, 0.35], [0.15, 0.6], [-0.42, 0.6], [-0.5, 0.36]], cabW: 0.58,
    roof: { w: 0.58, l: 0.57, y: 0.62, z: 0.135 },
    lampX: 0.22, lampY: 0.22, tailY: 0.22, tailBar: true, bumperY: 0.12, bumperW: 0.68, plateY: 0.19,
    mirror: { x: 0.34, y: 0.42, z: -0.12 },
    extras(B, s) {      // barras del techo
      [-1, 1].forEach(sd => B.add(new THREE.BoxGeometry(0.03, 0.02, 0.5), s.darkMat, { x: sd * 0.26, y: 0.645, z: 0.135 }));
    },
    wheels: { x: 0.35, zs: [-0.34, 0.34], scale: 1.12 }, shadow: [0.98, 1.4]
  };
  M.sport = {
    hl: 0.5, W: 0.64, roofY: 0.44, hoodY: 0.245,
    body: [[-0.48, 0.07], [0.48, 0.07], [0.48, 0.15], [0.4, 0.21], [0.12, 0.25], [-0.38, 0.26], [-0.48, 0.2]], bodyW: 0.64,
    cab: [[0.14, 0.26], [0.02, 0.42], [-0.2, 0.42], [-0.4, 0.27]], cabW: 0.5,
    roof: { w: 0.46, l: 0.22, y: 0.43, z: 0.09 },
    lampX: 0.22, lampY: 0.13, tailY: 0.16, tailBar: true, bumperY: 0.07, bumperW: 0.66, plateY: 0.12,
    mirror: { x: 0.31, y: 0.3, z: -0.05 },
    extras(B, s) {      // alerón
      B.add(new THREE.BoxGeometry(0.62, 0.02, 0.13), 'paint', { y: 0.36, z: 0.45 });
      [-1, 1].forEach(sd => B.add(new THREE.BoxGeometry(0.03, 0.1, 0.03), s.darkMat, { x: sd * 0.22, y: 0.31, z: 0.45 }));
    },
    wheels: { x: 0.33, zs: [-0.34, 0.34], scale: 1.05 }, shadow: [0.92, 1.35]
  };

  // ---- Camioneta (pickup), con y sin carga ----
  const pickupBuild = (B, s) => {
    B.add(extrudeProfile([[-0.67, 0.1], [0.67, 0.1], [0.67, 0.26], [0.6, 0.3], [0.32, 0.31], [-0.67, 0.31]], 0.62, 0.02), 'paint');
    B.add(extrudeProfile([[0.32, 0.32], [0.22, 0.54], [0.02, 0.54], [-0.02, 0.32]], 0.54, 0.01), s.glassMat);
    B.add(new THREE.BoxGeometry(0.54, 0.025, 0.2), 'paint', { y: 0.56, z: -0.12 });
    [-1, 1].forEach(sd => B.add(new THREE.BoxGeometry(0.03, 0.11, 0.66), 'paint', { x: sd * 0.295, y: 0.365, z: 0.345 }));
    B.add(new THREE.BoxGeometry(0.56, 0.11, 0.03), 'paint', { y: 0.365, z: 0.025 });
    B.add(new THREE.BoxGeometry(0.56, 0.11, 0.03), 'paint', { y: 0.365, z: 0.665 });      // trampilla
    B.add(new THREE.BoxGeometry(0.56, 0.01, 0.62), s.darkMat, { y: 0.335, z: 0.345 });    // suelo de la caja
  };
  M.pickup = {
    hl: 0.675, W: 0.62, roofY: 0.5725, hoodY: 0.31, custom: pickupBuild,
    lampX: 0.2, lampY: 0.2, tailY: 0.2, tailBar: false, bumperY: 0.09, bumperW: 0.64, plateY: 0.3,
    mirror: { x: 0.31, y: 0.43, z: -0.22 },
    wheels: { x: 0.33, zs: [-0.42, 0.4], scale: 1.05 }, shadow: [0.92, 1.8]
  };
  M.pickupLoad = Object.assign({}, M.pickup, {
    custom(B, s) {
      pickupBuild(B, s);
      B.add(new THREE.BoxGeometry(0.34, 0.18, 0.3), 'accent', { y: 0.43, z: 0.26 });
      B.add(new THREE.BoxGeometry(0.2, 0.12, 0.18), 'accent', { x: 0.1, y: 0.4, z: 0.55 });
      B.add(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 10), s.darkMat, { x: -0.15, y: 0.42, z: 0.55 });
    }
  });

  // ---- Furgoneta ----
  M.van = {
    hl: 0.575, W: 0.62, roofY: 0.675, hoodY: 0.38,
    custom(B, s) {
      B.add(extrudeProfile([[-0.57, 0.1], [0.57, 0.1], [0.57, 0.3], [0.5, 0.38], [0.4, 0.66], [-0.55, 0.66], [-0.57, 0.3]], 0.62, 0.02), 'paint');
      B.add(extrudeProfile([[0.506, 0.385], [0.406, 0.655], [0.39, 0.655], [0.49, 0.385]], 0.5, 0.005), s.glassMat);   // parabrisas
      [-1, 1].forEach(sd => {
        B.add(new THREE.BoxGeometry(0.012, 0.16, 0.3), s.glassMat, { x: sd * 0.312, y: 0.5, z: -0.36 });                // ventanillas
        B.add(new THREE.BoxGeometry(0.006, 0.07, 0.9), 'accent', { x: sd * 0.3125, y: 0.3, z: 0.1 });                  // franja
        B.add(new THREE.BoxGeometry(0.17, 0.14, 0.012), s.glassMat, { x: sd * 0.12, y: 0.5, z: 0.577 });                // ventanas traseras
      });
    },
    lampX: 0.21, lampY: 0.24, tailY: 0.24, tailBar: false, bumperY: 0.12, bumperW: 0.64, plateY: 0.2,
    mirror: { x: 0.34, y: 0.5, z: -0.4 },
    wheels: { x: 0.32, zs: [-0.38, 0.38], scale: 1 }, shadow: [0.92, 1.55]
  };

  // ---- Camiones (cabina delante, -Z; carga detras, +Z). Los de rampa son naranjas y llevan la rampa atras ----
  const truckBase = {
    hl: 0.9, W: 0.6, roofY: 0.525, hoodY: 0.3,
    headZ: 0.905, tailZ: 0.905, bumperZ: 0.915, plateZ: 0.925,
    lampX: 0.2, tailX: 0.22, lampY: 0.19, tailY: 0.2, bumperY: 0.085, bumperW: 0.62, plateY: 0.15,
    noBeams: true, wheels: { x: 0.35, zs: [-0.6, 0.5, 0.78], scale: 1.1 }, shadow: [0.95, 2.2]
  };
  const cabBuild = (B, s, cabMat) => {
    B.add(new THREE.BoxGeometry(0.6, 0.3, 1.8), 'paint', { y: 0.15 });
    B.add(new THREE.BoxGeometry(0.5, 0.25, 0.6), cabMat, { y: 0.4, z: -0.5 });
    B.add(s.windshieldGeo, s.glassMat, { y: 0.42, z: -0.805 });
    [-1, 1].forEach(sd => B.add(s.sideGlassGeo, s.glassMat, { x: sd * 0.255, y: 0.42, z: -0.5 }));
  };
  M.truckBox = Object.assign({}, truckBase, {
    custom(B, s) {
      cabBuild(B, s, 'paint');
      B.add(new THREE.BoxGeometry(0.6, 0.34, 1.0), 'accent', { y: 0.47, z: 0.4 });
      B.add(new THREE.BoxGeometry(0.612, 0.035, 0.98), s.darkMat, { y: 0.5, z: 0.4 });         // franja del contenedor
      B.add(new THREE.BoxGeometry(0.006, 0.3, 0.012), s.darkMat, { y: 0.47, z: 0.905 });       // juntas de las puertas traseras
    }
  });
  M.truckTanker = Object.assign({}, truckBase, {
    custom(B, s) {
      cabBuild(B, s, 'paint');
      B.add(new THREE.BoxGeometry(0.5, 0.05, 1.0), s.darkMat, { y: 0.325, z: 0.4 });           // bastidor
      const tank = new THREE.CylinderGeometry(0.27, 0.27, 1.0, 18);
      B.add(tank, 'accent', { y: 0.6, z: 0.4, rx: Math.PI / 2 });
      [0.15, 0.65].forEach(zz => B.add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10), s.darkMat, { y: 0.88, z: zz }));
      B.add(new THREE.BoxGeometry(0.02, 0.4, 0.02), s.darkMat, { x: 0.2, y: 0.55, z: 0.91 });  // escalera trasera
    }
  });
  M.truckFlat = Object.assign({}, truckBase, {
    custom(B, s) {
      cabBuild(B, s, 'paint');
      B.add(new THREE.BoxGeometry(0.6, 0.05, 1.0), s.darkMat, { y: 0.325, z: 0.4 });
      B.add(new THREE.BoxGeometry(0.5, 0.26, 0.3), 'accent', { y: 0.48, z: 0.12 });
      B.add(new THREE.BoxGeometry(0.5, 0.2, 0.32), s.woodMat, { y: 0.45, z: 0.5 });
      B.add(new THREE.BoxGeometry(0.4, 0.14, 0.2), 'accent', { x: 0.05, y: 0.62, z: 0.5 });
      B.add(new THREE.BoxGeometry(0.52, 0.015, 0.02), s.darkMat, { y: 0.52, z: 0.3 });         // correa
    }
  });
  M.truckRamp = Object.assign({}, truckBase, {
    custom(B, s) {
      cabBuild(B, s, s.rampCabMat);
      // rampa trasera: cuña que sube desde el suelo hasta la altura de la caja
      B.add(extrudeProfile([[-0.88, 0], [-0.88, 0.3], [-1.55, 0]], 0.56, 0.01), s.rampSurfaceMat);
      for (let i = 0; i < 4; i++) {
        const t = (i + 0.7) / 4.4;
        B.add(new THREE.BoxGeometry(0.5, 0.012, 0.05), s.rampStripeMat, { y: 0.3 * (1 - t) + 0.012, z: 0.88 + 0.67 * t, rx: Math.atan2(0.3, 0.67) });
      }
    },
    noTail: true, shadow: [0.95, 3.0, 0.3]
  });

  getCarModels.cache = M;
  return M;
}

// Piezas comunes: parachoques, matricula, faros, luces traseras y haces de luz (solo de noche)
function addCarEnds(B, s, M) {
  const hl = M.hl;
  const hz = M.headZ !== undefined ? M.headZ : hl - 0.005;
  const tz = M.tailZ !== undefined ? M.tailZ : hl - 0.005;
  const bz = M.bumperZ !== undefined ? M.bumperZ : hl + 0.005;
  const pz = M.plateZ !== undefined ? M.plateZ : hl + 0.008;
  const tx = M.tailX !== undefined ? M.tailX : M.lampX;
  B.add(s.bumperGeo, s.darkMat, { y: M.bumperY, z: -bz, sx: M.bumperW / 0.62 });
  if (!M.noTail) B.add(s.bumperGeo, s.darkMat, { y: M.bumperY, z: bz, sx: M.bumperW / 0.62 });
  if (!M.noTail) B.add(s.plateGeo, s.plateMat, { y: M.plateY, z: pz });
  [-1, 1].forEach(sd => {
    B.add(s.lampGeo, s.headMat, { x: sd * M.lampX, y: M.lampY, z: -hz, tag: 'headlamp' });
    if (!M.noTail) B.add(s.tailGeo, s.tailMat, { x: sd * tx, y: M.tailY, z: tz });
    if (!M.noBeams) B.add(s.beamGeo, s.beamMat, { x: sd * M.lampX, y: M.lampY, z: -hl - 1.1, rx: Math.PI / 2, tag: 'beam' });
  });
  if (M.tailBar) B.add(s.tailBarGeo, s.tailMat, { y: M.tailY, z: tz });
  if (M.mirror) [-1, 1].forEach(sd => B.add(s.mirrorGeo, 'paint', { x: sd * M.mirror.x, y: M.mirror.y, z: M.mirror.z }));
}

function getCarTemplate(key) {
  const cache = getCarTemplate.cache || (getCarTemplate.cache = {});
  if (cache[key]) return cache[key];
  const s = getCarShared();
  const M = getCarModels()[key];
  const B = createBatcher();
  if (M.custom) {
    M.custom(B, s);
  } else {
    B.add(extrudeProfile(M.body, M.bodyW, 0.02), 'paint');
    B.add(extrudeProfile(M.cab, M.cabW, 0.01), s.glassMat);
    B.add(new THREE.BoxGeometry(M.roof.w, 0.025, M.roof.l), 'paint', { y: M.roof.y, z: M.roof.z });
    if (M.extras) M.extras(B, s);
  }
  addCarEnds(B, s, M);
  const casts = (m) => m === 'paint' || m === 'accent' || m === s.glassMat || m === s.darkMat;
  const items = B.build();
  items.forEach(it => { it.shadow = casts(it.mat); });
  cache[key] = { items: items, model: M };
  return cache[key];
}

function getPaintMat(hex) {
  const cache = getCarShared().paintCache;
  return cache[hex] || (cache[hex] = new THREE.MeshStandardMaterial({ color: hex, metalness: 0.45, roughness: 0.35 }));
}

function getAccentMat(hex) {
  const cache = getCarShared().accentCache;
  return cache[hex] || (cache[hex] = new THREE.MeshStandardMaterial({ color: hex, metalness: 0.2, roughness: 0.6 }));
}

// createCar(color, isTruck, hasRamp [, model, opts]). Firma original intacta; model y opts son opcionales.
// model: sedan | hatch | suv | sport | pickup | pickupLoad | van | truckBox | truckTanker | truckFlat
// opts: { accent: color de la carga/franja, noHeadlamps: true (la policia pone los suyos) }
function createCar(color, isTruck = false, hasRamp = false, model, opts) {
  opts = opts || {};
  const group = new THREE.Group();
  const shared = getCarShared();
  const key = isTruck ? (hasRamp ? 'truckRamp' : (model || 'truckBox')) : (model || 'sedan');
  const T = getCarTemplate(key);
  const M = T.model;
  const slots = {
    paint: key === 'truckRamp' ? shared.rampPaintMat : getPaintMat(color),
    accent: getAccentMat(opts.accent !== undefined ? opts.accent : 0xc9cdd2)
  };
  const wheels = [];
  const beams = [];

  T.items.forEach(it => {
    if (it.tag === 'headlamp' && opts.noHeadlamps) return;
    const mesh = new THREE.Mesh(it.geo, typeof it.mat === 'string' ? slots[it.mat] : it.mat);
    mesh.castShadow = it.shadow;
    if (it.tag === 'beam') {
      mesh.visible = false;
      beams.push(mesh);
    }
    group.add(mesh);
  });

  M.wheels.zs.forEach(zz => {
    addWheel(group, -M.wheels.x, zz, M.wheels.scale, shared, wheels);
    addWheel(group, M.wheels.x, zz, M.wheels.scale, shared, wheels);
  });

  addContactShadow(group, M.shadow[0], M.shadow[1]);
  if (M.shadow[2]) group.userData.blob.position.z = M.shadow[2];

  group.userData.wheels = wheels;
  group.userData.beams = beams;
  group.userData.hl = M.hl;
  group.userData.W = M.W;
  group.userData.roofY = M.roofY;
  group.userData.hoodY = M.hoodY;
  return group;
}

// ============================================================
// MODELOS GLB REALES (Kenney Car Kit 3.1, CC0 — ver models/cars/LICENSE-Kenney-Car-Kit.txt)
// Auto del jugador y trafico con modelos 3D reales en vez de geometria procedural.
// Si la carga falla (sin conexion, archivo ausente), el juego sigue con los coches
// procedurales de siempre: nada se rompe.
// Convencion del juego: frente = -Z. Los modelos Kenney miran hacia +Z (las ruedas
// delanteras estan en +Z), asi que el grupo interno gira 180 grados y el modelo se
// normaliza a ~1 m de largo apoyado en el asfalto (y=0 local).
// ============================================================
const GLB_CAR_FILES = {
  player: 'race.glb',            // auto del jugador: coche de carreras
  sedan: 'sedan.glb',
  hatch: 'hatchback-sports.glb',
  suv: 'suv.glb',
  sport: 'sedan-sports.glb'
};
const GLB_MODEL_FOR_GAME = { sedan: 'sedan', hatch: 'hatch', suv: 'suv', sport: 'sport' };
const GLB_TARGET_LENGTH = 1.05;   // largo objetivo en unidades del mundo (la berlina procedural mide ~1.0)
let glbCarTemplates = {};         // clave -> { inner, hl, W, roofY, hoodY }
let glbCarsReady = false;

function normalizeGLBCar(loaded) {
  const box = new THREE.Box3().setFromObject(loaded);
  const size = new THREE.Vector3();
  box.getSize(size);
  const center = new THREE.Vector3();
  box.getCenter(center);
  const s = GLB_TARGET_LENGTH / Math.max(size.z, 0.001);
  const inner = new THREE.Group();
  inner.add(loaded);
  inner.scale.setScalar(s);
  inner.rotation.y = Math.PI;   // frente +Z del modelo -> -Z del juego
  // El giro invierte x y z del centro: compensar para que el modelo quede centrado y apoyado en y=0
  inner.position.set(center.x * s, -box.min.y * s, center.z * s);
  inner.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return {
    inner: inner,
    hl: size.z * s / 2,
    W: size.x * s,
    roofY: size.y * s * 0.85,
    hoodY: size.y * s * 0.45
  };
}

function loadGLBCars() {
  if (typeof THREE.GLTFLoader === 'undefined') {
    console.warn('GLTFLoader no cargado: se usan los coches procedurales');
    return;
  }
  const loader = new THREE.GLTFLoader();
  const keys = Object.keys(GLB_CAR_FILES);
  let pending = keys.length;
  const done = () => {
    if (--pending === 0) {
      glbCarsReady = true;
      upgradePlayerCarToGLB();
    }
  };
  keys.forEach(key => {
    loader.load('models/cars/' + GLB_CAR_FILES[key], gltf => {
      try {
        glbCarTemplates[key] = normalizeGLBCar(gltf.scene);
      } catch (e) {
        console.warn('No se pudo normalizar el modelo GLB ' + key + ':', e);
      }
      done();
    }, undefined, err => {
      console.warn('No se pudo cargar el modelo GLB ' + key + ' (se usa el procedural):', err);
      done();
    });
  });
}

// Crea una instancia de un modelo GLB (o null si aun no esta cargado: el llamador usa el procedural).
// El grupo externo es el que mueve el juego (posicion, rotacion, escala de nitro);
// el interno lleva la normalizacion (escala + giro 180).
function makeGLBCar(key) {
  const t = glbCarTemplates[key];
  if (!t) return null;
  const outer = new THREE.Group();
  outer.add(t.inner.clone());
  outer.userData.wheels = [];      // las ruedas del GLB son fijas (no giran por separado)
  outer.userData.hl = t.hl;
  outer.userData.W = t.W;
  outer.userData.roofY = t.roofY;
  outer.userData.hoodY = t.hoodY;
  outer.userData.sizeScale = 1;
  addContactShadow(outer, t.W, t.hl * 2);
  return outer;
}

// Cambia el auto procedural del jugador por el modelo GLB cuando termina de cargar.
// Mueve los extras (foco, llamas de nitro, grieta) al modelo nuevo.
function upgradePlayerCarToGLB() {
  const glb = makeGLBCar('player');
  if (!glb || !playerCar || playerCar.userData.isGLB) return;
  const old = playerCar;
  if (old.userData.headSpot) {
    glb.add(old.userData.headSpot);
    glb.add(old.userData.headSpot.target);
    glb.userData.headSpot = old.userData.headSpot;
  }
  if (old.userData.flames) {
    old.userData.flames.forEach(f => glb.add(f));
    glb.userData.flames = old.userData.flames;
  }
  if (old.userData.crack) {
    const c = old.userData.crack;
    glb.add(c);
    c.position.set(0, glb.userData.roofY * 0.85, glb.userData.hl * 0.55);   // luna trasera del modelo nuevo
    glb.userData.crack = c;
  }
  if (glb.userData.blob) glb.userData.blob.material = glb.userData.blob.material.clone();  // opacidad propia al saltar
  glb.userData.isGLB = true;
  glb.position.copy(old.position);
  glb.rotation.copy(old.rotation);
  glb.scale.copy(old.scale);
  scene.remove(old);
  scene.add(glb);
  playerCar = glb;
}

// ============================================================
// EXTRAS DEL JUGADOR: foco de carretera (de noche) y llamas de nitro
// ============================================================
function addPlayerExtras(car) {
  // Foco que ilumina la carretera delante del coche (intensidad 0 de día)
  const spot = new THREE.SpotLight(0xfff2cc, 0, 30, 0.5, 0.6, 1);
  spot.position.set(0, 0.2, -0.5);
  spot.target.position.set(0, 0, -10);
  car.add(spot);
  car.add(spot.target);
  car.userData.headSpot = spot;
  if (car.userData.blob) car.userData.blob.material = car.userData.blob.material.clone();   // opacidad propia (cambia con el salto)

  // Llamas de nitro en los tubos de escape (solo visibles con nitroActive)
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xff7700, transparent: true, opacity: 0.85,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffee88, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false
  });
  const flames = [];
  [-1, 1].forEach(s => {
    const flame = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.5, 8), flameMat);
    outer.position.y = 0.25;
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.3, 8), coreMat);
    core.position.y = 0.15;
    flame.add(outer);
    flame.add(core);
    flame.rotation.x = Math.PI / 2;      // eje del cono hacia +Z (detrás del coche)
    flame.position.set(s * 0.15, 0.1, 0.5);
    flame.visible = false;
    car.add(flame);
    flames.push(flame);
  });
  car.userData.flames = flames;

  // Grietas en la luna trasera (se ven desde la camara; aparecen al bajar la vida)
  const cc = document.createElement('canvas');
  cc.width = 128;
  cc.height = 64;
  const cg = cc.getContext('2d');
  cg.strokeStyle = 'rgba(235,245,255,0.95)';
  cg.lineWidth = 1.2;
  const ox = 78, oy = 24;
  for (let i = 0; i < 10; i++) {
    let a = (i / 10) * Math.PI * 2 + 0.3, x = ox, y = oy;
    cg.beginPath();
    cg.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      a += Math.sin(i * 7.3 + k * 3.1) * 0.5;
      const len = 7 + 6 * Math.abs(Math.sin(i * 2.1 + k));
      x += Math.cos(a) * len;
      y += Math.sin(a) * len * 0.7;
      cg.lineTo(x, y);
    }
    cg.stroke();
  }
  [14, 26].forEach(r => {                      // anillos concentricos de la telarana
    cg.beginPath();
    cg.ellipse(ox, oy, r, r * 0.7, 0, 0, Math.PI * 2);
    cg.stroke();
  });
  const crackTex = new THREE.CanvasTexture(cc);
  setSRGB(crackTex);
  const crack = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.24), new THREE.MeshBasicMaterial({
    map: crackTex, transparent: true, opacity: 0, depthWrite: false
  }));
  crack.rotation.x = -0.61;                    // sigue la inclinacion de la luna trasera de la berlina
  crack.position.set(0, 0.402, 0.274);
  crack.visible = false;
  car.add(crack);
  car.userData.crack = crack;
}

// ============================================================
// POLICIA: patrulla vista de frente. Barra de luces de 6 celdas (rojo | blanco | azul), leds en la parrilla,
// faros que alternan, defensa delantera, rotulo POLICIA en el capo y las puertas, y franja blanca lateral.
// ============================================================
function getPoliceShared() {
  if (getPoliceShared.cache) return getPoliceShared.cache;
  const mk = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    setSRGB(t);
    return t;
  };
  const text = (c, size, stroke) => {
    const g = c.getContext('2d');
    g.font = 'bold ' + size + 'px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = stroke;
    g.strokeStyle = '#0a1a5a';
    g.strokeText('POLÍCIA', c.width / 2, c.height / 2 + 2);
    g.fillStyle = '#ffffff';
    g.fillText('POLÍCIA', c.width / 2, c.height / 2 + 2);
  };
  const hood = mk(256, 128);
  text(hood, 62, 8);
  const door = mk(256, 64);
  text(door, 40, 6);
  getPoliceShared.cache = {
    hoodMat: new THREE.MeshStandardMaterial({ map: tex(hood), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
    doorMat: new THREE.MeshStandardMaterial({ map: tex(door), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }),
    whiteMat: new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }),
    clearMat: new THREE.MeshStandardMaterial({ color: 0xe8f0ff, emissive: 0xcfe0ff, emissiveIntensity: 0.9 }),
    haloGeo: new THREE.SphereGeometry(0.17, 10, 8),
    hoodGeo: new THREE.PlaneGeometry(0.36, 0.18),
    doorGeo: new THREE.PlaneGeometry(0.5, 0.125)
  };
  return getPoliceShared.cache;
}

function decoratePoliceCar(car) {
  const u = car.userData;
  const hl = u.hl, W = u.W, roofY = u.roofY, hoodY = u.hoodY;
  const shared = getCarShared();
  const p = getPoliceShared();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xff0000, emissive: 0xff0000, emissiveIntensity: 2.5 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x0044ff, emissive: 0x0044ff, emissiveIntensity: 0.15 });
  const lampL = new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xffee99, emissiveIntensity: 1.2 });
  const lampR = lampL.clone();
  const B = createBatcher();

  // Barra de luces (6 celdas) sobre el techo
  const barY = roofY + 0.012, barZ = 0.08;
  B.add(new THREE.BoxGeometry(0.42, 0.025, 0.14), shared.darkMat, { y: barY, z: barZ });
  [[-0.15, redMat], [-0.075, redMat], [-0.015, p.clearMat], [0.015, p.clearMat], [0.075, blueMat], [0.15, blueMat]].forEach(c => {
    B.add(new THREE.BoxGeometry(c[1] === p.clearMat ? 0.03 : 0.07, 0.05, 0.12), c[1], { x: c[0], y: barY + 0.035, z: barZ });
  });
  // Leds rojo/azul en la parrilla delantera
  B.add(new THREE.BoxGeometry(0.1, 0.03, 0.012), redMat, { x: -0.07, y: 0.185, z: -hl - 0.012 });
  B.add(new THREE.BoxGeometry(0.1, 0.03, 0.012), blueMat, { x: 0.07, y: 0.185, z: -hl - 0.012 });
  // Faros que alternan (wig-wag)
  B.add(shared.lampGeo, lampL, { x: -0.2, y: 0.18, z: -hl + 0.005 });
  B.add(shared.lampGeo, lampR, { x: 0.2, y: 0.18, z: -hl + 0.005 });
  // Defensa delantera (bull bar)
  [-1, 1].forEach(sd => B.add(new THREE.BoxGeometry(0.025, 0.13, 0.025), shared.darkMat, { x: sd * 0.14, y: 0.16, z: -hl - 0.03 }));
  B.add(new THREE.BoxGeometry(0.34, 0.025, 0.025), shared.darkMat, { y: 0.225, z: -hl - 0.03 });
  B.add(new THREE.BoxGeometry(0.3, 0.02, 0.02), shared.darkMat, { y: 0.1, z: -hl - 0.03 });
  B.add(shared.plateGeo, shared.plateMat, { y: 0.14, z: -hl - 0.012 });
  // Franjas blancas laterales
  [-1, 1].forEach(sd => B.add(new THREE.BoxGeometry(0.006, 0.075, 0.7), p.whiteMat, { x: sd * (W / 2 + 0.003), y: 0.165 }));
  // Rotulos POLICIA: capo (se lee de frente) y puertas
  B.add(p.hoodGeo, p.hoodMat, { y: hoodY + 0.004, z: -hl + 0.16, rx: -Math.PI / 2, rz: Math.PI });
  [-1, 1].forEach(sd => B.add(p.doorGeo, p.doorMat, { x: sd * (W / 2 + 0.005), y: 0.2, z: 0.02, ry: sd * Math.PI / 2 }));
  B.build().forEach(it => {
    const mesh = new THREE.Mesh(it.geo, it.mat);
    car.add(mesh);
  });

  // Halos de destello alrededor de la barra
  const haloRed = new THREE.Mesh(p.haloGeo, new THREE.MeshBasicMaterial({
    color: 0xff2222, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  haloRed.position.set(-0.11, barY + 0.05, barZ);
  car.add(haloRed);
  const haloBlue = new THREE.Mesh(p.haloGeo, new THREE.MeshBasicMaterial({
    color: 0x2255ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  haloBlue.position.set(0.11, barY + 0.05, barZ);
  car.add(haloBlue);

  u.siren = { redMat: redMat, blueMat: blueMat, haloRed: haloRed, haloBlue: haloBlue, lampL: lampL, lampR: lampR };
}

// Patrulla completa: berlina o SUV azul con la decoracion anterior. Viene de frente (el servidor la acerca mas rapido que el mundo).
function createPolice() {
  const car = createCar(0x1233b8, false, false, Math.random() < 0.7 ? 'sedan' : 'suv', { noHeadlamps: true });
  decoratePoliceCar(car);
  car.userData.oncoming = true;
  return car;
}

// ============================================================
// DETALLES DE COCHES CADA FRAME: ruedas girando, sirenas, luces de noche
// ============================================================
function applyCarNightLights(night) {
  const shared = getCarShared();
  shared.headMat.emissiveIntensity = night ? 2.6 : 1.2;
  shared.tailMat.emissiveIntensity = night ? 2.2 : 1.2;
  const setBeams = (car) => {
    if (car && car.userData.beams) car.userData.beams.forEach(b => { b.visible = night; });
  };
  setBeams(playerCar);
  for (const id in trafficCars) setBeams(trafficCars[id]);
  for (const id in policeCars) setBeams(policeCars[id]);
  if (playerCar && playerCar.userData.headSpot) {
    playerCar.userData.headSpot.intensity = night ? 3 : 0;
  }
}

// ============================================================
// BOMBONITA DE NITRO
// ============================================================
function createNitroPick() {
  const geo = new THREE.SphereGeometry(0.2, 16, 16);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x00ffff, emissive: 0x00ffff, emissiveIntensity: 0.5
  });
  const pick = new THREE.Mesh(geo, mat);
  pick.add(createGlowSprite('nitro'));
  return pick;
}

// ============================================================
// CAJA DE SALUD
// ============================================================
function createHealthPick() {
  const group = new THREE.Group();
  const boxGeo = new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const boxMat = new THREE.MeshStandardMaterial({
    color: 0x00ff44, emissive: 0x00aa22, emissiveIntensity: 0.4
  });
  const box = new THREE.Mesh(boxGeo, boxMat);
  group.add(box);

  const crossMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const bar1Geo = new THREE.BoxGeometry(0.3, 0.08, 0.02);
  const bar1 = new THREE.Mesh(bar1Geo, crossMat);
  bar1.position.set(0, 0, 0.21);
  group.add(bar1);
  const bar2Geo = new THREE.BoxGeometry(0.08, 0.3, 0.02);
  const bar2 = new THREE.Mesh(bar2Geo, crossMat);
  bar2.position.set(0, 0, 0.21);
  group.add(bar2);
  const bar3 = new THREE.Mesh(bar1Geo, crossMat);
  bar3.position.set(0, 0, -0.21);
  group.add(bar3);
  const bar4 = new THREE.Mesh(bar2Geo, crossMat);
  bar4.position.set(0, 0, -0.21);
  group.add(bar4);
  group.add(createGlowSprite('health'));
  return group;
}

// ============================================================
// EFECTOS v1: sombras mejoradas, humo/chispas/polvo, rayas de velocidad con nitro,
// vineta, correccion de color, destellos de dano/curacion y vibracion de camara.
// Todo se genera por codigo (sin librerias nuevas). Para desactivar el ajuste de color:
// cfg.grading = false dentro de initEffects().
// ============================================================
function getFxAssets() {
  if (getFxAssets.cache) return getFxAssets.cache;
  const tex = {
    smoke: makeGlowTexture([[0, 'rgba(255,255,255,0.55)'], [0.5, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]),
    spark: makeGlowTexture([[0, 'rgba(255,255,220,1)'], [0.3, 'rgba(255,170,60,0.9)'], [1, 'rgba(255,100,0,0)']]),
    nitro: makeGlowTexture([[0, 'rgba(140,255,255,0.9)'], [0.4, 'rgba(0,200,255,0.25)'], [1, 'rgba(0,200,255,0)']]),
    health: makeGlowTexture([[0, 'rgba(160,255,170,0.9)'], [0.4, 'rgba(0,255,80,0.25)'], [1, 'rgba(0,255,80,0)']])
  };
  const glowMat = (map) => new THREE.SpriteMaterial({
    map: map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  });
  getFxAssets.cache = {
    tex: tex,
    nitroGlowMat: glowMat(tex.nitro),
    healthGlowMat: glowMat(tex.health),
    streakGeo: new THREE.BoxGeometry(0.015, 0.015, 2.5),
    streakMat: new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    })
  };
  return getFxAssets.cache;
}

// Halo brillante para las bombonitas de nitro y cajas de salud
function createGlowSprite(kind) {
  const a = getFxAssets();
  const s = new THREE.Sprite(kind === 'health' ? a.healthGlowMat : a.nitroGlowMat);
  s.scale.set(1.3, 1.3, 1);
  return s;
}

function placeStreak(m, anyZ) {
  m.position.set(
    (Math.random() < 0.5 ? -1 : 1) * (1.3 + Math.random() * 4.5),
    -0.2 + Math.random() * 3.2,
    anyZ ? -45 + Math.random() * 50 : -45 - Math.random() * 10
  );
}

// El sol esta al fondo de la carretera (-Z): la luz viene de frente y las sombras caen hacia la camara.
// elev controla la altura de la luz (1 = ~35 grados; mas bajo = sombras mas largas).
function placeSunLight(dir, elev) {
  const v = new THREE.Vector3(-0.05, elev, -1.4).normalize().multiplyScalar(60);
  dir.position.copy(dir.target.position).add(v);
}

function setupSunLight(dir) {
  dir.target.position.set(0, -0.5, -22);   // centro de la zona con sombras
  scene.add(dir.target);
  dir.shadow.mapSize.set(2048, 2048);
  const sc = dir.shadow.camera;
  sc.left = -16; sc.right = 16; sc.top = 30; sc.bottom = -30;
  sc.near = 1; sc.far = 150;
  sc.updateProjectionMatrix();
  dir.shadow.bias = -0.0005;
  dir.shadow.normalBias = 0.02;
  placeSunLight(dir, 1.0);
  // Luz de relleno desde atras (sin sombras): con el sol de frente, las traseras de los coches quedarian oscuras
  const fill = new THREE.DirectionalLight(0xffffff, 0.35);
  fill.position.set(0, 8, 12);
  fill.name = 'fillLight';
  scene.add(fill);
}

function initEffects() {
  const cfg = { grading: false };
  const fx = initEffects.fx = {
    particles: [],
    pool: { smoke: [], spark: [] },
    lastHealth: null,
    wasJumping: false,
    shake: 0,
    flash: 0,
    nitroAmt: 0,
    vig: 0.6,
    rayAngle: 0,
    baseFov: camera.fov,
    streaks: [],
    flashRed: 'radial-gradient(ellipse at center, rgba(255,0,0,0) 30%, rgba(255,0,0,0.9) 100%)',
    flashGreen: 'radial-gradient(ellipse at center, rgba(0,255,90,0) 30%, rgba(0,255,90,0.8) 100%)'
  };
  const assets = getFxAssets();

  // --- Sombras: mas resolucion, mas area (cubre el trafico delante) y luz casi cenital.
  // Los coches "flotan" 0.5 sobre el asfalto: la sombra justo debajo los asienta visualmente.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const dir = scene.getObjectByName('dirLight');
  if (dir) setupSunLight(dir);

  // --- Capas CSS sobre el canvas (pointer-events none; detras del HUD)
  const mk = (css) => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;pointer-events:none;z-index:0;' + css;
    document.body.insertBefore(d, document.body.firstChild);
    return d;
  };
  fx.vignetteEl = mk('background:radial-gradient(ellipse at center, rgba(0,0,0,0) 50%, rgba(0,0,0,0.5) 100%);opacity:0.6;');
  fx.raysEl = mk('top:-30%;left:-30%;right:-30%;bottom:-30%;opacity:0;' +
    'background:repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0) 0deg 2.2deg, rgba(255,255,255,0.14) 2.6deg 3deg);' +
    '-webkit-mask-image:radial-gradient(ellipse at center, transparent 38%, #000 95%);' +
    'mask-image:radial-gradient(ellipse at center, transparent 38%, #000 95%);');
  fx.flashEl = mk('opacity:0;');

  // --- Correccion de color ligera (contraste + saturacion)
  fx.grading = cfg.grading;
  // (v3.3) El filtro CSS contrast/saturate sobre el canvas WebGL obliga al navegador a una pasada extra de pantalla
  // completa en cada fotograma; en equipos modestos es lo que mas FPS se lleva. Solo se usa en la secuencia de game over.

  // --- Rayas de velocidad 3D (solo visibles con nitro)
  for (let i = 0; i < 28; i++) {
    const m = new THREE.Mesh(assets.streakGeo, assets.streakMat);
    placeStreak(m, true);
    m.visible = false;
    scene.add(m);
    fx.streaks.push(m);
  }
}

function fxKill(fx, i) {
  const p = fx.particles.splice(i, 1)[0];
  p.sprite.visible = false;
  fx.pool[p.kind].push(p);
}

function fxSpawn(kind, x, y, z, vx, vy, vz, life, s0, s1, colorHex, gravity) {
  const fx = initEffects.fx;
  if (!fx || fx.particles.length >= 100) return;
  const assets = getFxAssets();
  let p = fx.pool[kind].pop();
  if (!p) {
    const mat = new THREE.SpriteMaterial({
      map: kind === 'spark' ? assets.tex.spark : assets.tex.smoke,
      transparent: true, depthWrite: false, fog: false,
      blending: kind === 'spark' ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    const sprite = new THREE.Sprite(mat);
    scene.add(sprite);
    p = { sprite: sprite, kind: kind };
  }
  p.sprite.visible = true;
  p.sprite.position.set(x, y, z);
  p.sprite.material.color.setHex(colorHex);
  p.vx = vx; p.vy = vy; p.vz = vz;
  p.life = life; p.max = life;
  p.s0 = s0; p.s1 = s1;
  p.g = gravity || 0;
  fx.particles.push(p);
}

function resetEffects() {
  const fx = initEffects.fx;
  if (!fx) return;
  fx.lastHealth = null;
  fx.wasJumping = false;
  fx.shake = 0;
  fx.flash = 0;
  fx.nitroAmt = 0;
  while (fx.particles.length) fxKill(fx, fx.particles.length - 1);
  getPaintMat(0xff0000).color.setHex(0xff0000);                      // pintura como nueva
  if (playerCar && playerCar.userData.crack) playerCar.userData.crack.visible = false;
}

// Se llama al final de updateScene (despues de colocar la camara)
function updateEffects(state, worldSpeed) {
  const fx = initEffects.fx;
  if (!fx) return;
  const p = state.player;
  const nitro = !!p.nitroActive;
  const px = playerCar.position.x;
  const py = playerCar.position.y;
  fx.nitroAmt += ((nitro ? 1 : 0) - fx.nitroAmt) * 0.12;

  // --- Dano (salud baja) / curacion (salud sube de golpe)
  if (fx.lastHealth !== null) {
    const d = p.health - fx.lastHealth;
    if (d < -0.01) {
      fx.shake = 1;
      fx.flash = 0.55;
      fx.flashEl.style.background = fx.flashRed;
      for (let i = 0; i < 16; i++) {
        fxSpawn('spark', px + (Math.random() - 0.5) * 0.5, py + 0.3, -0.3 + Math.random() * 0.6,
          (Math.random() - 0.5) * 0.16, 0.03 + Math.random() * 0.08, (Math.random() - 0.5) * 0.12,
          18 + Math.floor(Math.random() * 14), 0.28, 0.05, 0xffffff, 0.004);
      }
    } else if (d >= 8) {
      fx.flash = 0.35;
      fx.flashEl.style.background = fx.flashGreen;
    }
  }
  fx.lastHealth = p.health;

  // --- Polvo al aterrizar de un salto
  if (fx.wasJumping && !p.isJumping) {
    for (let i = 0; i < 10; i++) {
      const s = i % 2 === 0 ? -1 : 1;
      fxSpawn('smoke', px + s * (0.2 + Math.random() * 0.3), -0.45, -0.4 + Math.random() * 0.8,
        s * (0.01 + Math.random() * 0.02), 0.004 + Math.random() * 0.006, 0,
        26, 0.3, 1.0, 0xb59a74, 0);
    }
  }
  fx.wasJumping = !!p.isJumping;

  // --- Humo del nitro por los dos escapes
  if (nitro) {
    [-1, 1].forEach(s => {
      fxSpawn('smoke', px + s * 0.15, py + 0.12, 0.7,
        (Math.random() - 0.5) * 0.008, 0.006, 0,
        28, 0.2, 1.0, 0xbfdfff, 0);
    });
  }

  // --- Dano visible en el coche del jugador (segun la vida): pintura chamuscada, grietas, humo y llamas
  const dmg = Math.max(0, Math.min(1, (70 - p.health) / 70));      // 0 = sano (vida >= 70), 1 = destruido
  fx.frame = (fx.frame || 0) + 1;
  getPaintMat(0xff0000).color.setHex(0xff0000).lerp(fx.burnt || (fx.burnt = new THREE.Color(0x2a1a14)), dmg * 0.7);
  const crack = playerCar.userData.crack;
  if (crack) {
    crack.visible = dmg > 0.3;
    crack.material.opacity = Math.max(0, Math.min(1, (dmg - 0.3) * 2.2));
  }
  if (dmg > 0.05 && fx.frame % (dmg < 0.5 ? 6 : (dmg < 0.8 ? 3 : 2)) === 0) {      // humo del capo: blanco -> gris -> negro
    fxSpawn('smoke', px + (Math.random() - 0.5) * 0.25, py + 0.34, -0.3 + (Math.random() - 0.5) * 0.15,
      (Math.random() - 0.5) * 0.006, 0.01 + Math.random() * 0.01 + dmg * 0.01, 0,
      38 + Math.floor(dmg * 25), 0.22, 0.9 + dmg * 0.9, dmg < 0.5 ? 0xd0d0d0 : (dmg < 0.8 ? 0x6a6a6a : 0x2a2a2a), 0);
  }
  if (dmg > 0.6) {                                                                   // llamas sobre el capo
    for (let i = 0; i < 2; i++) {
      fxSpawn('spark', px + (Math.random() - 0.5) * 0.28, py + 0.3, -0.3 + (Math.random() - 0.5) * 0.18,
        (Math.random() - 0.5) * 0.004, 0.012 + Math.random() * 0.012, 0, 9 + Math.floor(Math.random() * 5), 0.34, 0.08,
        Math.random() < 0.4 ? 0xffd04a : 0xff6a14, 0);
    }
  }

  // --- Actualizar particulas (se quedan quietas en el mundo: avanzan con worldSpeed)
  for (let i = fx.particles.length - 1; i >= 0; i--) {
    const q = fx.particles[i];
    q.life--;
    if (q.life <= 0) { fxKill(fx, i); continue; }
    const t = 1 - q.life / q.max;
    q.vy -= q.g;
    const sp = q.sprite;
    sp.position.x += q.vx;
    sp.position.y += q.vy;
    sp.position.z += q.vz + worldSpeed;
    if (q.kind === 'spark' && sp.position.y < -0.45) { sp.position.y = -0.45; q.vy = 0; }
    const s = q.s0 + (q.s1 - q.s0) * t;
    sp.scale.set(s, s, 1);
    sp.material.opacity = q.kind === 'spark' ? 1 - t : 0.65 * (1 - t) * (1 - t);
  }

  // --- Rayas de velocidad 3D
  const assets = getFxAssets();
  assets.streakMat.opacity = fx.nitroAmt * 0.45;
  const showStreaks = fx.nitroAmt > 0.03;
  fx.streaks.forEach(m => {
    m.visible = showStreaks;
    if (!showStreaks) return;
    m.position.z += worldSpeed * 2.5 + 0.25;
    if (m.position.z > 8) placeStreak(m, false);
  });

  // --- Capas CSS: rayas radiales con nitro, vineta segun nivel, destello de dano
  fx.raysEl.style.opacity = (fx.nitroAmt * 0.9).toFixed(3);
  if (fx.nitroAmt > 0.02) {
    fx.rayAngle += 1.7 + Math.random() * 2;
    fx.raysEl.style.transform = 'rotate(' + fx.rayAngle.toFixed(1) + 'deg)';
  }
  const vigTarget = (state.heatLevel >= 4 ? 1.0 : (state.heatLevel >= 3 ? 0.85 : 0.6)) + fx.nitroAmt * 0.25;
  fx.vig += (vigTarget - fx.vig) * 0.05;
  fx.vignetteEl.style.opacity = Math.min(1, fx.vig).toFixed(3);
  fx.flash *= 0.9;
  fx.flashEl.style.opacity = fx.flash > 0.01 ? fx.flash.toFixed(3) : '0';

  // --- Camara: campo de vision mas abierto con nitro + vibracion (suma un desplazamiento
  // sobre la posicion que ya calculo updateScene; no acumula porque se recalcula cada frame)
  const targetFov = fx.baseFov + 9 * fx.nitroAmt;
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov += (targetFov - camera.fov) * 0.15;
    camera.updateProjectionMatrix();
  }
  const amp = fx.shake * 0.25 + fx.nitroAmt * 0.015;
  if (amp > 0.001) {
    camera.position.x += (Math.random() - 0.5) * amp;
    camera.position.y += (Math.random() - 0.5) * amp;
  }
  fx.shake *= 0.88;
}

// ============================================================
// TAXIS AMARILLOS Y AUTOBUSES ESCOLARES
// Son variantes visuales de los tipos 'car' y 'truck' que manda el servidor (misma hitbox).
// ============================================================
function getVehicleShared() {
  if (getVehicleShared.cache) return getVehicleShared.cache;
  const mk = (w, h) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  };
  const canvasTex = (c) => {
    const t = new THREE.CanvasTexture(c);
    setSRGB(t);
    return t;
  };

  // Cartel "TAXI" del techo
  const tc = mk(160, 48);
  const tg = tc.getContext('2d');
  tg.fillStyle = '#fff3c4';
  tg.fillRect(0, 0, 160, 48);
  tg.fillStyle = '#111111';
  tg.font = 'bold 34px Arial, sans-serif';
  tg.textAlign = 'center';
  tg.textBaseline = 'middle';
  tg.fillText('TAXI', 80, 26);
  const taxiTex = canvasTex(tc);

  // Franja de cuadros del taxi (2x2 cuadros; se repite con los UV)
  const cc = mk(32, 32);
  const cg = cc.getContext('2d');
  cg.fillStyle = '#111111';
  cg.fillRect(0, 0, 32, 32);
  cg.fillStyle = '#ffffff';
  cg.fillRect(0, 0, 16, 16);
  cg.fillRect(16, 16, 16, 16);
  const checkerTex = canvasTex(cc);
  checkerTex.wrapS = checkerTex.wrapT = THREE.RepeatWrapping;

  // Ventanas laterales del autobus (8 ventanas)
  const wc = mk(640, 60);
  const wg = wc.getContext('2d');
  wg.fillStyle = '#f2b705';
  wg.fillRect(0, 0, 640, 60);
  for (let i = 0; i < 8; i++) {
    wg.fillStyle = '#1b2733';
    wg.fillRect(i * 80 + 8, 6, 64, 48);
    wg.fillStyle = 'rgba(255,255,255,0.18)';
    wg.fillRect(i * 80 + 8, 6, 64, 14);
  }
  const sideWinTex = canvasTex(wc);

  // Trasera del autobus: rotulo ESCOLAR + ventanas de la puerta de emergencia
  const rc = mk(256, 124);
  const rg = rc.getContext('2d');
  rg.fillStyle = '#f2b705';
  rg.fillRect(0, 0, 256, 124);
  rg.fillStyle = '#111111';
  rg.font = 'bold 26px Arial, sans-serif';
  rg.textAlign = 'center';
  rg.textBaseline = 'middle';
  rg.fillText('ESCOLAR', 128, 20);
  [[10, 62], [96, 64], [182, 62]].forEach(w => {
    rg.fillStyle = '#1b2733';
    rg.fillRect(w[0], 44, w[1], 66);
  });
  const rearTex = canvasTex(rc);

  getVehicleShared.cache = {
    taxiPaint: new THREE.MeshStandardMaterial({ color: 0xf5b800, metalness: 0.35, roughness: 0.35 }),
    taxiSignText: new THREE.MeshStandardMaterial({ map: taxiTex, emissiveMap: taxiTex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.5 }),
    taxiSignPlain: new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffd54a, emissiveIntensity: 0.5 }),
    checkerMat: new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.6 }),
    taxiSignGeo: new THREE.BoxGeometry(0.2, 0.06, 0.1),
    busPaint: new THREE.MeshStandardMaterial({ color: 0xf2b705, metalness: 0.2, roughness: 0.45 }),
    roofMat: new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.6 }),
    blackMat: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.8 }),
    sideWinMat: new THREE.MeshStandardMaterial({ map: sideWinTex, roughness: 0.4, metalness: 0.2 }),
    rearMat: new THREE.MeshStandardMaterial({ map: rearTex, roughness: 0.5 }),
    stopMat: new THREE.MeshStandardMaterial({ color: 0xcc1111, emissive: 0x330000, emissiveIntensity: 0.4 }),
    flashAmber: new THREE.MeshStandardMaterial({ color: 0xffa000, emissive: 0xffa000, emissiveIntensity: 0.15 }),
    flashRed: new THREE.MeshStandardMaterial({ color: 0xff2000, emissive: 0xff2000, emissiveIntensity: 0.15 }),
    lowerGeo: new THREE.BoxGeometry(0.62, 0.34, 1.9),
    upperGeo: new THREE.BoxGeometry(0.6, 0.28, 1.86),
    roofGeo: new THREE.BoxGeometry(0.56, 0.025, 1.8),
    railLowGeo: new THREE.BoxGeometry(0.625, 0.015, 1.9),
    railMidGeo: new THREE.BoxGeometry(0.605, 0.02, 1.88),
    sideWinGeo: new THREE.PlaneGeometry(1.7, 0.16),
    windshieldGeo: new THREE.PlaneGeometry(0.54, 0.24),
    rearGeo: new THREE.PlaneGeometry(0.58, 0.28),
    bumperGeo: new THREE.BoxGeometry(0.64, 0.05, 0.04),
    flasherGeo: new THREE.BoxGeometry(0.09, 0.04, 0.02),
    hatchGeo: new THREE.BoxGeometry(0.18, 0.025, 0.18),
    stopGeo: new THREE.CylinderGeometry(0.09, 0.09, 0.012, 8),
    doorGeo: new THREE.PlaneGeometry(0.3, 0.5),
    doorGlassMat: new THREE.MeshStandardMaterial({ color: 0x1b2733, roughness: 0.3, metalness: 0.3 }),
    doorInteriorMat: new THREE.MeshBasicMaterial({ color: 0xe0c27a })
  };
  return getVehicleShared.cache;
}

// Taxi: coche amarillo con cartel "TAXI" en el techo y franja de cuadros en los costados
function createTaxi() {
  const car = createCar(0xf5b800);
  const v = getVehicleShared();

  // Cartel del techo (las caras +Z y -Z llevan el texto)
  const sign = new THREE.Mesh(v.taxiSignGeo, [v.taxiSignPlain, v.taxiSignPlain, v.taxiSignPlain, v.taxiSignPlain, v.taxiSignText, v.taxiSignText]);
  sign.position.set(0, 0.565, 0.065);
  car.add(sign);

  // Franja de cuadros en ambos costados
  [-1, 1].forEach(s => {
    const geo = new THREE.PlaneGeometry(0.82, 0.04);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (0.82 / 0.08), uv.getY(i) * 0.5);
    const band = new THREE.Mesh(geo, v.checkerMat);
    band.rotation.y = s * Math.PI / 2;
    band.position.set(s * 0.302, 0.17, 0);
    car.add(band);
  });
  return car;
}

// Autobus escolar amarillo: frente en -Z (como los coches); la camara ve la trasera con rotulo ESCOLAR.
// La carroceria se construye una vez (mallas fusionadas); solo la puerta y el brazo de STOP son piezas moviles.
function getBusTemplate() {
  if (getBusTemplate.cache) return getBusTemplate.cache;
  const shared = getCarShared();
  const v = getVehicleShared();
  const B = createLotBatcher();   // v3.17: techo y partes negras se fusionan por color de vertice
  B.add(v.lowerGeo, v.busPaint, { y: 0.27 });
  B.add(v.upperGeo, v.busPaint, { y: 0.58 });
  B.add(v.roofGeo, v.roofMat, { y: 0.7325 });
  B.add(v.hatchGeo, v.roofMat, { y: 0.755, z: -0.3 });
  B.add(v.hatchGeo, v.roofMat, { y: 0.755, z: 0.3 });
  B.add(v.railLowGeo, v.blackMat, { y: 0.31 });
  B.add(v.railMidGeo, v.blackMat, { y: 0.44 });
  [-1, 1].forEach(s => B.add(v.sideWinGeo, v.sideWinMat, { x: s * 0.3015, y: 0.58, ry: s * Math.PI / 2 }));
  B.add(v.windshieldGeo, shared.glassMat, { y: 0.58, z: -0.931, ry: Math.PI });
  B.add(v.bumperGeo, v.blackMat, { y: 0.15, z: -0.96 });
  B.add(v.bumperGeo, v.blackMat, { y: 0.15, z: 0.96 });
  B.add(v.rearGeo, v.rearMat, { y: 0.585, z: 0.931 });
  B.add(shared.plateGeo, shared.plateMat, { y: 0.215, z: 0.957 });
  B.add(v.doorGeo, v.doorInteriorMat, { x: 0.311, y: 0.37, z: -0.55, ry: Math.PI / 2 });
  [-1, 1].forEach(s => {
    B.add(shared.lampGeo, shared.headMat, { x: s * 0.22, y: 0.26, z: -0.953, tag: 'headlamp' });
    B.add(shared.beamGeo, shared.beamMat, { x: s * 0.22, y: 0.26, z: -2.06, rx: Math.PI / 2, tag: 'beam' });
    B.add(shared.tailGeo, shared.tailMat, { x: s * 0.26, y: 0.26, z: 0.953 });
    [-0.935, 0.935].forEach(zz => {
      B.add(v.flasherGeo, v.flashAmber, { x: s * 0.23, y: 0.68, z: zz });
      B.add(v.flasherGeo, v.flashRed, { x: s * 0.12, y: 0.68, z: zz });
    });
  });
  // Proyectan sombra la carroceria amarilla y la malla fusionada (techo/partes negras);
  // no cristales, rotulos, luces ni interiores.
  const items = B.build();
  items.forEach(it => {
    it.shadow = it.mat === v.busPaint || it.mat === getLotMat(false) || it.mat === getLotMat(true);
  });
  getBusTemplate.cache = items;
  return items;
}

function createSchoolBus() {
  const group = new THREE.Group();
  const shared = getCarShared();
  const v = getVehicleShared();
  const wheels = [];
  const beams = [];

  getBusTemplate().forEach(it => {
    const mesh = new THREE.Mesh(it.geo, it.mat);
    mesh.castShadow = it.shadow;
    mesh.matrixAutoUpdate = false;   // geometria ya transformada, malla en el origen del grupo
    if (it.tag === 'beam') {
      mesh.visible = false;
      beams.push(mesh);
    }
    group.add(mesh);
  });

  // Puerta de pasajeros (costado derecho, delante): se pliega al subir o bajar gente
  const doorPivot = new THREE.Group();
  doorPivot.position.set(0.3118, 0.37, -0.40);    // borde trasero de la puerta (la hoja se recoge hacia el)
  const doorPanel = new THREE.Mesh(v.doorGeo, v.doorGlassMat);
  doorPanel.rotation.y = Math.PI / 2;
  doorPanel.position.z = -0.15;
  doorPivot.add(doorPanel);
  group.add(doorPivot);
  group.userData.door = doorPivot;

  // Brazo de STOP: plegado contra el costado izquierdo; se extiende cuando el autobus esta parado en una parada
  const armPivot = new THREE.Group();
  armPivot.position.set(-0.3115, 0.38, -0.30);
  const octo = new THREE.Mesh(v.stopGeo, v.stopMat);
  octo.rotation.z = Math.PI / 2;
  octo.position.z = -0.15;
  armPivot.add(octo);
  group.add(armPivot);
  group.userData.stopArm = armPivot;

  // Ruedas: 4, algo mas grandes
  [-0.62, 0.58].forEach(zz => {
    addWheel(group, -0.32, zz, 1.15, shared, wheels);
    addWheel(group, 0.32, zz, 1.15, shared, wheels);
  });

  addContactShadow(group, 0.95, 2.3);
  group.userData.wheels = wheels;
  group.userData.beams = beams;
  group.userData.sizeScale = 1.15;   // autobuses un 15% mas grandes
  group.scale.setScalar(1.15);
  return group;
}

// Elige el aspecto del vehiculo segun su id (determinista). El servidor solo manda 'car' y 'truck':
// los modelos, colores, taxis y autobuses escolares son variantes visuales con la misma hitbox.
function pickTrafficLook(id, isTruck, hasRamp) {
  const s = String(id);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = h >>> 0;
  const pct = (shift) => ((h >>> shift) & 0x3ff) % 100;       // 0..99 con bits distintos para cada eleccion
  const pick = (arr, shift) => arr[((h >>> shift) & 0x3ff) % arr.length];
  const CAR_COLORS = [0xf2f2f2, 0xf2f2f2, 0xa8adb3, 0xa8adb3, 0x1a1a1a, 0x1a1a1a, 0xc0392b, 0x2c5aa0, 0x2e7d4f, 0xe67e22, 0x6c3483, 0x8d6e63, 0x16a085, 0x7f8c8d];
  if (isTruck) {
    const cab = pick([0x445566, 0x6a2a2a, 0x2a4a6a, 0x3a5a3a, 0x5a5a5a, 0x7a5a2a], 3);
    if (hasRamp) return { kind: 'truck', model: 'truckRamp', color: cab };
    if (pct(2) < 40) return { kind: 'bus' };
    const r = pct(12);
    if (r < 50) return { kind: 'truck', model: 'truckBox', color: cab, accent: pick([0xc9cdd2, 0xf2f2f2, 0x2c5aa0, 0xc0392b, 0x2e7d4f, 0xe67e22], 20) };
    if (r < 78) return { kind: 'truck', model: 'truckTanker', color: cab, accent: pick([0xc8ccd0, 0xf2f2f2, 0x2c5aa0, 0xc0392b], 20) };
    return { kind: 'truck', model: 'truckFlat', color: cab, accent: pick([0xc0392b, 0x2c5aa0, 0xe67e22, 0x2e7d4f], 20) };
  }
  if (pct(2) < 14) return { kind: 'taxi' };
  const r = pct(12);
  const color = pick(CAR_COLORS, 22);
  const accent = pick([0xc0392b, 0x2c5aa0, 0xe67e22, 0x2e7d4f, 0xf2f2f2, 0x8d6e63], 6);
  let model;
  if (r < 30) model = 'sedan';
  else if (r < 52) model = 'hatch';
  else if (r < 72) model = 'suv';
  else if (r < 80) model = 'sport';
  else if (r < 88) model = 'pickup';
  else if (r < 93) model = 'pickupLoad';
  else model = 'van';
  return { kind: 'car', model: model, color: model === 'van' ? pick([0xf2f2f2, 0xf2f2f2, 0xa8adb3, 0x2c5aa0], 22) : color, accent: accent };
}

// Luces de aviso del autobus escolar (materiales compartidos: un solo cambio por frame)
function updateVehicleFlashers() {
  const v = getVehicleShared();
  const phase = Math.floor(Date.now() / 420) % 2 === 0;
  v.flashAmber.emissiveIntensity = phase ? 2.6 : 0.15;
  v.flashRed.emissiveIntensity = phase ? 0.15 : 2.6;
}

// ============================================================
// CONTACTO CON LA CARRETERA
// Los coches se apoyan en el asfalto (y = -0.5), llevan sombra de contacto, giran/se inclinan al cambiar
// de carril y sus ruedas ruedan segun la velocidad real respecto al suelo.
// ============================================================
function makeWheelBlurTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 14; i++) {                 // estelas radiales: la rueda "borrosa" a alta velocidad
    const a = (i / 14) * Math.PI * 2;
    g.fillStyle = 'rgba(215,220,228,0.55)';
    g.beginPath();
    g.moveTo(64, 64);
    g.arc(64, 64, 62, a, a + 0.17);
    g.closePath();
    g.fill();
  }
  g.fillStyle = 'rgba(190,195,203,0.95)';        // buje central
  g.beginPath();
  g.arc(64, 64, 14, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  setSRGB(t);
  return t;
}

function getContactShadowShared() {
  if (getContactShadowShared.cache) return getContactShadowShared.cache;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.35)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  getContactShadowShared.cache = {
    geo: geo,
    mat: new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })
  };
  return getContactShadowShared.cache;
}

// Sombra suave justo sobre el asfalto (la coloca el coche como hijo; y local 0.015 = encima de la carretera)
function addContactShadow(group, w, l) {
  const s = getContactShadowShared();
  const blob = new THREE.Mesh(s.geo, s.mat);
  blob.scale.set(w, 1, l);
  blob.position.y = 0.015;
  group.add(blob);
  group.userData.blob = blob;
}

// El morro apunta hacia donde se mueve el coche y la carroceria se inclina un poco en el cambio de carril
function applyDrivingPose(car, dx) {
  const u = car.userData;
  if (u.pose === undefined) u.pose = 0;
  u.pose += (dx - u.pose) * 0.25;
  const face = u.oncoming ? -1 : 1;            // -1 = viene de frente (mitad izquierda de la autopista)
  car.rotation.y = (u.oncoming ? Math.PI : 0) + face * Math.max(-0.2, Math.min(0.2, -u.pose * 3));
  car.rotation.z = face * Math.max(-0.08, Math.min(0.08, u.pose * 2));
}

// Posiciona un vehiculo del servidor sobre el asfalto y calcula su velocidad respecto al suelo
// (velocidad del mundo + variacion de su distancia al jugador) para que las ruedas giren acorde.
function trackVehicle(car, x, y, worldSpeed) {
  const u = car.userData;
  const first = u.prevY === undefined;
  const dx = first ? 0 : x * 2.5 - car.position.x;
  const dy = first ? 0 : y - u.prevY;
  car.position.x = x * 2.5;
  car.position.y = -0.5;
  if (u.oncoming) {
    // Sentido contrario (x < 0): el servidor lo acerca a la velocidad del jugador mas la suya, asi que la posicion
    // mostrada es la real. Su velocidad respecto al suelo es la que le sobra a ese acercamiento (en sentido +Z).
    car.position.z = -y;
    u.groundSpeed = first ? worldSpeed * 0.5 : Math.abs(worldSpeed + dy);
  } else {
    car.position.z = -y;
    u.groundSpeed = first ? worldSpeed : Math.max(0, worldSpeed + dy);
  }
  u.prevY = y;
  applyDrivingPose(car, dx);
}

// Ruedas: radios a baja velocidad; a alta velocidad un disco borroso (evita el efecto estroboscopico)
function spinCarWheels(car, groundSpeed) {
  const wheels = car && car.userData.wheels;
  if (!wheels) return;
  wheels.forEach(w => {
    const rate = Math.abs(groundSpeed) / (0.13 * w.scale.x * (car.userData.sizeScale || 1));   // radianes por frame rodando sin deslizar
    const fast = rate > 0.35;
    const blur = w.children[1];
    blur.visible = fast;
    if (fast) blur.rotation.x -= 0.28;     // el cubo se queda quieto bajo el disco borroso (sin efecto estroboscopico)
    else w.rotation.x = (w.rotation.x - rate) % (Math.PI * 2);
  });
}

// ============================================================
// CALIBRACION DE CARRILES
// El servidor decide la x del trafico. Aqui se observa la x con la que aparece cada coche y, si son carriles
// discretos, se redibujan las lineas del asfalto entre ellos para que nadie circule pisando una raya.
// ============================================================
function clusterLaneSamples(samples) {
  const s = samples.slice().sort((a, b) => a - b);
  const groups = [];
  let cur = [s[0]];
  for (let i = 1; i < s.length; i++) {
    if (s[i] - s[i - 1] > 0.3) {
      groups.push(cur);
      cur = [];
    }
    cur.push(s[i]);
  }
  groups.push(cur);
  return groups.map(c => ({ mean: c.reduce((p, q) => p + q, 0) / c.length, spread: c[c.length - 1] - c[0], count: c.length }));
}

function applyLaneLayout(centers) {
  const lines = [];
  const half = centers.length > 1 ? (centers[centers.length - 1] - centers[0]) / (centers.length - 1) / 2 : 0.6;
  if (Math.abs(centers[0] - half) < 2.95) lines.push(centers[0] - half);
  for (let i = 1; i < centers.length; i++) lines.push((centers[i - 1] + centers[i]) / 2);
  if (Math.abs(centers[centers.length - 1] + half) < 2.95) lines.push(centers[centers.length - 1] + half);
  const t = getRoadTextures();
  drawAsphalt(t.asphaltCanvas, centers, lines);
  t.asphalt.needsUpdate = true;
  console.log('Carriles detectados en el trafico (x mundo):', centers.map(c => c.toFixed(2)).join(', '),
    '| lineas de carril en:', lines.map(l => l.toFixed(2)).join(', '));
}

function observeTrafficLane(worldX) {
  const cal = observeTrafficLane.cal || (observeTrafficLane.cal = { samples: [], done: false, prev: null });
  if (cal.done) return;
  cal.samples.push(worldX);
  const n = cal.samples.length;
  if (n < 30 || n % 10 !== 0) return;
  const cl = clusterLaneSamples(cal.samples);
  const discrete = cl.length >= 2 && cl.length <= 6 &&
    cl.every(c => c.spread <= 0.3 && c.count >= 3) &&
    cl.every((c, i) => i === 0 || c.mean - cl[i - 1].mean >= 0.7);
  if (discrete) {
    const key = cl.map(c => c.mean.toFixed(1)).join(',');
    if (cal.prev === key) {                              // mismo resultado en dos evaluaciones seguidas
      cal.done = true;
      applyLaneLayout(cl.map(c => c.mean));
    }
    cal.prev = key;
  } else if (n >= 80) {
    cal.done = true;
    console.log('Carriles: el trafico usa posiciones x continuas; las lineas no se recalibran.');
  }
}

// ============================================================
// PAISAJES POR TRAMOS (biomas)
// El paisaje cambia segun la distancia recorrida: ciudad -> litoral -> serra y mata -> mundo de nieve -> polo industrial -> sertao -> ciudad...
// Cada tramo mide SEG (1120) unidades. Todo lo que aparece al fondo se decide por su coordenada a lo largo de la
// carretera s = distancia + (-z): como el mundo entero avanza junto, esa s no cambia mientras el objeto esta en pantalla,
// asi que no hay cambios bruscos: la frontera entre tramos viene hacia ti con su cartel de bienvenida.
// ============================================================
function getBiomeInfo() {
  if (getBiomeInfo.cache) return getBiomeInfo.cache;
  getBiomeInfo.cache = {
    SEG: 640,        // longitud de un tramo (la velocidad ya no sube con el nivel: 640 / 0.2 = ~53 s por tramo)
    TL: 32,          // longitud de una tesela de terreno (multiplo de 8: la textura encaja sin cortes)
    order: ['city', 'coast', 'forest', 'snow', 'industrial', 'arid'],
    info: {
      city:       { label: 'CENTRO URBANO',   ground: 'grass',      fogFar: 100, rules: { lamps: true,  peds: true,  cross: true,  lights: true,  bill: true,  stops: true  } },
      coast:      { label: 'LITORAL',         ground: 'sand',       fogFar: 115, rules: { lamps: true,  peds: true,  cross: false, lights: false, bill: true,  stops: true  } },
      forest:     { label: 'SERRA E MATA',    ground: 'forest',     fogFar: 78,  rules: { lamps: false, peds: false, cross: false, lights: false, bill: false, stops: true  } },
      snow:       { label: 'MUNDO DE NEVE',   ground: 'snow',       fogFar: 82,  rules: { lamps: true,  peds: false, cross: false, lights: false, bill: false, stops: false } },
      industrial: { label: 'POLO INDUSTRIAL', ground: 'industrial', fogFar: 90,  rules: { lamps: true,  peds: false, cross: false, lights: false, bill: true,  stops: false } },
      arid:       { label: 'SERTÃO',          ground: 'arid',       fogFar: 130, rules: { lamps: false, peds: false, cross: false, lights: false, bill: true,  stops: false } }
    }
  };
  return getBiomeInfo.cache;
}

function biomeIndex(s) {
  return Math.floor(Math.max(0, s) / getBiomeInfo().SEG);
}

function biomeAt(s) {
  const BI = getBiomeInfo();
  return BI.order[biomeIndex(s) % BI.order.length];
}

// Biomas en el punto de la carretera que ocupa un objeto situado en z
function biomeAtZ(z) {
  return biomeAt(getBiomeState().dist - z);
}

function getBiomeState() {
  if (!getBiomeState.s) getBiomeState.s = { dist: 0, tiles: [], gantry: null, ridges: [], ready: false };
  return getBiomeState.s;
}

// ---------- Terreno: texturas por tipo de suelo ----------
function makeTerrainTexture(kind) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const R = (a, b) => a + Math.random() * (b - a);
  const blot = (color, n, rmin, rmax) => {
    for (let i = 0; i < n; i++) {
      const r = R(rmin, rmax);
      g.fillStyle = color;
      g.beginPath();
      g.arc(R(r, 256 - r), R(r, 256 - r), r, 0, Math.PI * 2);
      g.fill();
    }
  };
  const specks = (colors, n, w, h) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colors[i % colors.length];
      g.fillRect(Math.random() * 255, Math.random() * 255, w, h);
    }
  };
  if (kind === 'grass') {
    g.fillStyle = '#2d5016';
    g.fillRect(0, 0, 256, 256);
    blot('rgba(70,125,35,0.18)', 8, 20, 50);
    blot('rgba(18,45,10,0.22)', 8, 20, 50);
    specks(['rgba(100,170,55,0.35)', 'rgba(18,42,10,0.40)'], 3500, 1, 3);
  } else if (kind === 'sand') {
    g.fillStyle = '#dcc58a';
    g.fillRect(0, 0, 256, 256);
    blot('rgba(255,240,200,0.18)', 8, 20, 50);
    blot('rgba(170,135,80,0.16)', 8, 20, 50);
    specks(['rgba(255,245,215,0.28)', 'rgba(150,120,70,0.25)'], 4000, 1, 1);
    g.strokeStyle = 'rgba(160,130,80,0.18)';                 // ondulaciones del viento
    g.lineWidth = 2;
    for (let r = 0; r < 6; r++) {
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, r * 42 + 20 + Math.sin(x / 256 * Math.PI * 4 + r) * 6);
      g.stroke();
    }
  } else if (kind === 'forest') {
    g.fillStyle = '#1f3a1a';
    g.fillRect(0, 0, 256, 256);
    blot('rgba(60,100,40,0.25)', 10, 15, 40);
    blot('rgba(10,25,8,0.30)', 10, 15, 40);
    specks(['rgba(95,65,30,0.45)', 'rgba(60,45,20,0.4)', 'rgba(70,120,45,0.4)'], 2500, 2, 2);   // hojarasca y musgo
  } else if (kind === 'industrial') {
    g.fillStyle = '#6b6e72';
    g.fillRect(0, 0, 256, 256);
    specks(['rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)'], 3000, 1, 2);
    g.strokeStyle = 'rgba(30,30,30,0.5)';                    // juntas de dilatacion de la losa
    g.lineWidth = 2;
    [0, 128].forEach(p => {
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 256); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(256, p); g.stroke();
    });
    for (let i = 0; i < 3; i++) {                            // manchas de aceite
      const x = R(30, 220), y = R(30, 220), r = R(14, 26);
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(0,0,0,0.35)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  } else if (kind === 'arid') {
    g.fillStyle = '#a8603a';
    g.fillRect(0, 0, 256, 256);
    blot('rgba(200,130,80,0.2)', 8, 20, 50);
    blot('rgba(110,55,30,0.22)', 8, 20, 50);
    g.strokeStyle = 'rgba(60,30,15,0.5)';                    // grietas de la tierra seca
    g.lineWidth = 1.5;
    for (let i = 0; i < 9; i++) {
      let x = R(20, 236), y = R(20, 236);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) {
        x += R(-18, 18);
        y += R(-18, 18);
        g.lineTo(Math.max(2, Math.min(254, x)), Math.max(2, Math.min(254, y)));
      }
      g.stroke();
    }
    specks(['rgba(80,50,30,0.5)', 'rgba(220,180,130,0.4)'], 1200, 2, 2);     // guijarros
    specks(['rgba(190,160,80,0.6)'], 140, 1, 4);                              // matas secas
  } else if (kind === 'snow') {
    g.fillStyle = '#e8f0f7';
    g.fillRect(0, 0, 256, 256);
    blot('rgba(255,255,255,0.55)', 10, 20, 50);
    blot('rgba(170,195,225,0.30)', 10, 20, 50);                                  // sombras azuladas de las ondulaciones
    specks(['rgba(150,175,205,0.28)', 'rgba(255,255,255,0.7)'], 2500, 1, 2);
    specks(['rgba(255,255,255,0.95)'], 160, 2, 2);                               // destellos de cristales
    g.strokeStyle = 'rgba(160,185,215,0.22)';                                    // ventisqueros
    g.lineWidth = 3;
    for (let r = 0; r < 5; r++) {
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, r * 52 + 24 + Math.sin(x / 256 * Math.PI * 3 + r * 2) * 9);
      g.stroke();
    }
  } else if (kind === 'sea') {
    g.fillStyle = '#1b7fae';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 2;
    for (let r = 0; r < 8; r++) {
      g.beginPath();
      for (let x = 0; x <= 256; x += 8) g.lineTo(x, r * 32 + 16 + Math.sin(x / 256 * Math.PI * 6 + r) * 5);
      g.stroke();
    }
    specks(['rgba(255,255,255,0.35)', 'rgba(180,230,255,0.3)'], 160, 1, 2);   // destellos
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = (typeof renderer !== 'undefined' && renderer) ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
  setSRGB(t);
  return t;
}

function getTerrainShared() {
  if (getTerrainShared.cache) return getTerrainShared.cache;
  const BI = getBiomeInfo();
  const mats = {};
  ['grass', 'sand', 'forest', 'industrial', 'arid', 'snow'].forEach(k => {
    mats[k] = new THREE.MeshStandardMaterial({ map: makeTerrainTexture(k), roughness: 1, metalness: 0 });
  });
  const seaTex = makeTerrainTexture('sea');
  const sea = new THREE.MeshStandardMaterial({ map: seaTex, roughness: 0.25, metalness: 0.15, emissive: 0x06203a, emissiveIntensity: 0.4 });
  // Planos con UV en metros (8 m por baldosa de textura): inner de x=3 a 38 y outer de 38 a 150, sin costura entre ambos
  const tileGeo = (width, uOff) => {
    const g = new THREE.PlaneGeometry(width, BI.TL);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uOff + uv.getX(i) * width / 8, uv.getY(i) * BI.TL / 8);
    return g;
  };
  getTerrainShared.cache = {
    mats: mats, sea: sea, seaTex: seaTex,
    innerGeo: tileGeo(35, 3 / 8),
    outerGeo: tileGeo(112, 38 / 8)
  };
  return getTerrainShared.cache;
}

// Barcos para el mar (una sola malla con color por vertice)
function getBoatGeos() {
  if (getBoatGeos.cache) return getBoatGeos.cache;
  const mk = (build) => {
    const parts = [];
    const add = (geo, x, y, z, hex, sx, sy, sz, ry) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry || 0, 0)), new THREE.Vector3(sx || 1, sy || 1, sz || 1));
      parts.push({ geo: geo, matrix: m, color: new THREE.Color(hex) });
    };
    build(add);
    return mergeParts(parts);
  };
  const box = new THREE.BoxGeometry(1, 1, 1), cone = new THREE.ConeGeometry(0.5, 1, 3), cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 6);
  getBoatGeos.cache = [
    mk(add => { add(box, 0, 0.18, 0, 0xf2f2f2, 0.6, 0.3, 2.0); add(cone, 0.0, 1.2, -0.1, 0xffffff, 1.0, 1.9, 0.08); add(cyl, 0, 0.9, 0, 0x8a6a3a, 0.05, 1.8, 0.05); }),
    mk(add => { add(box, 0, 0.2, 0, 0xc0392b, 0.8, 0.35, 2.6); add(box, 0, 0.55, 0.3, 0xf2f2f2, 0.6, 0.4, 0.9); add(cyl, 0.1, 0.95, 0.3, 0x333333, 0.1, 0.5, 0.1); }),
    mk(add => { add(box, 0, 0.5, 0, 0x2c3a4a, 2.2, 1.0, 9.0); add(box, 0, 1.4, 3.2, 0xf2f2f2, 1.6, 1.4, 1.8); [-2, 0, 2].forEach((z, i) => add(box, 0, 1.2, z, [0xc0392b, 0x2c5aa0, 0xe67e22][i], 1.6, 0.8, 1.4)); })
  ];
  return getBoatGeos.cache;
}

// ---------- Siluetas lejanas (colinas, mesas, chimeneas) ----------
function makeRidgeMesh(kind) {
  const W = 170;
  const pts = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const valley = (x) => 1 - 0.75 * Math.max(0, 1 - Math.abs(x + 10) / 40);        // hueco cerca del sol: no lo tapa
  if (kind === 'forest' || kind === 'coast') {
    const amp = kind === 'forest' ? 1 : 0.45;
    const p = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    for (let x = -W; x <= W; x += 3) {
      const h = (10 + 7 * Math.sin(x * 0.045 + p[0]) + 5 * Math.sin(x * 0.11 + p[1]) + 3 * Math.sin(x * 0.23 + p[2])) * amp * valley(x);
      pts.push([x, Math.max(1.5, h)]);
    }
  } else if (kind === 'snow') {                                      // picos altos y afilados
    const p = [rnd(0, 6), rnd(0, 6), rnd(0, 6)];
    for (let x = -W; x <= W; x += 3) {
      const tri = (v) => Math.abs(((v / Math.PI) % 2 + 2) % 2 - 1);                  // onda triangular 0..1
      const h = (6 + 22 * tri(x * 0.05 + p[0]) * (0.55 + 0.45 * tri(x * 0.13 + p[1])) + 5 * tri(x * 0.31 + p[2])) * valley(x);
      pts.push([x, Math.max(2, h)]);
    }
  } else if (kind === 'arid') {
    pts.push([-W, 1.5]);
    let x = -W;
    while (x < W) {
      const w = rnd(14, 30), h = rnd(7, 17) * valley(x + w / 2), gap = rnd(10, 26);
      pts.push([x, 1.5], [x + 3, Math.max(2.5, h)], [x + w - 3, Math.max(2.5, h)], [x + w, 1.5]);
      x += w + gap;
    }
    pts.push([W, 1.5]);
  } else {                                                          // industrial: bloques bajos y chimeneas
    let x = -W;
    pts.push([x, 1]);
    while (x < W) {
      const w = rnd(8, 18), h = rnd(3, 7) * valley(x + w / 2);
      pts.push([x, Math.max(2, h)], [x + w, Math.max(2, h)]);
      if (Math.random() < 0.55) {
        const cx = x + w * 0.5, ch = rnd(10, 22) * valley(cx);
        pts.push([cx - 0.8, Math.max(2, h)], [cx - 0.8, Math.max(4, ch)], [cx + 0.8, Math.max(4, ch)], [cx + 0.8, Math.max(2, h)]);
      }
      x += w;
    }
    pts.push([W, 1]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(-W, -3);
  pts.forEach(p => shape.lineTo(p[0], p[1]));
  shape.lineTo(W, -3);
  shape.closePath();
  const mat = new THREE.MeshBasicMaterial({ color: 0x4a6a6a, fog: false, transparent: true, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
  mesh.position.set(0, -1, -140);
  mesh.visible = false;
  scene.add(mesh);
  return mesh;
}

// ---------- Cartel de bienvenida a cada tramo (portico sobre la carretera) ----------
function makeGantrySigns() {
  const BI = getBiomeInfo();
  const out = {};
  BI.order.forEach(k => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#0a6b3a';
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 6;
    g.strokeRect(8, 8, 496, 112);
    g.fillStyle = '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'bold 26px Arial, sans-serif';
    g.fillText('ENTRANDO EM', 256, 36);
    g.font = 'bold 54px Arial, sans-serif';
    g.fillText(BI.info[k].label, 256, 84);
    const t = new THREE.CanvasTexture(c);
    setSRGB(t);
    out[k] = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.35, roughness: 0.6 });
  });
  return out;
}

function buildBiomeScenery(bs) {
  const BI = getBiomeInfo();
  const T = getTerrainShared();
  const n = 7;                                             // 7 teselas por lado: de z=+48 hasta z=-176
  [-1, 1].forEach(side => {
    for (let i = 0; i < n; i++) {
      const root = new THREE.Group();
      const inner = new THREE.Mesh(T.innerGeo, T.mats.grass);
      const outer = new THREE.Mesh(T.outerGeo, T.mats.grass);
      inner.position.set(side * 20.5, 0, 0);
      outer.position.set(side * 94, 0, 0);
      inner.scale.x = outer.scale.x = side;                // el lado izquierdo es el espejo (mismas UV en metros)
      inner.receiveShadow = true;
      outer.receiveShadow = true;
      root.position.y = -0.53;
      root.add(inner);
      root.add(outer);
      const boat = new THREE.Mesh(getBoatGeos()[0], new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
      boat.visible = false;
      root.add(boat);
      scene.add(root);
      bs.tiles.push({ root: root, inner: inner, outer: outer, boat: boat, side: side, i: i, k: 0 });
    }
  });
  // Portico
  const B = createBatcher();
  const steel = getFlatMat(0x6a7078);
  [-1, 1].forEach(s => B.add(new THREE.BoxGeometry(0.18, 5.4, 0.18), steel, { x: s * 3.75, y: 2.7 }));
  B.add(new THREE.BoxGeometry(7.7, 0.2, 0.2), steel, { y: 5.4 });
  const gantry = new THREE.Group();
  B.build().forEach(it => gantry.add(new THREE.Mesh(it.geo, it.mat)));
  const signs = makeGantrySigns();
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), signs.city);
  panel.position.set(0, 4.55, 0.12);
  gantry.add(panel);
  gantry.position.y = -0.5;
  scene.add(gantry);
  bs.gantry = { obj: gantry, panel: panel, signs: signs, sB: BI.SEG };
  // Siluetas lejanas
  ['forest', 'coast', 'industrial', 'arid', 'snow'].forEach(k => bs.ridges.push({ kind: k, base: new THREE.Color({ forest: 0x3a5a52, coast: 0x4a6a8a, industrial: 0x44484e, arid: 0xa0603a, snow: 0xd2e0ee }[k]), mesh: makeRidgeMesh(k) }));
  bs.snow = makeSnowfall();
  bs.ready = true;
}

// ---------- Nevada (v3.9): copos que caen alrededor de la camara dentro del tramo de nieve ----------
function makeSnowfall() {
  const N = 900;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  setSRGB(tex);
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 36;
    pos[i * 3 + 1] = -0.5 + Math.random() * 13;
    pos[i * 3 + 2] = 8 - Math.random() * 80;
    vel[i * 3] = (Math.random() - 0.5) * 0.01;               // deriva lateral
    vel[i * 3 + 1] = 0.018 + Math.random() * 0.03;           // caida
    vel[i * 3 + 2] = Math.random() * Math.PI * 2;            // fase del vaiven
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.16, map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, sizeAttenuation: true });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.visible = false;
  pts.renderOrder = 8;
  scene.add(pts);
  return { pts: pts, N: N, vel: vel };
}

function updateSnowfall(bs, worldSpeed) {
  const S = bs.snow;
  if (!S) return;
  const mix = bs.snowMix || 0;
  S.pts.visible = mix > 0.02;
  if (!S.pts.visible) return;
  S.pts.material.opacity = 0.9 * mix;
  const q = (typeof perfGov !== 'undefined' && perfGov) ? perfGov.level : 0;
  const n = q >= 3 ? 220 : q === 2 ? 480 : S.N;               // con mala calidad caen menos copos
  S.pts.geometry.setDrawRange(0, n);
  const a = S.pts.geometry.attributes.position, p = a.array, v = S.vel;
  const t = Date.now() / 1000;
  for (let i = 0; i < n; i++) {
    const k = i * 3;
    p[k] += v[k] + Math.sin(t * 1.3 + v[k + 2]) * 0.004;
    p[k + 1] -= v[k + 1];
    p[k + 2] += worldSpeed;                                   // el mundo avanza hacia la camara
    if (p[k + 1] < -0.5) { p[k + 1] = 12.5; p[k] = (Math.random() - 0.5) * 36; }
    if (p[k + 2] > 9) { p[k + 2] = -70; p[k] = (Math.random() - 0.5) * 36; p[k + 1] = -0.5 + Math.random() * 13; }
  }
  a.needsUpdate = true;
}

// Tinte frio de cielo y niebla dentro del tramo de nieve (se aplica despues de fijar el cielo por nivel de calor)
function applySnowTint(heatLevel) {
  const bs = getBiomeState();
  const m = bs.snowMix || 0;
  if (m < 0.01) return;
  const col = heatLevel >= 4 ? 0x1c2a44 : heatLevel >= 3 ? 0x8a7a80 : 0xc4d8ea;
  if (!applySnowTint.c) applySnowTint.c = new THREE.Color();
  applySnowTint.c.setHex(col);
  if (scene.fog) scene.fog.color.lerp(applySnowTint.c, 0.55 * m);
  if (scene.background && scene.background.isColor) scene.background.lerp(applySnowTint.c, 0.35 * m);
}

// Para probar: en la consola del navegador (F12) escribe jumpToBiome('snow') (city, coast, forest, snow, industrial, arid)
function jumpToBiome(name) {
  const bs = getBiomeState(), BI = getBiomeInfo();
  const i = BI.order.indexOf(name);
  if (i < 0) { console.log('Tramos: ' + BI.order.join(', ')); return; }
  bs.startDist = BI.SEG * i + 10;
  clearWorld();
  populateWorld();
  bs.startDist = 0;
}

function coastSide(idx) {
  return Math.floor(idx / getBiomeInfo().order.length) % 2 === 0 ? 1 : -1;     // el mar cambia de lado en cada vuelta
}

function assignTile(bs, t) {
  const BI = getBiomeInfo();
  const T = getTerrainShared();
  const s = (t.k + 0.5) * BI.TL;
  const biome = biomeAt(s), idx = biomeIndex(s);
  const kind = BI.info[biome].ground;
  t.inner.material = T.mats[kind];
  const sea = biome === 'coast' && t.side === coastSide(idx);
  t.outer.material = sea ? T.sea : T.mats[kind];
  t.outer.position.y = 0;                                  // el mar a ras de la arena (por encima del cesped base)
  t.boat.visible = false;
  if (sea && Math.random() < 0.7) {
    const geos = getBoatGeos();
    const gi = Math.random() < 0.15 ? 2 : Math.floor(Math.random() * 2);
    t.boat.geometry = geos[gi];
    t.boat.position.set(t.side * (gi === 2 ? 135 : 55 + Math.random() * 60), -0.02, (Math.random() - 0.5) * 20);
    t.boat.rotation.y = Math.random() < 0.5 ? 0 : Math.PI;
    t.boat.visible = true;
  }
}

function resetBiomes() {
  const bs = getBiomeState();
  const BI = getBiomeInfo();
  if (!bs.ready) buildBiomeScenery(bs);
  bs.dist = bs.startDist || 0;
  bs.snowMix = biomeAt(bs.dist + 25) === 'snow' ? 1 : 0;
  bs.tiles.forEach(t => {
    t.k = Math.floor(bs.dist / BI.TL) - 2 + t.i;
    assignTile(bs, t);
    t.root.position.z = bs.dist - (t.k + 0.5) * BI.TL;
  });
  bs.gantry.sB = (Math.floor(bs.dist / BI.SEG) + 1) * BI.SEG;
  bs.gantry.panel.material = bs.gantry.signs[biomeAt(bs.gantry.sB)];
  bs.ridges.forEach(r => { r.mesh.material.opacity = 0; r.mesh.visible = false; });
}

function updateBiomes(worldSpeed) {
  const bs = getBiomeState();
  if (!bs.ready) resetBiomes();
  const BI = getBiomeInfo();
  bs.dist += worldSpeed;

  // Terreno: cada tesela esta anclada a su coordenada s; al pasar la camara salta al final de la fila con el suelo del bioma que toca
  bs.tiles.forEach(t => {
    let z = bs.dist - (t.k + 0.5) * BI.TL;
    let guard = 0;
    while (z > BI.TL * 1.5 && guard++ < 8) {
      t.k += 7;
      assignTile(bs, t);
      z = bs.dist - (t.k + 0.5) * BI.TL;
    }
    t.root.position.z = z;
  });
  const T = getTerrainShared();
  T.seaTex.offset.x += 0.0004;
  T.seaTex.offset.y += 0.0002;

  // Portico de bienvenida: se coloca en la frontera del siguiente tramo
  const G = bs.gantry;
  let gz = bs.dist - G.sB;
  if (gz > 14) {
    G.sB += BI.SEG;
    G.panel.material = G.signs[biomeAt(G.sB)];
    gz = bs.dist - G.sB;
  }
  G.obj.position.z = gz;

  // Siluetas lejanas segun el bioma que hay en el horizonte
  const far = biomeAt(bs.dist + 140);
  const fog = scene.fog ? scene.fog.color : null;
  bs.ridges.forEach(r => {
    const target = r.kind === far ? 1 : 0;
    r.mesh.material.opacity += (target - r.mesh.material.opacity) * 0.03;
    r.mesh.visible = r.mesh.material.opacity > 0.02;
    if (r.mesh.visible && fog) r.mesh.material.color.copy(r.base).lerp(fog, 0.45);
  });

  // Reglas por bioma: que elementos urbanos aparecen en cada tramo (por su s, constante mientras estan en pantalla)
  const rule = (z) => BI.info[biomeAt(bs.dist - z)].rules;
  streetLamps.forEach(l => { l.visible = rule(l.position.z).lamps; });
  pedestrians.forEach(p => { p.visible = rule(p.position.z).peds; });
  crosswalks.forEach(c => { c.visible = rule(c.position.z).cross; });
  trafficLights.forEach(l => { l.visible = rule(l.position.z).lights; });
  billboards.forEach(b => { b.visible = rule(b.position.z).bill; });
  busStops.forEach(b => { b.visible = rule(b.position.z).stops; });

  // Niebla segun el bioma que se ve de frente (mata cerrada = mas neblina; sertao = aire limpio)
  if (scene.fog) {
    const target = BI.info[biomeAt(bs.dist + 60)].fogFar;
    scene.fog.far += (target - scene.fog.far) * 0.02;
  }

  // Nevada: aparece al acercarse al tramo de nieve y se retira al salir de el
  bs.snowMix += ((biomeAt(bs.dist + 25) === 'snow' ? 1 : 0) - (bs.snowMix || 0)) * 0.03;
  updateSnowfall(bs, worldSpeed);

  // Humo de las chimeneas de la zona industrial
  buildings.forEach(b => {
    const sm = b.userData.smoke;
    if (sm && b.position.z > -90 && b.position.z < 5 && Math.random() < 0.06) {
      fxSpawn('smoke', b.position.x + sm.x, b.position.y + sm.y, b.position.z + sm.z,
        (Math.random() - 0.5) * 0.004, 0.012 + Math.random() * 0.008, 0, 90, 0.9, 3.4, 0x9aa0a6, 0);
    }
  });
}

// ============================================================
// LOTES DE CADA BIOMA (sustituyen a los edificios al reciclarse en otro tramo)
// ============================================================
function getFlatMat(hex, flat) {
  const c = getFlatMat.cache || (getFlatMat.cache = {});
  const key = hex + (flat ? 'f' : '');
  return c[key] || (c[key] = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, flatShading: !!flat }));
}

function getLotMat(flat) {
  const c = getLotMat.cache || (getLotMat.cache = {});
  const k = flat ? 'f' : 's';
  return c[k] || (c[k] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: !!flat }));
}

// Batcher que convierte los materiales de color liso en color por vertice: cada lote queda en 1-2 mallas
function createLotBatcher() {
  const B0 = createBatcher();
  const plain = (m) => m && m.isMeshStandardMaterial && !m.map && !m.transparent && m.side === THREE.FrontSide &&
    m.emissive.getHex() === 0 && m.metalness === 0 && !m.vertexColors;
  return {
    add(geo, mat, o) {
      if (plain(mat)) B0.add(geo, getLotMat(mat.flatShading), Object.assign({}, o, { color: mat.color }));
      else B0.add(geo, mat, o);
    },
    build() { return B0.build(); }
  };
}

// Caja con fachada de ventanas (misma textura que los edificios de la ciudad)
function makeFacadeBox(width, height, depth, wallMat) {
  const shared = getFacadeShared();
  const geo = new THREE.BoxGeometry(width, height, depth);
  applyFacadeUV(geo, width, height, depth);
  regroupFacadeBox(geo);   // 2 llamadas (paredes + techo/suelo) en vez de 6
  const mesh = new THREE.Mesh(geo, [wallMat, shared.roofMat]);
  mesh.position.y = height / 2;
  return mesh;
}

function addBatchTo(group, B, cast) {
  B.build().forEach(it => {
    const m = new THREE.Mesh(it.geo, it.mat);
    m.castShadow = !!cast;
    group.add(m);
  });
}

// Partes de arboles dentro de un lote (misma forma que los del borde de la carretera)
function addConiferParts(B, s, ox, oz, sc) {
  B.add(s.trunkGeo, s.trunkMat, { x: ox, z: oz, y: 0.3 * sc, sx: 0.8 * sc, sy: 0.6 * sc, sz: 0.8 * sc });
  const tiers = 3 + Math.floor(Math.random() * 2);
  for (let i = 0; i < tiers; i++) {
    const r = (0.8 - i * 0.14) * sc;
    B.add(s.coneGeo, s.coniferMats[Math.min(i, s.coniferMats.length - 1)], { x: ox, z: oz, y: (0.75 + i * 0.42) * sc, sx: r, sy: 0.75 * sc, sz: r });
  }
}

function addSnowPineParts(B, s, ox, oz, sc) {
  B.add(s.trunkGeo, s.trunkMat, { x: ox, z: oz, y: 0.3 * sc, sx: 0.8 * sc, sy: 0.6 * sc, sz: 0.8 * sc });
  const tiers = 3 + Math.floor(Math.random() * 2);
  for (let i = 0; i < tiers; i++) {
    const r = (0.8 - i * 0.14) * sc, y = (0.75 + i * 0.42) * sc;
    B.add(s.coneGeo, s.coniferMats[Math.min(i, s.coniferMats.length - 1)], { x: ox, z: oz, y: y, sx: r, sy: 0.75 * sc, sz: r });
    B.add(s.coneGeo, getFlatMat(0xf4f9fd, true), { x: ox, z: oz, y: y + 0.13 * sc, sx: r * 0.82, sy: 0.5 * sc, sz: r * 0.82 });
  }
}

function addBroadParts(B, s, ox, oz, sc) {
  B.add(s.trunkGeo, s.trunkMat, { x: ox, z: oz, y: 0.55 * sc, sy: 1.1 * sc, sx: sc, sz: sc });
  for (let i = 0; i < 3; i++) {
    const size = (0.5 + Math.random() * 0.3) * sc;
    B.add(s.foliageGeos[i % s.foliageGeos.length], s.foliageMats[Math.floor(Math.random() * s.foliageMats.length)], {
      x: ox + (Math.random() - 0.5) * 0.6 * sc, y: (1.2 + i * 0.18 + Math.random() * 0.2) * sc, z: oz + (Math.random() - 0.5) * 0.5 * sc,
      ry: Math.random() * Math.PI, sx: size, sy: size, sz: size
    });
  }
}

function addSaguaroParts(B, ox, oz, sc) {
  const green = getFlatMat(0x4f7a3a);
  B.add(new THREE.CylinderGeometry(0.16, 0.2, 1.8, 8), green, { x: ox, z: oz, y: 0.9 * sc, sx: sc, sy: sc, sz: sc });
  [-1, 1].forEach((sd, i) => {
    if (i === 1 && Math.random() < 0.4) return;
    B.add(new THREE.CylinderGeometry(0.1, 0.1, 0.55, 8), green, { x: ox + sd * 0.38 * sc, z: oz, y: (0.8 + i * 0.1) * sc, rz: Math.PI / 2, sx: sc, sy: sc, sz: sc });
    B.add(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 8), green, { x: ox + sd * 0.66 * sc, z: oz, y: (1.1 + i * 0.1) * sc, sx: sc, sy: sc, sz: sc });
  });
}

// Lote de un bioma que no es la ciudad. Origen en el suelo (y = -0.5); userData: biome, row, side, d (profundidad en z)
function makeBiomeLot(biome, row, side) {
  const lot = new THREE.Group();
  const B = createLotBatcher();
  const back = row === 'back';
  const R = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const toward = -side;                                    // hacia la carretera
  const rs = getRoadsideShared();
  const shared = getFacadeShared();
  let d = 3, halfW = 1.5, innerX = back ? R(18, 24) : R(9, 11.5);
  let cast = false;

  if (biome === 'coast') {
    if (back) {                                            // hotel de playa
      halfW = 2.0; d = 4.2; innerX = R(15, 19);
      lot.add(Object.assign(makeFacadeBox(3.6, R(5, 8.5), 4.0, pick([shared.mats[3], shared.mats[3], shared.mats[5], shared.mats[2]])), {}));
    } else {
      const r = Math.random();
      if (r < 0.45) {                                      // quiosque con sombrillas
        halfW = 1.7; d = 3.0;
        B.add(new THREE.BoxGeometry(1.6, 0.8, 1.6), getFlatMat(pick([0xf4ede0, 0xfce8c0, 0xbfe3ef, 0xf7c6c0])), { y: 0.4 });
        B.add(new THREE.ConeGeometry(1.3, 0.8, 4), getFlatMat(0xb8924a), { y: 1.2, ry: Math.PI / 4 });
        B.add(new THREE.BoxGeometry(0.5, 0.06, 1.6), getFlatMat(0x8a5a2a), { x: toward * 1.0, y: 0.7 });
        [-1, 1].forEach(z => {
          B.add(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 5), getFlatMat(0xdddddd), { x: toward * 1.3, z: z * 0.9, y: 0.5 });
          B.add(new THREE.ConeGeometry(0.5, 0.22, 10), getFlatMat(pick([0xe84a4a, 0x3a6ae8, 0xf2c230, 0x3ab86a])), { x: toward * 1.3, z: z * 0.9, y: 1.05 });
        });
        B.add(new THREE.BoxGeometry(0.35, 0.05, 0.9), getFlatMat(0xf2f2f2), { x: toward * 1.5, y: 0.12 });
      } else if (r < 0.8) {                                // casa blanca de playa
        halfW = 1.5; d = 3.0;
        lot.add(makeFacadeBox(2.4, R(1.9, 2.8), 2.6, shared.mats[3]));
        B.add(new THREE.BoxGeometry(0.06, 0.8, 0.5), getFlatMat(pick([0x2c5aa0, 0xc0392b, 0x2e7d4f])), { x: toward * 1.22, y: 0.4 });
      } else {                                             // sombrillas y tumbonas
        halfW = 1.8; d = 3.4;
        for (let i = 0; i < 5; i++) {
          const x = R(-1.4, 1.4), z = R(-1.4, 1.4);
          B.add(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 5), getFlatMat(0xdddddd), { x: x, z: z, y: 0.5 });
          B.add(new THREE.ConeGeometry(0.5, 0.22, 10), getFlatMat(pick([0xe84a4a, 0x3a6ae8, 0xf2c230, 0x3ab86a, 0xf2f2f2])), { x: x, z: z, y: 1.05 });
        }
        for (let i = 0; i < 3; i++) B.add(new THREE.BoxGeometry(0.35, 0.05, 0.9), getFlatMat(0xf2f2f2), { x: R(-1.4, 1.4), z: R(-1.4, 1.4), y: 0.12 });
      }
    }
  } else if (biome === 'forest') {
    if (back) {                                            // colinas cubiertas de mata
      halfW = 10; d = 16; innerX = R(26, 34);
      B.add(new THREE.ConeGeometry(R(9, 14), R(7, 14), 6), getFlatMat(pick([0x2f4a2c, 0x36553a, 0x2a4230]), true), { y: 3, ry: Math.random() * 3 });
    } else {                                               // grupo de arboles
      halfW = 3.2; d = 6.4; innerX = R(7, 10);
      const n = 5 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const sc = R(0.9, 1.5), ox = R(-2.6, 2.6), oz = R(-2.8, 2.8);
        if (Math.random() < 0.6) addConiferParts(B, rs, ox, oz, sc); else addBroadParts(B, rs, ox, oz, sc);
      }
      cast = true;
    }
  } else if (biome === 'snow') {
    const WHITE = getFlatMat(0xf4f9fd, true);
    if (back) {                                            // montanas nevadas
      halfW = 11; d = 18; innerX = R(26, 36);
      const hh = R(10, 18), rr = R(8, 13), ry0 = Math.random() * 3;
      B.add(new THREE.ConeGeometry(rr, hh, 6), getFlatMat(pick([0x7f8ea0, 0x74869a, 0x8a96a6]), true), { y: hh / 2, ry: ry0 });
      B.add(new THREE.ConeGeometry(rr * 0.5, hh * 0.46, 6), WHITE, { y: hh - hh * 0.23 + 0.02, ry: ry0 });
    } else {
      const r = Math.random();
      if (r < 0.5) {                                       // grupo de pinos con nieve
        halfW = 3.0; d = 6.0; innerX = R(7, 10);
        const n = 4 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) addSnowPineParts(B, rs, R(-2.4, 2.4), R(-2.6, 2.6), R(0.9, 1.5));
        cast = true;
      } else if (r < 0.72) {                               // cabana con techo nevado y ventana encendida
        halfW = 1.9; d = 3.4; innerX = R(8.5, 11);
        B.add(new THREE.BoxGeometry(2.6, 0.1, 2.4), WHITE, { y: 0.05 });
        B.add(new THREE.BoxGeometry(2.2, 1.1, 2.0), getFlatMat(pick([0x7a4e2a, 0x8a5a30, 0x6b4426])), { y: 0.65 });
        B.add(new THREE.ConeGeometry(1.75, 0.95, 4), WHITE, { y: 1.67, ry: Math.PI / 4, sx: 1.12, sz: 1.0 });
        B.add(new THREE.BoxGeometry(0.28, 0.7, 0.28), getFlatMat(0x6a5a50), { x: 0.5, y: 1.9, z: -0.4 });
        B.add(new THREE.BoxGeometry(0.34, 0.08, 0.34), WHITE, { x: 0.5, y: 2.28, z: -0.4 });
        B.add(new THREE.BoxGeometry(0.06, 0.75, 0.42), getFlatMat(0x3a2414), { x: toward * 1.12, y: 0.45, z: -0.45 });
        B.add(new THREE.BoxGeometry(0.06, 0.32, 0.36), getFlatMat(0xffd27a), { x: toward * 1.12, y: 0.75, z: 0.55 });
      } else if (r < 0.86) {                               // munecos de nieve
        halfW = 1.2; d = 2.6; innerX = R(7.5, 10);
        const n = 1 + Math.floor(Math.random() * 2);
        for (let i = 0; i < n; i++) {
          const z = (i - (n - 1) / 2) * 1.3, sc = R(0.85, 1.15);
          B.add(new THREE.SphereGeometry(0.42 * sc, 10, 8), WHITE, { z: z, y: 0.4 * sc });
          B.add(new THREE.SphereGeometry(0.31 * sc, 10, 8), WHITE, { z: z, y: 0.98 * sc });
          B.add(new THREE.SphereGeometry(0.23 * sc, 10, 8), WHITE, { z: z, y: 1.4 * sc });
          B.add(new THREE.CylinderGeometry(0.15 * sc, 0.15 * sc, 0.2 * sc, 8), getFlatMat(0x222222), { z: z, y: 1.7 * sc });
          B.add(new THREE.ConeGeometry(0.04, 0.26, 5), getFlatMat(0xff7a1a), { x: toward * 0.27 * sc, z: z, y: 1.4 * sc, rz: toward > 0 ? -Math.PI / 2 : Math.PI / 2 });
          B.add(new THREE.BoxGeometry(0.5 * sc, 0.07, 0.42 * sc), getFlatMat(pick([0xc0392b, 0x2c5aa0])), { z: z, y: 1.17 * sc });
        }
      } else {                                             // rocas con nieve
        halfW = 1.8; d = 3.4; innerX = R(8, 11);
        const n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const sc = R(0.45, 0.95), x = R(-1.2, 1.2), z = R(-1.4, 1.4), ry = Math.random() * 3;
          B.add(new THREE.IcosahedronGeometry(1, 0), getFlatMat(0x7d8896, true), { x: x, z: z, y: 0.3 * sc, sx: sc * 1.2, sy: sc * 0.75, sz: sc, ry: ry });
          B.add(new THREE.IcosahedronGeometry(1, 0), WHITE, { x: x, z: z, y: 0.3 * sc + 0.2 * sc, sx: sc * 1.0, sy: sc * 0.5, sz: sc * 0.85, ry: ry });
        }
      }
    }
  } else if (biome === 'industrial') {
    if (back) {
      innerX = R(16, 21);
      if (Math.random() < 0.55) {                          // fabrica con chimeneas
        halfW = 3.0; d = 6.0;
        B.add(new THREE.BoxGeometry(5.4, R(2.6, 3.8), 5.6), getFlatMat(0x5a5f66), { y: 1.6 });
        [-1, 1].forEach(s => {
          for (let k = 0; k < 6; k++) B.add(new THREE.CylinderGeometry(0.42, 0.46, 1.4, 8), getFlatMat(k % 2 ? 0xf2f2f2 : 0xc0392b), { x: s * 1.6, z: -1.0, y: 3.5 + k * 1.4 });
        });
        lot.userData.smoke = { x: -1.6 * (Math.random() < 0.5 ? 1 : -1), y: 12.2, z: -1.0 };
      } else {                                             // grua portuaria
        halfW = 3.0; d = 6.0;
        const orange = getFlatMat(0xe67e22);
        [-1, 1].forEach(z => [-1, 1].forEach(x => B.add(new THREE.BoxGeometry(0.25, 5.4, 0.25), orange, { x: x * 1.2, z: z * 2.2, y: 2.7 })));
        B.add(new THREE.BoxGeometry(2.8, 0.3, 5.4), orange, { y: 5.4 });
        B.add(new THREE.BoxGeometry(0.2, 0.2, 7.5), orange, { x: toward * 1.5, y: 5.8, z: 0 });
      }
    } else {
      const r = Math.random();
      if (r < 0.35) {                                      // nave industrial
        halfW = 2.0; d = 4.2;
        const col = pick([0xb9c0c8, 0x8fa0b0, 0xc8b9a8, 0xa0a8b0]);
        B.add(new THREE.BoxGeometry(3.4, 1.7, 3.8), getFlatMat(col), { y: 0.85 });
        B.add(new THREE.BoxGeometry(3.5, 0.12, 3.9), getFlatMat(0x555a60), { y: 1.76 });
        [-0.8, 0.8].forEach(z => B.add(new THREE.BoxGeometry(0.06, 1.0, 0.9), getFlatMat(0x2a2f35), { x: toward * 1.72, z: z, y: 0.5 }));
        B.add(new THREE.BoxGeometry(3.42, 0.2, 3.82), getFlatMat(pick([0xc0392b, 0x2c5aa0, 0x2e7d4f])), { y: 1.5 });
        if (Math.random() < 0.3) {                         // nave con chimenea
          for (let k = 0; k < 5; k++) B.add(new THREE.CylinderGeometry(0.3, 0.33, 1.3, 8), getFlatMat(k % 2 ? 0xf2f2f2 : 0xc0392b), { x: -toward * 1.0, z: 1.2, y: 2.4 + k * 1.3 });
          lot.userData.smoke = { x: -toward * 1.0, y: 9.2, z: 1.2 };
        }
      } else if (r < 0.6) {                                // silos
        halfW = 1.8; d = 3.8;
        [-1.2, 0, 1.2].forEach(z => {
          B.add(new THREE.CylinderGeometry(0.55, 0.55, 3.2, 12), getFlatMat(0xd8dde2), { z: z, y: 1.6 });
          B.add(new THREE.ConeGeometry(0.58, 0.5, 12), getFlatMat(0x9aa4ad), { z: z, y: 3.45 });
        });
        B.add(new THREE.BoxGeometry(0.15, 0.15, 3.0), getFlatMat(0x555a60), { y: 2.8 });
      } else if (r < 0.75) {                               // deposito
        halfW = 1.9; d = 3.8;
        B.add(new THREE.CylinderGeometry(1.5, 1.5, 1.5, 16), getFlatMat(0xe6e8ea), { y: 0.75 });
        B.add(new THREE.CylinderGeometry(1.5, 1.5, 0.12, 16), getFlatMat(0x9aa4ad), { y: 1.56 });
        B.add(new THREE.BoxGeometry(0.1, 1.6, 0.35), getFlatMat(0x555a60), { x: toward * 1.55, y: 0.8 });
      } else {                                             // contenedores apilados
        halfW = 1.6; d = 4.0;
        const cols = [0xc0392b, 0x2c5aa0, 0x2e7d4f, 0xe67e22, 0x7f8c8d, 0xf2c230];
        [-0.35, 0.35].forEach(x => [-1.3, 0, 1.3].forEach(z => {
          const h = 1 + Math.floor(Math.random() * 3);
          for (let y = 0; y < h; y++) B.add(new THREE.BoxGeometry(0.5, 0.48, 1.2), getFlatMat(pick(cols)), { x: x, z: z, y: 0.25 + y * 0.5 });
        }));
      }
    }
  } else if (biome === 'arid') {
    if (back) {                                            // mesas de roca
      halfW = 9; d = 16; innerX = R(26, 34);
      const hh = R(5, 9), rr = R(5, 8);
      B.add(new THREE.CylinderGeometry(rr, rr * 1.25, hh, 7), getFlatMat(0xa65a38, true), { y: hh / 2 });
      B.add(new THREE.CylinderGeometry(rr * 0.98, rr * 1.0, hh * 0.18, 7), getFlatMat(0xc2784c, true), { y: hh * 0.86 });
      B.add(new THREE.ConeGeometry(rr * 1.7, hh * 0.5, 7), getFlatMat(0x8a4a2e, true), { y: hh * 0.25 });
    } else {
      const r = Math.random();
      if (r < 0.35) {                                      // saguaros
        halfW = 1.2; d = 2.4;
        const n = 1 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) addSaguaroParts(B, R(-0.6, 0.6), R(-0.9, 0.9), R(0.8, 1.3));
      } else if (r < 0.55) {                               // agaves y cactus de barril
        halfW = 1.5; d = 3.0;
        for (let i = 0; i < 5; i++) {
          const x = R(-1.2, 1.2), z = R(-1.2, 1.2), s = R(0.5, 1);
          B.add(new THREE.SphereGeometry(0.28, 8, 6), getFlatMat(0x5a8a4a), { x: x, z: z, y: 0.2 * s, sx: s, sy: 0.8 * s, sz: s });
          for (let k = 0; k < 4; k++) B.add(new THREE.ConeGeometry(0.06, 0.5 * s, 4), getFlatMat(0x7aa05a), { x: x, z: z, y: 0.3 * s, ry: k * 1.57, rz: 0.7 });
        }
      } else if (r < 0.82) {                               // rocas
        halfW = 1.8; d = 3.4;
        const n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const s = R(0.4, 0.9);
          B.add(new THREE.IcosahedronGeometry(1, 0), getFlatMat(pick([0x8a5a3a, 0x9a7a5a, 0x7a4a2a]), true), { x: R(-1.2, 1.2), z: R(-1.4, 1.4), y: 0.3 * s, sx: s * 1.2, sy: s * 0.7, sz: s, ry: Math.random() * 3 });
        }
      } else {                                             // casa de adobe
        halfW = 1.7; d = 3.2;
        B.add(new THREE.BoxGeometry(2.6, 1.2, 2.4), getFlatMat(0xd2a679), { y: 0.6 });
        B.add(new THREE.BoxGeometry(2.8, 0.12, 2.6), getFlatMat(0xa0724a), { y: 1.26 });
        B.add(new THREE.BoxGeometry(0.06, 0.7, 0.45), getFlatMat(0x3a2a1a), { x: toward * 1.32, y: 0.35 });
        B.add(new THREE.BoxGeometry(0.06, 0.3, 0.3), getFlatMat(0x3a2a1a), { x: toward * 1.32, y: 0.8, z: 0.7 });
      }
    }
  }
  addBatchTo(lot, B, cast);
  lot.position.set(side * (innerX + halfW), -0.5, 0);
  lot.userData.biome = biome;
  lot.userData.row = row;
  lot.userData.side = side;
  lot.userData.d = d;
  return lot;
}

function disposeLot(b) {
  b.traverse(o => { if (o.geometry) o.geometry.dispose(); });
}

// Un lote (edificio o escena de bioma) para la posicion z: el bioma se decide por su coordenada en la carretera
function makeLot(z, row, side, biome) {
  biome = biome || biomeAtZ(z);
  if (biome === 'city') return makeBuilding(z, row, side);
  const lot = makeBiomeLot(biome, row, side);
  lot.position.z = z;
  return lot;
}

function spawnBuilding(z, row, side) {
  row = row || 'front';
  if (!side) side = Math.random() < 0.5 ? -1 : 1;
  const b = makeLot(z, row, side);
  scene.add(b);
  buildings.push(b);
  return b;
}

// Reciclado: el lote pasa al final de su fila (mismo lado y fila). Si alli toca otro bioma, se sustituye por un lote de ese bioma.
function recycleBuilding(b) {
  const u = b.userData;
  const oldBiome = u.biome || 'city';
  let m = null;
  buildings.forEach(o => {
    if (o !== b && o.userData.row === u.row && o.userData.side === u.side && (m === null || o.position.z < m.position.z)) m = o;
  });
  const gapFor = (biome, row) => biome === 'city' ? (row === 'back' ? 1.5 + Math.random() * 4 : 1.2 + Math.random() * 2.3)
    : (row === 'back' ? 3 + Math.random() * 9 : 2 + Math.random() * 7);
  const zFor = (dd, gap) => (m ? m.position.z - m.userData.d / 2 : -90) - dd / 2 - gap;
  const z = zFor(u.d, gapFor(oldBiome, u.row));
  const biome = biomeAtZ(z);
  if (biome === 'city' && oldBiome === 'city') {           // igual que antes: otra fachada
    b.position.z = z;
    const shared = getFacadeShared();
    const wall = shared.mats[Math.floor(Math.random() * shared.mats.length)];
    b.material = [wall, shared.roofMat];
    return;
  }
  const nb = makeLot(z, u.row, u.side, biome);             // otro lote (variedad o cambio de tramo)
  nb.position.z = zFor(nb.userData.d, gapFor(biome, u.row));
  const i = buildings.indexOf(b);
  scene.add(nb);
  buildings[i] = nb;
  scene.remove(b);
  disposeLot(b);
}

// ---------- Arboles por bioma ----------
function buildCactus(group, s) {
  const B = createLotBatcher();
  addSaguaroParts(B, 0, 0, 1);
  addTreeMeshes(group, B);
}

function buildDeadTree(group, s) {
  const B = createLotBatcher();
  const bark = getFlatMat(0x6b5a48);
  B.add(new THREE.CylinderGeometry(0.07, 0.13, 1.6, 6), bark, { y: 0.8 });
  for (let i = 0; i < 3; i++) {
    B.add(new THREE.CylinderGeometry(0.03, 0.06, 0.8, 5), bark, { x: (i - 1) * 0.28, y: 1.35 + i * 0.1, rz: (i - 1) * -0.9, ry: i });
  }
  addTreeMeshes(group, B);
}

function clearGroup(group) {
  for (let i = group.children.length - 1; i >= 0; i--) {
    const c = group.children[i];
    group.remove(c);
    c.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}

// Rellena un arbol segun el bioma; devuelve false si en ese tramo no debe verse
function fillTree(group, biome) {
  const s = getRoadsideShared();
  const r = Math.random();
  group.userData.biome = biome;
  group.scale.setScalar(0.85 + Math.random() * 0.5);
  if (biome === 'coast') {
    if (r < 0.72) buildPalm(group, s); else buildBroadleaf(group, s);
  } else if (biome === 'forest') {
    if (r < 0.55) buildConifer(group, s); else buildBroadleaf(group, s);
  } else if (biome === 'industrial') {
    buildBroadleaf(group, s);
    group.scale.multiplyScalar(0.75);
    return r < 0.4;
  } else if (biome === 'snow') {
    if (r < 0.85) buildSnowPine(group, s); else buildDeadTree(group, s);
  } else if (biome === 'arid') {
    if (r < 0.5) buildCactus(group, s); else if (r < 0.8) buildDeadTree(group, s); else return false;
  } else {
    if (r < 0.3) buildConifer(group, s);
    else if (r < 0.8) buildBroadleaf(group, s);
    else buildPalm(group, s);
  }
  return true;
}

function spawnTree(z) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const distance = 0.7 + Math.random() * 4;
  const group = new THREE.Group();
  group.visible = fillTree(group, biomeAtZ(z));
  group.rotation.y = Math.random() * Math.PI * 2;
  group.position.set(side * (4.5 + distance), -0.5, z);
  scene.add(group);
  trees.push(group);
}

function recycleTree(t) {
  t.position.z = -80 - Math.random() * 20;
  t.position.x = (Math.random() < 0.5 ? -1 : 1) * (5.2 + Math.random() * 4);
  clearGroup(t);
  t.visible = fillTree(t, biomeAtZ(t.position.z));
  t.rotation.y = Math.random() * Math.PI * 2;
}

// ============================================================
// ACTUALIZAR ESCENA
// ============================================================
// ============================================================
// HELICOPTEROS (v3.7): vuelan delante; un foco blanco te sigue por la carretera, se pone ROJO al bloquearse y
// despues cae un impacto en el circulo. El servidor manda state.helis[{id,x,y,tx,phase,lockFrac,r}].
// ============================================================
function createHelicopter() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  const navy = new THREE.MeshStandardMaterial({ color: 0x2c4fb0, roughness: 0.4, metalness: 0.3, emissive: 0x0a1840, emissiveIntensity: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f4fa, roughness: 0.5, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.6, metalness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x6fb8ff, emissive: 0x1a4a88, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.6 });
  const add = (geo, mat, x, y, z, sx, sy, sz) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); if (sx) m.scale.set(sx, sy, sz); body.add(m); return m;
  };
  add(new THREE.SphereGeometry(0.5, 14, 10), navy, 0, 0, 0, 1, 0.85, 1.55);              // fuselaje
  add(new THREE.SphereGeometry(0.5, 12, 8), glass, 0, 0.08, -0.5, 0.82, 0.62, 0.8);        // cabina (mira hacia -Z)
  add(new THREE.BoxGeometry(0.62, 0.07, 1.1), white, 0, -0.02, 0.05);                      // franja blanca
  const tail = add(new THREE.CylinderGeometry(0.13, 0.05, 2.1, 8), navy, 0, 0.1, 1.55);    // cola
  tail.rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(0.05, 0.5, 0.35), navy, 0, 0.35, 2.5);                         // aleta
  add(new THREE.CylinderGeometry(0.1, 0.1, 0.3, 8), dark, 0, 0.1, 0.05, 1, 1, 1);          // eje del rotor
  const skidL = add(new THREE.BoxGeometry(0.06, 0.06, 1.5), dark, -0.38, -0.55, 0);        // patines
  const skidR = add(new THREE.BoxGeometry(0.06, 0.06, 1.5), dark, 0.38, -0.55, 0);
  add(new THREE.BoxGeometry(0.05, 0.4, 0.05), dark, -0.3, -0.35, -0.25);
  add(new THREE.BoxGeometry(0.05, 0.4, 0.05), dark, 0.3, -0.35, -0.25);
  add(new THREE.BoxGeometry(0.05, 0.4, 0.05), dark, -0.3, -0.35, 0.35);
  add(new THREE.BoxGeometry(0.05, 0.4, 0.05), dark, 0.3, -0.35, 0.35);

  // Rotor principal (palas + disco difuminado) y de cola
  const rotor = new THREE.Group();
  rotor.position.set(0, 0.45, 0.05);
  const bladeMat = new THREE.MeshBasicMaterial({ color: 0x20232b });
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.025, 0.14), bladeMat);
  const b2 = b1.clone(); b2.rotation.y = Math.PI / 2;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.3, 28),
    new THREE.MeshBasicMaterial({ color: 0x9aa4b8, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false }));
  disc.rotation.x = -Math.PI / 2;
  rotor.add(b1, b2, disc);
  body.add(rotor);
  const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.7, 0.07), bladeMat);
  tailRotor.position.set(0.1, 0.4, 2.5);
  body.add(tailRotor);

  // Luces de sirena
  const redMat = new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff0000, emissiveIntensity: 2 });
  const blueMat = new THREE.MeshStandardMaterial({ color: 0x2050ff, emissive: 0x1040ff, emissiveIntensity: 2 });
  add(new THREE.SphereGeometry(0.08, 8, 6), redMat, -0.18, 0.42, -0.2);
  add(new THREE.SphereGeometry(0.08, 8, 6), blueMat, 0.18, 0.42, -0.2);
  body.scale.setScalar(1.7);
  root.add(body);

  // Foco: cono de luz hasta el suelo + circulo de impacto en la carretera
  const beamGeo = new THREE.CylinderGeometry(1, 0.04, 1, 20, 1, true);
  beamGeo.rotateX(Math.PI / 2); beamGeo.translate(0, 0, 0.5);      // eje +Z, punta fina en el origen (helicoptero)
  beamGeo.scale(1, 1, 1);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.AdditiveBlending });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.frustumCulled = false;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const fillMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40), ringMat);
  const fill = new THREE.Mesh(new THREE.CircleGeometry(0.86, 40), fillMat);
  const ground = new THREE.Group();
  ring.rotation.x = fill.rotation.x = -Math.PI / 2;
  ground.add(ring, fill);
  ground.renderOrder = 5;
  root.add(beam, ground);

  root.userData = { body, rotor, tailRotor, redMat, blueMat, beam, beamMat, ground, ringMat, fillMat, phase: '', boomT: 0 };
  return root;
}

function updateHelis(list, state) {
  _heliIds.clear();
  const ids = _heliIds;
  const phaseBlink = Math.floor(Date.now() / 140) % 2 === 0;
  list.forEach(h => {
    ids.add(h.id);
    let o = heliObjs[h.id];
    if (!o) { o = heliObjs[h.id] = createHelicopter(); scene.add(o); }
    const u = o.userData, T = 1.2, R = (h.r || 0.3) * 2.5;
    const hx = h.x * 2.5, hz = -h.y;
    const far = Math.min(1, Math.max(0, (h.y - 10) / 40));                 // al llegar vuela mas alto y lejos
    const hy = 2.7 + far * 3 + (h.phase === 'leave' ? Math.min(6, (h.y - 10) * 0.12) : 0) + Math.sin(Date.now() / 420 + hx) * 0.12;
    u.body.position.set(hx, hy, hz);
    const bank = THREE.MathUtils.clamp((h.tx - h.x) * 0.25, -0.35, 0.35);   // se inclina hacia donde va
    u.body.rotation.z = -bank * 0.6;
    u.body.rotation.x = h.phase === 'leave' ? -0.18 : 0.06;
    u.rotor.rotation.y += 0.85;
    u.tailRotor.rotation.x += 1.2;
    u.redMat.emissiveIntensity = phaseBlink ? 2.6 : 0.2;
    u.blueMat.emissiveIntensity = phaseBlink ? 0.2 : 2.6;

    // Foco y circulo en el asfalto
    const tx = h.tx * 2.5, tz = -CONSTANTS_HELI_TARGET;
    const showSpot = h.phase === 'track' || h.phase === 'lock' || h.phase === 'boom';
    u.beam.visible = u.ground.visible = showSpot && h.phase !== 'boom';
    const locked = h.phase === 'lock';
    const col = locked ? 0xff2a1a : 0xffffff;
    u.ringMat.color.setHex(col); u.fillMat.color.setHex(col); u.beamMat.color.setHex(col);
    const pulse = locked ? (0.55 + 0.45 * Math.sin(h.lockFrac * 38)) : 1;       // parpadea mas rapido al bloquearse
    u.ringMat.opacity = locked ? 0.55 + 0.45 * (phaseBlink || h.lockFrac > 0.75 ? 1 : 0.2) : 0.85;
    u.fillMat.opacity = locked ? 0.18 + 0.30 * pulse : 0.22;
    u.beamMat.opacity = locked ? 0.20 : 0.13;
    const s = locked ? R * (1.12 - 0.12 * h.lockFrac) : R;                       // el circulo se cierra: tiempo restante
    u.ground.position.set(tx, -0.47, tz);
    u.ground.scale.set(s, 1, s);
    u.beam.position.set(hx, hy - 0.2, hz);
    u.beam.lookAt(tx, -0.45, tz);
    const dist = Math.hypot(tx - hx, hy + 0.65, tz - hz);
    u.beam.scale.set(R * 0.9, R * 0.9, dist);

    // Explosion al caer el impacto (solo sacude la pantalla si te alcanza)
    if (u.phase !== 'boom' && h.phase === 'boom') {
      const hit = Math.abs(h.tx - state.player.x) < (h.r || 0.3) && !state.player.isJumping;
      if (hit) fxExplosion(tx, -0.2, tz);
      else for (let i = 0; i < 14; i++) {
        const q = () => Math.random() - 0.5;
        fxSpawn('spark', tx + q() * R, -0.3, tz + q() * R, q() * 0.12, 0.04 + Math.random() * 0.08, q() * 0.12, 18 + Math.floor(Math.random() * 10), 0.3, 0.05, 0xffaa33, 0.006);
      }
      u.boomT = 0;
    }
    if (h.phase === 'boom') {
      u.boomT++;
      u.ground.visible = true; u.beam.visible = false;
      const k = Math.min(1, u.boomT / 22);
      u.ringMat.color.setHex(0xff8a1a); u.fillMat.color.setHex(0xffc060);
      u.ringMat.opacity = 1 - k; u.fillMat.opacity = 0.7 * (1 - k);
      u.ground.scale.set(R * (1 + k * 0.9), 1, R * (1 + k * 0.9));
    }
    u.phase = h.phase;
  });
  for (const id in heliObjs) {
    if (!ids.has(id)) { scene.remove(heliObjs[id]); heliObjs[id].traverse(m => { if (m.geometry) m.geometry.dispose(); }); delete heliObjs[id]; }
  }
}
const CONSTANTS_HELI_TARGET = 1.2;   // igual que HELI_TARGET_DISTANCE del servidor


// ============================================================
// TANQUES DE GUERRA (v3.8, niveles extremos): van por delante, la torreta gira hacia ti, un LASER ROJO marca el
// carril del disparo y sale un proyectil recto. El servidor manda state.tanks[{id,x,y,phase,lockFrac}] y state.shells[{id,x,y}].
// ============================================================
// Materiales compartidos del tanque: camuflaje pintado en canvas, orugas con eslabones, metal y vidrio
function getTankShared() {
  if (getTankShared.cache) return getTankShared.cache;
  const R = (x, y) => x + Math.random() * (y - x);
  // Camuflaje de tres tonos con manchas irregulares y desgaste
  const cc = document.createElement('canvas');
  cc.width = cc.height = 256;
  const g = cc.getContext('2d');
  g.fillStyle = '#3f4f26';
  g.fillRect(0, 0, 256, 256);
  const blobs = (color, n, rmin, rmax) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const cx = R(0, 256), cy = R(0, 256), r = R(rmin, rmax);
      g.beginPath();
      for (let k = 0; k <= 10; k++) {
        const ang = k / 10 * Math.PI * 2, rr = r * R(0.55, 1.15);
        const x = cx + Math.cos(ang) * rr, y = cy + Math.sin(ang) * rr * 0.7;
        if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
    }
  };
  blobs('#3d2f1b', 9, 18, 40);          // marron
  blobs('#202717', 7, 12, 30);          // negro verdoso
  blobs('#6b6638', 5, 10, 24);          // arena
  for (let i = 0; i < 1400; i++) {      // polvo, rayones y pintura gastada
    g.fillStyle = Math.random() < 0.5 ? 'rgba(20,18,10,0.22)' : 'rgba(180,175,130,0.16)';
    g.fillRect(R(0, 255), R(0, 255), R(1, 3), R(1, 2));
  }
  const camoTex = new THREE.CanvasTexture(cc);
  camoTex.wrapS = camoTex.wrapT = THREE.RepeatWrapping;
  setSRGB(camoTex);

  // Oruga: eslabones transversales con pernos
  const tc = document.createElement('canvas');
  tc.width = 256; tc.height = 64;
  const t = tc.getContext('2d');
  t.fillStyle = '#25261f';
  t.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 16) {
    t.fillStyle = '#3b3c32';
    t.fillRect(x + 1, 2, 11, 60);
    t.fillStyle = '#14150f';
    t.fillRect(x + 12, 2, 4, 60);
    t.fillStyle = '#56564a';
    t.fillRect(x + 4, 8, 4, 4);
    t.fillRect(x + 4, 52, 4, 4);
  }
  const treadL = new THREE.CanvasTexture(tc);
  treadL.wrapS = treadL.wrapT = THREE.RepeatWrapping;
  setSRGB(treadL);
  const treadR = treadL.clone();
  treadR.needsUpdate = true;
  treadL.repeat.set(2, 1); treadR.repeat.set(2, 1);

  const std = (hex, rough, metal, extra) => new THREE.MeshStandardMaterial(Object.assign({ color: hex, roughness: rough, metalness: metal }, extra || {}));
  getTankShared.cache = {
    camoTex: camoTex, treadL: treadL, treadR: treadR,
    camo: new THREE.MeshStandardMaterial({ map: camoTex, color: 0xb8b8b0, roughness: 0.9, metalness: 0.1 }),
    hullDark: std(0x2b3320, 0.9, 0.15),
    tread: [new THREE.MeshStandardMaterial({ map: treadL, roughness: 0.95, metalness: 0.2 }), new THREE.MeshStandardMaterial({ map: treadR, roughness: 0.95, metalness: 0.2 })],
    steel: std(0x2d3033, 0.45, 0.7),
    gunmetal: std(0x1d2022, 0.5, 0.75),
    rubber: std(0x15160f, 1, 0.05),
    wheel: std(0x3a3d34, 0.8, 0.35),
    olive: std(0x38421f, 0.9, 0.15),
    canvasCol: std(0x4f4a33, 1, 0),
    rust: std(0x6a3d22, 0.95, 0.3),
    glass: std(0x8fc4e8, 0.15, 0.6, { emissive: 0x143a5a, emissiveIntensity: 0.7 }),
    headMat: std(0xfff2c0, 0.3, 0.1, { emissive: 0xffe08a, emissiveIntensity: 1.4 }),
    tailMat: std(0xff2a1a, 0.4, 0.1, { emissive: 0xff1100, emissiveIntensity: 1.2 }),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
    box: new THREE.BoxGeometry(1, 1, 1)
  };
  return getTankShared.cache;
}

function createTank() {
  const T = getTankShared();
  const root = new THREE.Group();
  const hull = new THREE.Group();
  const B = createBatcher();
  const box = (w, h, d, mat, o) => B.add(T.box, mat, Object.assign({ sx: w, sy: h, sz: d }, o));
  const cyl = (r, len, mat, o) => B.add(T.cyl, mat, Object.assign({ sx: r, sy: len, sz: r }, o));        // eje Y; rx/rz para acostarlo
  const PI2 = Math.PI / 2;

  // ----- Casco (frente = -Z) -----
  box(1.5, 0.4, 3.1, T.hullDark, { y: 0.52 });                                       // casco inferior
  box(1.52, 0.3, 2.2, T.camo, { y: 0.86, z: 0.35 });                                  // casco superior
  box(1.44, 0.07, 1.15, T.camo, { y: 0.75, z: -1.2, rx: -0.5 });                      // placa frontal inclinada (glacis)
  box(1.46, 0.07, 0.5, T.camo, { y: 0.97, z: -0.55 });                                // borde delantero del techo
  box(1.4, 0.07, 0.55, T.camo, { y: 0.65, z: 1.62, rx: 0.35 });                       // placa trasera inclinada
  // Cubiertas de orugas y faldones blindados
  [-1, 1].forEach(sx => {
    box(0.5, 0.05, 3.3, T.camo, { x: sx * 0.9, y: 0.78 });                           // guardabarros
    box(0.05, 0.3, 3.1, T.camo, { x: sx * 1.13, y: 0.6 });                           // faldon blindado
    box(0.06, 0.12, 0.5, T.camo, { x: sx * 1.13, y: 0.7, z: -1.45, rz: sx * 0.2 });  // faldon delantero
    box(0.12, 0.1, 0.5, T.steel, { x: sx * 0.95, y: 0.84, z: -1.55 });                // ojal de remolque / foco
  });
  // Equipaje y detalles del casco
  box(0.5, 0.2, 0.55, T.canvasCol, { x: -0.42, y: 1.1, z: 1.05 });                    // lona enrollada
  box(0.46, 0.16, 0.5, T.olive, { x: 0.42, y: 1.08, z: 0.95 });                       // caja de herramientas
  box(1.0, 0.09, 0.62, T.gunmetal, { y: 1.04, z: 1.2 });                              // rejilla del motor
  for (let i = 0; i < 5; i++) box(0.9, 0.025, 0.04, T.steel, { y: 1.1, z: 1.0 + i * 0.12 });
  cyl(0.12, 0.7, T.olive, { x: -0.86, y: 0.97, z: 1.0, rx: PI2 });                    // bidones de combustible
  cyl(0.12, 0.7, T.olive, { x: 0.86, y: 0.97, z: 1.0, rx: PI2 });
  box(0.03, 0.03, 1.9, T.rust, { x: 0.9, y: 0.84, z: -0.3 });                         // cable de remolque
  [-0.45, 0.45].forEach(x => cyl(0.06, 0.24, T.gunmetal, { x: x, y: 0.62, z: 1.78, rx: PI2 }));   // tubos de escape
  [-0.6, 0.6].forEach(x => {
    box(0.16, 0.08, 0.06, T.tailMat, { x: x, y: 0.82, z: 1.71 });                      // luces traseras
    box(0.14, 0.1, 0.05, T.headMat, { x: x * 0.9, y: 0.72, z: -1.68, rx: -0.5 });     // faros delanteros
  });
  // ----- Orugas, ruedas y poleas -----
  const wheels = [];
  [-1, 1].forEach((sx, si) => {
    box(0.4, 0.52, 3.4, T.tread[si], { x: sx * 0.94, y: 0.3 });                       // oruga (textura animada)
    for (let i = 0; i < 6; i++) cyl(0.23, 0.12, T.wheel, { x: sx * 0.72, y: 0.28, z: -1.15 + i * 0.46, rz: PI2 });    // ruedas de apoyo
    cyl(0.31, 0.16, T.wheel, { x: sx * 0.76, y: 0.34, z: 1.62, rz: PI2 });             // rueda motriz
    cyl(0.27, 0.16, T.wheel, { x: sx * 0.76, y: 0.32, z: -1.62, rz: PI2 });            // rueda guia
    for (let i = 0; i < 3; i++) cyl(0.09, 0.1, T.steel, { x: sx * 0.78, y: 0.6, z: -0.7 + i * 0.7, rz: PI2 });         // rodillos superiores
  });
  B.build().forEach(it => hull.add(new THREE.Mesh(it.geo, it.mat)));

  // ----- Torreta: su +Z apunta al jugador -----
  const turret = new THREE.Group();
  turret.position.set(0, 1.0, 0.1);
  const TB = createBatcher();
  const tb = (w, h, d, mat, o) => TB.add(T.box, mat, Object.assign({ sx: w, sy: h, sz: d }, o));
  const tc = (r, len, mat, o) => TB.add(T.cyl, mat, Object.assign({ sx: r, sy: len, sz: r }, o));
  tb(1.2, 0.36, 1.5, T.camo, { y: 0.18 });                                           // cuerpo
  tb(1.1, 0.12, 0.7, T.camo, { y: 0.34, z: 0.55, rx: -0.3 });                        // techo delantero inclinado
  tb(1.0, 0.1, 0.55, T.camo, { y: 0.2, z: 0.86, rx: 0.65 });                         // frente en cuna
  tb(0.95, 0.32, 0.5, T.camo, { y: 0.2, z: -0.9 });                                  // nicho trasero (bustle)
  tb(0.62, 0.34, 0.24, T.hullDark, { y: 0.16, z: 0.98 });                            // mantelete del canon
  tb(0.14, 0.14, 0.14, T.gunmetal, { x: 0.37, y: 0.28, z: 0.82 });                   // mira del artillero
  tb(0.1, 0.1, 0.03, T.glass, { x: 0.37, y: 0.28, z: 0.9 });
  tc(0.028, 0.55, T.gunmetal, { x: -0.22, y: 0.1, z: 1.05, rx: PI2 });               // ametralladora coaxial
  [-1, 1].forEach(sx => {
    for (let i = 0; i < 3; i++) tc(0.04, 0.2, T.gunmetal, { x: sx * (0.6 + i * 0.01), y: 0.26 + i * 0.01, z: 0.45 + i * 0.1, rx: PI2 - 0.4, rz: sx * (-0.15 + i * 0.15) });   // lanzahumo
    tb(0.05, 0.18, 0.4, T.camo, { x: sx * 0.62, y: 0.12, z: -0.2 });                  // blindaje lateral
  });
  // Cupula del comandante con bloques de vision y ametralladora
  tc(0.2, 0.14, T.hullDark, { x: -0.3, y: 0.42, z: -0.25 });
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2;
    tb(0.06, 0.05, 0.03, T.glass, { x: -0.3 + Math.cos(a) * 0.2, y: 0.5, z: -0.25 + Math.sin(a) * 0.2, ry: -a });
  }
  tc(0.016, 0.4, T.gunmetal, { x: -0.3, y: 0.57, z: 0.02, rx: PI2 });
  tb(0.07, 0.08, 0.14, T.gunmetal, { x: -0.3, y: 0.55, z: -0.12 });
  // Escotilla del cargador (abierta) y antenas
  tc(0.18, 0.05, T.hullDark, { x: 0.32, y: 0.39, z: -0.3 });
  tb(0.34, 0.03, 0.34, T.camo, { x: 0.32, y: 0.55, z: -0.46, rx: -0.9 });
  [-1, 1].forEach(sx => tc(0.009, 1.35, T.gunmetal, { x: sx * 0.5, y: 0.85, z: -1.0, rz: sx * 0.07 }));
  // Cesta trasera con equipaje
  tb(0.9, 0.04, 0.34, T.steel, { y: 0.06, z: -1.28 });
  tb(0.3, 0.16, 0.26, T.canvasCol, { x: -0.25, y: 0.16, z: -1.28 });
  tb(0.26, 0.2, 0.24, T.olive, { x: 0.2, y: 0.18, z: -1.28 });
  TB.build().forEach(it => turret.add(new THREE.Mesh(it.geo, it.mat)));

  // Canon con funda termica, extractor de humos y freno de boca
  const barrel = new THREE.Group();
  const BB = createBatcher();
  BB.add(T.cyl, T.gunmetal, { sx: 0.078, sy: 2.5, sz: 0.078, z: 1.25, rx: PI2 });
  BB.add(T.cyl, T.camo, { sx: 0.1, sy: 0.9, sz: 0.1, z: 0.5, rx: PI2 });              // funda
  BB.add(T.cyl, T.gunmetal, { sx: 0.115, sy: 0.38, sz: 0.115, z: 1.55, rx: PI2 });    // extractor de humos
  BB.add(T.cyl, T.steel, { sx: 0.13, sy: 0.32, sz: 0.13, z: 2.5, rx: PI2 });          // freno de boca
  BB.add(T.box, T.steel, { sx: 0.3, sy: 0.04, sz: 0.1, z: 2.45 });
  BB.build().forEach(it => barrel.add(new THREE.Mesh(it.geo, it.mat)));
  barrel.position.set(0, 0.17, 0.85);
  turret.add(barrel);
  const flash = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffc040, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  flash.position.set(0, 0, 2.85); flash.visible = false;
  barrel.add(flash);
  hull.add(turret);
  hull.scale.setScalar(1.3);
  hull.traverse(m => { if (m.isMesh) m.castShadow = true; });
  root.add(hull);

  // Laser rojo sobre el asfalto: del tanque hasta la fila del jugador, en el carril del disparo
  const laserMat = new THREE.MeshBasicMaterial({ color: 0xff2010, transparent: true, opacity: 0.0, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const laser = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), laserMat);
  laser.rotation.x = -Math.PI / 2;
  laser.frustumCulled = false;
  laser.visible = false;
  root.add(laser);

  root.userData = { hull: hull, turret: turret, barrel: barrel, flash: flash, laser: laser, laserMat: laserMat, phase: '', recoil: 0 };
  return root;
}

function createShell() {
  const g = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff0b0 }));
  core.scale.set(1, 1, 2.4);
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff7a10, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(1, 1, 2.2);
  g.add(core, glow);
  return g;
}

function updateTanks(tanks, shells, state) {
  const px = state.player.x || 0;
  if (tanks.length) {                                     // orugas girando: una sola vez por cuadro
    const TS = getTankShared(), sp = (state.player.speed || 0.2) * 0.35;
    TS.treadL.offset.x -= sp;
    TS.treadR.offset.x += sp;
  }
  _tankIds.clear();
  const ids = _tankIds;
  tanks.forEach(k => {
    ids.add(k.id);
    let o = tankObjs[k.id];
    if (!o) { o = tankObjs[k.id] = createTank(); scene.add(o); }
    const u = o.userData;
    const tx = k.x * 2.5, tz = -k.y;
    o.position.set(tx, -0.5, tz);
    // torreta hacia el jugador (solo mientras apunta); el casco sigue mirando hacia delante
    const dx = px * 2.5 - tx, dz = 0 - tz;
    const want = Math.atan2(dx, Math.max(2, dz));
    u.turret.rotation.y += (want - u.turret.rotation.y) * (k.phase === 'lock' || k.phase === 'fire' ? 0.5 : 0.15);
    u.hull.rotation.z = Math.sin(Date.now() / 90 + tx) * 0.006;
    if (k.phase === 'leave') o.position.z = -k.y;
    // Orugas girando (el tanque rueda a la misma velocidad que el suelo), polvo y humo de escape
    u.hull.position.y = Math.sin(Date.now() / 140 + tx * 3) * 0.012;                 // vibracion del motor
    if (Math.random() < 0.22) {
      const q = () => Math.random() - 0.5;
      fxSpawn('smoke', tx + (q() > 0 ? 1.45 : -1.45), -0.35, tz + 1.5 + q(), q() * 0.01, 0.006, 0.05, 28, 0.35, 1.1, 0x8a7a5a, 0);   // polvo de las orugas
      if (Math.random() < 0.5) fxSpawn('smoke', tx + (q() > 0 ? 0.58 : -0.58), 0.55, tz + 2.4, 0, 0.012, 0.03, 40, 0.25, 0.9, 0x2a2a2a, 0);   // escape
    }

    // Laser rojo (parpadea y se acelera hasta el disparo)
    const locking = k.phase === 'lock';
    u.laser.visible = locking;
    if (locking) {
      const len = Math.max(1, k.y - 3);
      u.laser.scale.set(0.34, len, 1);
      u.laser.position.set(0, 0.04, len / 2 + 2.6);          // (local al tanque) desde la boca del canon hacia la camara
      u.laser.rotation.z = 0;
      u.laserMat.opacity = 0.25 + 0.5 * (Math.sin(k.lockFrac * k.lockFrac * 90) * 0.5 + 0.5);
    }
    // Retroceso y destello al disparar
    if (u.phase !== 'fire' && k.phase === 'fire') {
      u.recoil = 1; u.flash.visible = true;
      fxSpawn && [0, 1, 2, 3, 4, 5].forEach(() => {
        const q = () => Math.random() - 0.5;
        fxSpawn('smoke', tx + q() * 0.3, 0.6, tz + 4.6, q() * 0.02, 0.01, 0.05 + Math.random() * 0.05, 30, 0.5, 2.2, 0x777777, 0);
      });
    }
    if (u.recoil > 0) { u.recoil = Math.max(0, u.recoil - 0.06); u.barrel.position.z = 0.85 - 0.4 * u.recoil; if (u.recoil < 0.6) u.flash.visible = false; }
    u.phase = k.phase;
  });
  for (const id in tankObjs) {
    if (!ids.has(id)) { scene.remove(tankObjs[id]); tankObjs[id].traverse(m => { if (m.geometry) m.geometry.dispose(); }); delete tankObjs[id]; }
  }

  // Proyectiles
  _shellIds.clear();
  const sids = _shellIds;
  shells.forEach(h => {
    sids.add(h.id);
    let o = shellObjs[h.id];
    if (!o) { o = shellObjs[h.id] = createShell(); o.userData.last = null; scene.add(o); }
    o.position.set(h.x * 2.5, -0.1, -h.y);
    o.userData.last = { x: h.x, y: h.y };
  });
  for (const id in shellObjs) {
    if (!sids.has(id)) {
      const last = shellObjs[id].userData.last;
      // desaparecio cerca del jugador y en su carril = impacto: explosion (si lo evita no pasa nada)
      if (last && last.y < 3 && Math.abs(last.x - px) < 0.2 && !state.player.isJumping) fxExplosion(last.x * 2.5, -0.2, -0.2);
      scene.remove(shellObjs[id]); shellObjs[id].traverse(m => { if (m.geometry) m.geometry.dispose(); }); delete shellObjs[id];
    }
  }
}


// v3.16: caches para no asignar en cada fotograma (menos presion sobre el recolector de basura
// en el movil). Los elementos del HUD son estaticos en screen.html; cielo/estrellas se re-buscan
// si dejan de estar en la escena. Los Sets se reutilizan con clear(). Se declaran antes del
// primer uso en tiempo de ejecucion (animate arranca al final del archivo).
let _pauseOverlayEl = null, _nitroFillEl = null, _healthFillEl = null, _heatFillEl = null, _heatLevelEl = null, _scoreEl = null;
let _skyObj = null, _starsObj = null;
const _trafficIds = new Set(), _policeIds = new Set(), _nitroIds = new Set(), _healthIds = new Set();
const _heliIds = new Set(), _tankIds = new Set(), _shellIds = new Set();

function updateScene(state) {
  if (!state) return;

  if (!_pauseOverlayEl) _pauseOverlayEl = document.getElementById('pauseOverlay');
  const pauseOverlay = _pauseOverlayEl;
  if (state.paused) {
    pauseOverlay.style.display = 'block';
  } else {
    pauseOverlay.style.display = 'none';
  }

  const worldSpeed = state.player.speed;

  currentJumpHeight = state.player.jumpHeight || 0;
  const isJumping = state.player.isJumping || false;

  const prevPlayerX = playerCar.position.x;
  playerCar.position.x = state.player.x * 2.5;
  playerCar.position.z = 0;
  playerCar.position.y = -0.5 + currentJumpHeight;   // -0.5 = nivel del asfalto
  applyDrivingPose(playerCar, playerCar.position.x - prevPlayerX);

  if (isJumping) {
    playerCar.rotation.x = -0.3 * (currentJumpHeight / 2.5);
  } else {
    playerCar.rotation.x = 0;
  }

  if (state.player.nitroActive) {
    playerCar.scale.set(1, 1, 1.1);
  } else {
    playerCar.scale.set(1, 1, 1);
  }

  // Llamas de nitro (parpadean mientras el nitro está activo)
  if (playerCar.userData.flames) {
    playerCar.userData.flames.forEach(f => {
      f.visible = !!state.player.nitroActive;
      if (f.visible) f.scale.y = 0.8 + Math.random() * 0.7;
    });
  }

  // --- TRÁFICO ---
  _trafficIds.clear();
  const trafficIds = _trafficIds;
  state.traffic.forEach(t => {
    trafficIds.add(t.id);
    if (!trafficCars[t.id]) {
      const isTruck = t.type === 'truck';
      const hasRamp = t.hasRamp || false;

      observeTrafficLane(t.x * 2.5);
      const look = pickTrafficLook(t.id, isTruck, hasRamp);
      let glbCar = null;
      if (look.kind === 'car' && !isTruck) {
        const glbKey = GLB_MODEL_FOR_GAME[look.model];
        if (glbKey) glbCar = makeGLBCar(glbKey);   // null si aun no cargo: se usa el procedural
      }
      trafficCars[t.id] = look.kind === 'bus' ? createSchoolBus()
        : look.kind === 'taxi' ? createTaxi()
        : (glbCar || createCar(look.color, isTruck, hasRamp, look.model, { accent: look.accent }));
      trafficCars[t.id].userData.oncoming = t.x * 2.5 < -0.05;   // mitad izquierda: sentido contrario
      scene.add(trafficCars[t.id]);
    }
    trackVehicle(trafficCars[t.id], t.x, t.y, worldSpeed);
  });
  for (const id in trafficCars) {
    if (!trafficIds.has(id)) {
      scene.remove(trafficCars[id]);
      delete trafficCars[id];
    }
  }

  // --- POLICÍA ---
  _policeIds.clear();
  const policeIds = _policeIds;
  state.police.forEach(p => {
    policeIds.add(p.id);
    if (!policeCars[p.id]) {
      policeCars[p.id] = createPolice();
      scene.add(policeCars[p.id]);
    }
    trackVehicle(policeCars[p.id], p.x, p.y, worldSpeed);
  });
  for (const id in policeCars) {
    if (!policeIds.has(id)) {
      scene.remove(policeCars[id]);
      delete policeCars[id];
    }
  }

  // --- HELICOPTEROS ---
  updateHelis(state.helis || [], state);
  updateTanks(state.tanks || [], state.shells || [], state);

  // --- BOMBONITAS ---
  _nitroIds.clear();
  const nitroIds = _nitroIds;
  state.nitroPicks.forEach(n => {
    nitroIds.add(n.id);
    if (!nitroPicks[n.id]) {
      nitroPicks[n.id] = createNitroPick();
      scene.add(nitroPicks[n.id]);
    }
    nitroPicks[n.id].position.x = n.x * 2.5;
    nitroPicks[n.id].position.z = -n.y;
    nitroPicks[n.id].rotation.y += 0.1;
  });
  for (const id in nitroPicks) {
    if (!nitroIds.has(id)) {
      scene.remove(nitroPicks[id]);
      delete nitroPicks[id];
    }
  }

  // --- CAJAS DE SALUD ---
  _healthIds.clear();
  const healthIds = _healthIds;
  const healthArray = state.healthPicks || [];
  healthArray.forEach(h => {
    healthIds.add(h.id);
    if (!healthPicks[h.id]) {
      healthPicks[h.id] = createHealthPick();
      scene.add(healthPicks[h.id]);
    }
    healthPicks[h.id].position.x = h.x * 2.5;
    healthPicks[h.id].position.z = -h.y;
    healthPicks[h.id].rotation.y += 0.05;
    healthPicks[h.id].position.y = Math.sin(Date.now() * 0.005) * 0.1 + 0.2;
  });
  for (const id in healthPicks) {
    if (!healthIds.has(id)) {
      scene.remove(healthPicks[id]);
      delete healthPicks[id];
    }
  }

  // --- PAISAJES POR TRAMOS (terreno, siluetas, portico, reglas por bioma) ---
  updateBiomes(worldSpeed);

  // --- TEXTURAS DE CARRETERA (asfalto, cesped, acera) ---
  updateRoadScroll(worldSpeed);

  // --- DETALLES DE COCHES (ruedas, sirenas, luces de noche) ---
  spinCarWheels(playerCar, worldSpeed);
  for (const id in trafficCars) spinCarWheels(trafficCars[id], trafficCars[id].userData.groundSpeed);
  for (const id in policeCars) spinCarWheels(policeCars[id], policeCars[id].userData.groundSpeed);

  // Sombra de contacto del jugador: se queda en el asfalto y se difumina al saltar
  const pblob = playerCar.userData.blob;
  if (pblob) {
    pblob.position.y = 0.015 - currentJumpHeight;
    pblob.rotation.x = -playerCar.rotation.x;
    pblob.material.opacity = 1 / (1 + currentJumpHeight * 0.8);
  }

  const sirenPhase = Math.floor(Date.now() / 160) % 2 === 0;
  for (const id in policeCars) {
    const s = policeCars[id].userData.siren;
    if (!s) continue;
    s.redMat.emissiveIntensity = sirenPhase ? 2.5 : 0.15;
    s.blueMat.emissiveIntensity = sirenPhase ? 0.15 : 2.5;
    s.haloRed.visible = sirenPhase;
    s.haloBlue.visible = !sirenPhase;
    s.lampL.emissiveIntensity = sirenPhase ? 2.8 : 0.3;      // faros alternados (wig-wag)
    s.lampR.emissiveIntensity = sirenPhase ? 0.3 : 2.8;
  }

  applyCarNightLights(state.heatLevel >= 3);
  updateVehicleFlashers();

  // --- RAYAS ---
  laneMarks.forEach(mark => {
    mark.position.z += worldSpeed;
    if (mark.position.z > 20) mark.position.z -= 300;
  });

  // --- EDIFICIOS ---
  buildings.forEach(b => {
    b.position.z += worldSpeed;
    if (b.position.z > 20) recycleBuilding(b);
  });

  // --- ÁRBOLES ---
  trees.forEach(t => {
    t.position.z += worldSpeed;
    if (t.position.z > 20) recycleTree(t);       // reaparece al fondo con el arbol que toca en ese tramo
  });

  // --- FAROLAS ---
  streetLamps.forEach(l => {
    l.position.z += worldSpeed;
    if (l.position.z > 20) l.position.z = -80 - Math.random() * 20;
  });

  // --- PEATONES ---
  pedestrians.forEach(p => {
    p.position.z += worldSpeed;
    p.userData.walkPhase += p.userData.walkSpeed;
    p.rotation.z = Math.sin(p.userData.walkPhase) * 0.1;
    p.position.y = -0.42 + Math.abs(Math.sin(p.userData.walkPhase)) * 0.03;
    animatePedestrian(p);
    if (p.position.z > 20) p.position.z = -80 - Math.random() * 20;
  });

  // --- PARADAS DE AUTOBÚS ---
  busStops.forEach(b => {
    b.position.z += worldSpeed;
    if (b.position.z > 20) {
      b.position.z = -80 - Math.random() * 30;
      resetBusStop(b);        // nuevo autobus (75%) y pasajeros reiniciados
    }
    updateBusStop(b);
  });

  // --- VALLAS PUBLICITARIAS ---
  billboards.forEach(b => {
    b.position.z += worldSpeed;
    if (b.position.z > 20) b.position.z = -80 - Math.random() * 30;
  });

  // --- PASOS DE CEBRA ---
  crosswalks.forEach(c => {
    c.position.z += worldSpeed;
    if (c.position.z > 20) c.position.z = -80 - Math.random() * 40;
  });

  // --- SEMÁFOROS ---
  trafficLights.forEach(t => {
    t.position.z += worldSpeed;
  });
  // en sitio y hacia atras: no se crea un array nuevo en cada fotograma
  for (let i = trafficLights.length - 1; i >= 0; i--) {
    if (trafficLights[i].position.z > 20) {
      scene.remove(trafficLights[i]);
      trafficLights.splice(i, 1);
    }
  }

  // Spawns dinámicos. v3.17: en tactil los topes son los de la escena inicial (densidad):
  // sin esto, en partidas largas las llamadas crecian (16 arboles, 8 peatones, 3 paradas...)
  // y el telefono se iba frenando. Escritorio conserva los topes de siempre.
  buildingSpawnTimer += worldSpeed;
  if (buildingSpawnTimer > 50) { buildingSpawnTimer = 0; spawnTrafficLight(-60); }

  treeSpawnTimer += worldSpeed;
  if (treeSpawnTimer > 40) { treeSpawnTimer = 0; if (trees.length < (IS_TOUCH ? 10 : 16)) spawnTree(-80); }

  lampSpawnTimer += worldSpeed;
  if (lampSpawnTimer > 45) { lampSpawnTimer = 0; if (streetLamps.length < 8) spawnStreetLamp(-80); }

  pedestrianSpawnTimer += worldSpeed;
  if (pedestrianSpawnTimer > 35) { pedestrianSpawnTimer = 0; if (pedestrians.length < (IS_TOUCH ? 5 : 8)) spawnPedestrian(-80); }

  busStopSpawnTimer += worldSpeed;
  if (busStopSpawnTimer > 100) { busStopSpawnTimer = 0; if (busStops.length < (IS_TOUCH ? 2 : 3)) spawnBusStop(-80); }

  billboardSpawnTimer += worldSpeed;
  if (billboardSpawnTimer > 130) { billboardSpawnTimer = 0; if (billboards.length < (IS_TOUCH ? 2 : 3)) spawnBillboard(-80); }

  crosswalkSpawnTimer += worldSpeed;
  if (crosswalkSpawnTimer > 160) { crosswalkSpawnTimer = 0; if (crosswalks.length < (IS_TOUCH ? 2 : 3)) spawnCrosswalk(-80); }

  // --- NUBES ---
  clouds.forEach(cloud => {
    cloud.position.z += worldSpeed * 0.08 + cloud.userData.driftSpeed;
    if (cloud.position.z > 30) {
      cloud.position.z = -100 - Math.random() * 100;
      cloud.position.x = (Math.random() - 0.5) * 100;
      cloud.position.y = 15 + Math.random() * 10;
    }
  });

  // --- CIELO ---
  if (!_skyObj || !_skyObj.parent) _skyObj = scene.getObjectByName('sky');
  if (!_starsObj || !_starsObj.parent) _starsObj = scene.getObjectByName('stars');
  const sky = _skyObj, starsObj = _starsObj;
  if (state.heatLevel >= 4) {
    scene.background.setHex(0x050510);
    scene.fog.color.setHex(0x0a0a1a);
    if (starsObj) starsObj.visible = true;
    if (sky) sky.visible = true;
  } else if (state.heatLevel >= 3) {
    scene.background.setHex(0x4a2a1a);
    scene.fog.color.setHex(0x4a2a1a);
    if (starsObj) starsObj.visible = false;
    if (sky) sky.visible = true;
  } else {
    scene.background.setHex(0x4a7abe);
    scene.fog.color.setHex(0x6a9ace);
    if (starsObj) starsObj.visible = false;
    if (sky) sky.visible = true;
  }

  updateEnvironment(state.heatLevel);
  applySnowTint(state.heatLevel);

  // --- HUD ---
  if (!_nitroFillEl) {
    _nitroFillEl = document.getElementById('nitroBar').firstElementChild;
    _healthFillEl = document.getElementById('healthBar').firstElementChild;
    _heatFillEl = document.getElementById('heatBar').firstElementChild;
    _heatLevelEl = document.getElementById('heatLevel');
    _scoreEl = document.getElementById('score');
  }
  _nitroFillEl.style.width = state.player.nitro + '%';
  _healthFillEl.style.width = state.player.health + '%';
  _heatFillEl.style.width = state.heat + '%';
  _heatLevelEl.textContent = 'Nivel ' + state.heatLevel;
  _scoreEl.textContent = 'Puntos: ' + Math.floor(state.player.score);

  // --- Cámara ---
  const cameraHeight = 3 + (currentJumpHeight * 0.5);
  camera.position.x = state.player.x * 2.5 * 0.3;
  camera.position.y = cameraHeight;
  camera.lookAt(state.player.x * 2.5 * 0.3, currentJumpHeight * 0.5, 0);

  // --- EFECTOS (particulas, rayas, vineta, vibracion de camara) ---
  updateEffects(state, worldSpeed);
}

// ============================================================
// BUCLE DE RENDERIZADO
// ============================================================
// Los estados llegan del servidor a ~60/s pero con irregularidades (red, temporizador de Node) y el monitor
// dibuja a su propio ritmo: aplicarlos nada mas llegar hace que unos fotogramas reciban 0 actualizaciones y otros 2
// (se ve como un tironcito). Se guardan en una cola y se consumen a ritmo fijo de 60/s, una vez por fotograma como maximo
// en monitores de 60 Hz, con 2 estados de colchon para absorber el jitter.
const STATE_STEP_MS = 1000 / 60;
const stateQueue = { items: [], acc: 0, last: 0, primed: false };
// Diagnostico (tecla F): FPS de dibujo, estados recibidos/s, aplicados/s y tamano de la cola
const perfDiag = { on: false, el: null, t0: 0, frames: 0, recv: 0, applied: 0, fps: 0, rps: 0, aps: 0, minQ: 99, maxGap: 0, lastRecv: 0 };

function resetStateQueue() {
  stateQueue.items.length = 0;
  stateQueue.acc = 0;
  stateQueue.last = 0;
  stateQueue.primed = false;
}

function pumpStateQueue() {
  const q = stateQueue;
  const now = performance.now();
  const dt = q.last ? Math.min(100, now - q.last) : STATE_STEP_MS;
  q.last = now;
  if (!gameRunning) return;
  // Si el cliente se atraso (pestana en segundo plano, GPU lenta) se descarta lo viejo y se sigue con lo ultimo
  if (q.items.length > 10) q.items.splice(0, q.items.length - 4);
  if (!q.primed) {                      // espera a tener un pequeno colchon antes de empezar a consumir
    if (q.items.length < 2) return;
    q.primed = true;
  }
  q.acc = Math.min(q.acc + dt, STATE_STEP_MS * 3);
  // Si se acumulo retraso (mas de 3 estados en cola) se avanza un poco mas rapido hasta recuperarlo
  const step = q.items.length > 3 ? STATE_STEP_MS * 0.8 : STATE_STEP_MS;
  while (q.acc >= step && q.items.length) {
    q.acc -= step;
    updateScene(q.items.shift());
    perfDiag.applied++;
  }
  if (!q.items.length) q.acc = Math.min(q.acc, STATE_STEP_MS);   // sin estados: espera (no congela ni acumula deuda)
}

// ------------------------------------------------------------
// CALIDAD ADAPTATIVA (v3.3, v3.16, v3.17): si el equipo no llega, baja un nivel de calidad solo;
// si sobra rendimiento (promedio < 16 ms, mas de ~62 FPS, sostenido) vuelve a subir un nivel, hasta el
// nivel inicial (movil 1, escritorio 0) y solo si el nivel actual lo puso el gobernador (no el usuario con Q).
//   Escritorio (sin cambios): 0 completa | 1 sombras 1024 sin suavizar | 2 + resolucion 75% | 3 sin sombras + 60%
//   Tactil (v3.17): el sacrificio va en orden sombras -> densidad -> resolucion, y la resolucion casi no baja:
//     0 completa (solo a mano con Q): sombras 512 PCF, resolucion 100%
//     1 media (inicio tactil): SIN sombras (los coches ya llevan sombra de contacto), resolucion 100%
//     2 baja: sin sombras, sin nubes, resolucion 90%
//     3 minima: sin sombras, sin nubes, resolucion 85%
//   Dato real (telefono de Walter, v3.16): 25 FPS en MINIMA (sin sombras y 60% de resolucion): el relleno
//   de pixeles no era el cuello de botella; bajar la resolucion solo emborronaba sin ganar velocidad.
//   Por eso el piso tactil es 0.85 y el gobernador tactil baja de nivel recien sobre 30 ms (antes 25):
//   no perseguir resolucion cuando el coste es de CPU (llamadas de dibujo).
// La tecla Q cambia de nivel a mano (0 -> 1 -> 2 -> 3 -> 0).
// ------------------------------------------------------------
const QUALITY_NAMES = ['COMPLETA', 'MEDIA', 'BAJA', 'MINIMA'];
const perfGov = { level: 0, frames: 0, sum: 0, last: 0, lastChange: 0, runStart: 0, toast: null, toastTimer: null, startLevel: IS_TOUCH ? 1 : 0, auto: false };

function applyQuality(level) {
  perfGov.level = level;
  const dir = scene.getObjectByName('dirLight');
  // v3.17: en tactil las sombras solo existen en COMPLETA (a mano con Q); el pase de sombras
  // costaba ~la mitad del fotograma y los coches ya llevan sombra de contacto (blob).
  const shadowsOn = IS_TOUCH ? level === 0 : level < 3;
  if (dir) {
    dir.castShadow = shadowsOn;
    const size = IS_TOUCH ? 512 : level === 0 ? 2048 : 1024;
    if (dir.shadow.mapSize.x !== size) {
      dir.shadow.mapSize.set(size, size);
      if (dir.shadow.map) { dir.shadow.map.dispose(); dir.shadow.map = null; }
    }
  }
  const type = !IS_TOUCH && level === 0 ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (renderer.shadowMap.type !== type) {     // cambiar el tipo de sombra obliga a recompilar los materiales (una sola vez)
    renderer.shadowMap.type = type;
    scene.traverse((o) => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.needsUpdate = true; }); } });
  }
  // Densidad (solo tactil): en BAJA/MINIMA se esconden las nubes instanciadas.
  if (cloudInstances) cloudInstances.forEach(m => { m.visible = !(IS_TOUCH && level >= 2); });
  // v3.16: pixelRatio base 1.0. v3.17: en tactil el piso es 0.85 (antes 0.6): a 60% se veia
  // borroso sin ganar FPS. Escritorio conserva 0.75 / 0.6.
  const scale = IS_TOUCH
    ? (level >= 3 ? 0.85 : level === 2 ? 0.9 : 1)
    : (level >= 3 ? 0.6 : level === 2 ? 0.75 : 1);
  renderer.setPixelRatio(scale);
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function showQualityToast(text) {
  if (!perfGov.toast && document.body) {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:40;padding:6px 14px;' +
      'background:rgba(8,12,24,0.8);border:1px solid rgba(0,255,255,0.5);border-radius:8px;color:#cfefff;' +
      'font:13px Arial,sans-serif;pointer-events:none;transition:opacity 0.5s;opacity:0;';
    document.body.appendChild(el);
    perfGov.toast = el;
  }
  if (!perfGov.toast) return;
  perfGov.toast.textContent = text;
  perfGov.toast.style.opacity = '1';
  clearTimeout(perfGov.toastTimer);
  perfGov.toastTimer = setTimeout(() => { perfGov.toast.style.opacity = '0'; }, 2500);
}

function setQuality(level, auto) {
  applyQuality(level);
  perfGov.auto = !!auto;   // true solo si el nivel lo puso el gobernador: asi nunca sube por encima de un nivel que el usuario eligio con Q
  perfGov.frames = 0; perfGov.sum = 0;
  perfGov.lastChange = performance.now();
  showQualityToast('Calidad ' + QUALITY_NAMES[level] + (auto ? ' (automatica)' : '') + (level < 3 ? '  ·  Q para cambiar' : '  ·  Q = volver a completa'));
}

window.addEventListener('keydown', (e) => {
  if ((e.key === 'q' || e.key === 'Q') && !e.repeat) setQuality((perfGov.level + 1) % 4, false);
});

function perfGovernor(now) {
  const g = perfGov;
  const dt = g.last ? now - g.last : 0;
  g.last = now;
  if (!gameRunning || dt <= 0 || dt > 250) { g.frames = 0; g.sum = 0; if (!gameRunning) g.runStart = 0; return; }
  if (!g.runStart) g.runStart = now;
  if (now - g.runStart < 3000 || now - g.lastChange < 4000) return;   // deja pasar la carga inicial y los cambios recientes
  g.frames++; g.sum += dt;
  if (g.frames >= 120) {
    const avg = g.sum / g.frames;
    g.frames = 0; g.sum = 0;
    // v3.17: en tactil baja recien sobre 30 ms (~33 FPS): el coste dominante es de CPU
    // (llamadas) y bajar resolucion no lo arregla, solo emborrona. Escritorio: 25 ms como antes.
    if (avg > (IS_TOUCH ? 30 : 25) && g.level < 3) setQuality(g.level + 1, true);
    // v3.16: sobra rendimiento (mas de ~62 FPS sostenidos): recupera un nivel, hasta el inicial.
    // El margen es amplio (16 ms para subir frente a 25 ms para bajar) y hay 4 s de pausa tras cada
    // cambio, para no oscilar. Solo si el nivel actual lo puso el gobernador (g.auto).
    else if (avg < 16 && g.level > g.startLevel && g.auto) setQuality(g.level - 1, true);
  }
}

function updateDiag(now) {
  const d = perfDiag;
  d.frames++;
  d.minQ = Math.min(d.minQ, stateQueue.items.length);
  if (now - d.t0 >= 1000) {
    const k = 1000 / (now - d.t0);
    d.fps = d.frames * k; d.rps = d.recv * k; d.aps = d.applied * k;
    if (d.on && d.el) {
      d.el.textContent = 'FPS ' + d.fps.toFixed(0) + '  |  ' + (hhMode === 'local' ? 'local' : 'servidor ' + d.rps.toFixed(0) + '/s') + '  |  aplicados ' + d.aps.toFixed(0) +
        '/s  |  cola min ' + (d.minQ === 99 ? 0 : d.minQ) + ' (ahora ' + stateQueue.items.length + ')  |  mayor hueco ' + d.maxGap.toFixed(0) + ' ms  |  calidad ' + QUALITY_NAMES[perfGov.level] + '  |  ping ' + (window.hhPing == null ? '-' : window.hhPing) + ' ms' + '  |  modo ' + (hhMode === 'local' ? 'directo' : 'relevo');
    }
    d.t0 = now; d.frames = 0; d.recv = 0; d.applied = 0; d.minQ = 99; d.maxGap = 0;
  }
}

window.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.repeat && document.body) {
    if (!perfDiag.el) {
      perfDiag.el = document.createElement('div');
      perfDiag.el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:50;padding:4px 8px;background:rgba(0,0,0,0.65);' +
        'color:#9f9;font:12px monospace;pointer-events:none;border-radius:4px;';
      document.body.appendChild(perfDiag.el);
    }
    perfDiag.on = !perfDiag.on;
    perfDiag.el.style.display = perfDiag.on ? 'block' : 'none';
  }
});

function animate() {
  requestAnimationFrame(animate);
  updateDiag(performance.now());
  perfGovernor(performance.now());
  pumpStateQueue();
  hhLocalTick();              // en modo local la simulacion corre aqui, no en la cola
  updateGameOver();           // solo hace algo durante la secuencia de game over
  syncInstancedWorld();       // farolas y semaforos instanciados, desde sus grupos logicos
  renderer.render(scene, camera);
}

// ============================================================
// SECUENCIA DE GAME OVER
// Explosion del coche (ruedas y trozos salen despedidos), camara lenta, la camara se aleja y gira alrededor del
// coche en llamas y el mundo se queda en gris. Al terminar aparece el cuadro de puntos. El servidor deja de enviar
// estados, asi que la pantalla sigue animando sola con un estado sintetico (velocidades estimadas con los 2 ultimos).
// ============================================================
function trackStates(state) {
  trackStates.prev = trackStates.last || null;
  trackStates.last = state;
}

// Cuadro de fin de partida (v3.6): titulo grande con luces de sirena, tarjeta de puntaje con cuenta animada y record
function ensureGameOverStyle() {
  if (document.getElementById('goStyle')) return;
  const st = document.createElement('style');
  st.id = 'goStyle';
  st.textContent =
    '#gameOver{position:fixed !important;top:0 !important;left:0 !important;right:auto !important;bottom:auto !important;width:100vw !important;height:100vh !important;' +
    'max-width:none !important;margin:0 !important;transform:none !important;box-sizing:border-box;z-index:30;display:none;flex-direction:column;align-items:center;justify-content:flex-start;' +
    'padding:5vh 0 0 0;text-align:center;font-family:Impact,"Arial Black",Arial,sans-serif;color:#fff;overflow:hidden;' +
    'background:radial-gradient(ellipse at center,rgba(40,0,0,0.45) 0%,rgba(0,0,0,0.88) 100%);}' +
    '#gameOver .goBar{position:absolute;left:0;right:0;height:10px;background:linear-gradient(90deg,#ff1a1a 0 25%,#1a5cff 25% 50%,#ff1a1a 50% 75%,#1a5cff 75% 100%);' +
    'background-size:200% 100%;animation:goSiren 0.7s steps(2,end) infinite;box-shadow:0 0 28px 6px rgba(255,40,40,0.6);}' +
    '#gameOver .goBar.top{top:0;} #gameOver .goBar.bot{bottom:0;animation-direction:reverse;}' +
    '#gameOver .goIcon{font-size:clamp(30px,4.5vw,52px);filter:drop-shadow(0 0 14px #f33);animation:goPulse 0.7s ease-in-out infinite alternate;}' +
    '#gameOver .goTitle{font-size:clamp(48px,8.5vw,112px);line-height:1;letter-spacing:0.04em;padding-left:0.04em;margin:6px auto 4px;width:100%;text-align:center;color:#fff;' +
    '-webkit-text-stroke:3px #7a0000;paint-order:stroke fill;' +
    'text-shadow:0 0 12px #ff2a2a,0 0 34px #ff0000,0 0 70px #c40000,0 6px 0 #5a0000,0 10px 26px rgba(0,0,0,0.8);' +
    'animation:goSlam 0.55s cubic-bezier(.2,1.6,.4,1) both,goGlow 1.1s ease-in-out 0.55s infinite alternate;}' +
    '#gameOver .goSub{font-family:Arial,sans-serif;font-weight:bold;font-size:clamp(14px,2vw,22px);letter-spacing:0.35em;padding-left:0.35em;width:100%;text-align:center;color:#ffb3b3;margin-bottom:2.2vh;text-transform:uppercase;}' +
    '#gameOver .goCard{box-sizing:border-box;min-width:min(86vw,460px);margin:0 auto;padding:14px 34px 12px;text-align:center;border-radius:18px;background:linear-gradient(180deg,rgba(255,255,255,0.12),rgba(255,255,255,0.04));' +
    'border:2px solid rgba(255,120,120,0.75);box-shadow:0 0 40px rgba(255,40,40,0.35),inset 0 0 30px rgba(255,255,255,0.05);animation:goRise 0.7s 0.35s ease-out both;}' +
    '#gameOver .goLbl{font-family:Arial,sans-serif;font-weight:bold;font-size:14px;letter-spacing:0.4em;padding-left:0.4em;color:#ffd0d0;}' +
    '#gameOver #finalScore{font-size:clamp(52px,8vw,100px);line-height:1.05;color:#ffe45c;' +
    'text-shadow:0 0 14px #ffb300,0 0 38px #ff8a00,0 5px 0 #8a4b00;font-variant-numeric:tabular-nums;}' +
    '#gameOver .goRow{display:flex;justify-content:space-between;gap:30px;font-family:Arial,sans-serif;font-size:clamp(15px,2vw,22px);margin-top:6px;color:#fff;}' +
    '#gameOver .goRow span{color:#ffd0d0;letter-spacing:0.2em;font-weight:bold;} #gameOver .goRow b{font-family:Impact,"Arial Black",sans-serif;letter-spacing:0.05em;}' +
    '#gameOver .goRecord{margin-top:10px;font-size:clamp(20px,3vw,34px);color:#7dffb0;text-shadow:0 0 16px #00ff7a;animation:goPulse 0.5s ease-in-out infinite alternate;}' +
    '#gameOver .goHint{width:100%;text-align:center;margin-top:2vh;font-family:Arial,sans-serif;font-size:clamp(13px,1.6vw,18px);letter-spacing:0.12em;color:#cfd8e8;opacity:0.9;}' +
    '@keyframes goSiren{from{background-position:0 0}to{background-position:100% 0}}' +
    '@keyframes goSlam{0%{transform:scale(3.2) rotate(-4deg);opacity:0}60%{opacity:1}100%{transform:scale(1) rotate(0);opacity:1}}' +
    '@keyframes goGlow{from{filter:brightness(1)}to{filter:brightness(1.35)}}' +
    '@keyframes goPulse{from{transform:scale(1)}to{transform:scale(1.12)}}' +
    '@keyframes goRise{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}';
  document.head.appendChild(st);
}

function showGameOverOverlay(score, distance) {
  const el = document.getElementById('gameOver');
  ensureGameOverStyle();
  score = Math.floor(score || 0);
  distance = Math.floor(distance || 0);

  // Mejor puntaje de este navegador (si el almacenamiento no esta disponible simplemente no hay record)
  let best = 0, record = false;
  try {
    best = Number(localStorage.getItem('hh_best')) || 0;
    if (score > best) { record = best > 0; best = score; localStorage.setItem('hh_best', String(score)); }
  } catch (e) {}

  el.innerHTML =
    '<div class="goBar top"></div><div class="goBar bot"></div>' +
    '<div class="goIcon">&#128680;</div>' +
    '<div class="goTitle">&iexcl;TE ATRAPARON!</div>' +
    '<div class="goSub">La policia te dio alcance</div>' +
    '<div class="goCard">' +
      '<div class="goLbl">PUNTAJE</div>' +
      '<div id="finalScore">0</div>' +
      '<div class="goRow"><span>DISTANCIA</span><b>' + distance.toLocaleString('es') + ' m</b></div>' +
      (best ? '<div class="goRow"><span>MEJOR</span><b>' + best.toLocaleString('es') + '</b></div>' : '') +
      (record ? '<div class="goRecord">&#9733; &iexcl;NUEVO RECORD! &#9733;</div>' : '') +
    '</div>' +
    '<div class="goHint">' + (IS_TOUCH ? 'Toca REINTENTAR para jugar otra vez' : 'ENTER o INICIAR en el telefono para reintentar') + '</div>';

  el.style.transition = 'opacity 0.9s ease';
  el.style.opacity = '0';
  el.style.display = 'flex';
  setTimeout(() => { el.style.opacity = '1'; }, 30);

  // Cuenta animada del puntaje
  const out = document.getElementById('finalScore');
  const t0 = performance.now(), dur = 1300;
  (function tick(now) {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    out.textContent = Math.round(score * e).toLocaleString('es');
    if (k < 1) requestAnimationFrame(tick);
  })(t0);
  setTimeout(() => { out.textContent = score.toLocaleString('es'); }, dur + 400);   // por si el equipo va lento y la animacion no termina

  showContinueButton();      // (v3.5) opcion de continuar viendo un anuncio
}

function startGameOver(score, distance) {
  cancelGameOver();
  const L = trackStates.last, P = trackStates.prev;
  const fx = initEffects.fx;
  if (!L || !fx || !playerCar) {
    showGameOverOverlay(score, distance);
    return;
  }
  const clone = (arr) => (arr || []).map(o => Object.assign({}, o));
  const st = {
    player: Object.assign({}, L.player, { nitroActive: false, isJumping: false, jumpHeight: 0, health: 0 }),
    traffic: clone(L.traffic), police: clone(L.police), nitroPicks: clone(L.nitroPicks), healthPicks: clone(L.healthPicks),
    heat: L.heat, heatLevel: L.heatLevel, paused: false, gameOver: true
  };
  const vel = {};
  const learn = (list, prevList, fallback) => (list || []).forEach(o => {
    const q = prevList && prevList.find(x => x.id === o.id);
    vel[o.id] = q ? o.y - q.y : fallback;
  });
  learn(L.traffic, P && P.traffic, -L.player.speed * 0.5);
  learn(L.police, P && P.police, -L.player.speed * 0.8);
  learn(L.nitroPicks, P && P.nitroPicks, -L.player.speed * 1.2);
  learn(L.healthPicks, P && P.healthPicks, -L.player.speed * 1.2);

  const seq = startGameOver.seq = {
    t0: Date.now(), last: Date.now(), acc: 0, state: st, vel: vel, speed: L.player.speed,
    score: score, distance: distance, debris: [], wheels: [], shown: false,
    camStart: camera.position.clone()
  };

  // Explosion doble + destello calido + sacudida fuerte
  const car = playerCar;
  fxExplosion(car.position.x, car.position.y + 0.2, 0);
  fxExplosion(car.position.x, car.position.y + 0.3, 0.2);
  fx.shake = 2.2;
  fx.flash = 0.95;
  fx.flashEl.style.background = 'radial-gradient(ellipse at center, rgba(255,235,170,1) 0%, rgba(255,150,40,0.9) 60%, rgba(255,80,0,0.6) 100%)';

  // Las 4 ruedas salen despedidas
  seq.savedWheels = car.userData.wheels;
  seq.savedWheels.forEach(w => {
    seq.wheels.push({ obj: w, parent: car, pos: w.position.clone(), rot: w.rotation.clone(), scl: w.scale.clone() });
    scene.attach(w);
    seq.debris.push({
      obj: w, wheel: true, vx: (Math.random() - 0.5) * 0.10, vy: 0.10 + Math.random() * 0.10, vz: (Math.random() - 0.7) * 0.10,
      sx: (Math.random() - 0.5) * 0.5, sz: (Math.random() - 0.5) * 0.5, floor: -0.5 + 0.13 * w.scale.x, rest: 0.45
    });
  });
  car.userData.wheels = [];

  // Trozos de carroceria
  const shared = getCarShared();
  const paint = getPaintMat(0xff0000);
  for (let i = 0; i < 7; i++) {
    const s = 0.08 + Math.random() * 0.14;
    const m = new THREE.Mesh(new THREE.BoxGeometry(s, s * (0.3 + Math.random() * 0.5), s * (0.6 + Math.random())), i % 2 ? paint : shared.darkMat);
    m.position.set(car.position.x + (Math.random() - 0.5) * 0.4, car.position.y + 0.3, (Math.random() - 0.5) * 0.7);
    m.castShadow = true;
    scene.add(m);
    seq.debris.push({
      obj: m, vx: (Math.random() - 0.5) * 0.14, vy: 0.08 + Math.random() * 0.14, vz: (Math.random() - 0.7) * 0.12,
      sx: (Math.random() - 0.5) * 0.6, sz: (Math.random() - 0.5) * 0.6, floor: -0.5 + s * 0.2, rest: 0.35
    });
  }
  (car.userData.beams || []).forEach(b => { b.visible = false; });
}

function stepDebris(seq, slow) {
  const f = 0.5;                                   // los restos van a medio ritmo: camara lenta
  seq.debris.forEach(d => {
    const o = d.obj;
    d.vy -= 0.008 * f;
    o.position.x += d.vx * f;
    o.position.y += d.vy * f;
    o.position.z += d.vz * f + seq.speed * slow;   // ademas se mueven con el suelo
    o.rotation.x += d.sx * f;
    o.rotation.z += d.sz * f;
    if (o.position.y < d.floor) {
      o.position.y = d.floor;
      d.vy = Math.abs(d.vy) * d.rest;
      if (d.vy < 0.01) d.vy = 0;
      d.vx *= 0.8;
      d.vz *= 0.8;
      d.sx *= 0.7;
      d.sz *= 0.7;
    }
  });
}

function updateGameOver() {
  const seq = startGameOver.seq;
  if (!seq) return;
  const now = Date.now();
  const t = (now - seq.t0) / 1000;
  const dt = Math.min(0.1, (now - seq.last) / 1000);
  seq.last = now;
  const fx = initEffects.fx;

  // Camara lenta: el mundo frena de 0.45x hasta parar del todo
  const slow = t < 0.15 ? 0.45 : 0.45 * Math.pow(Math.max(0, 1 - (t - 0.15) / 2.6), 2);
  seq.acc += dt * 60;
  let steps = 0;
  while (seq.acc >= 1 && steps < 4) {
    seq.acc -= 1;
    steps++;
    const st = seq.state;
    st.player.speed = seq.speed * slow;
    ['traffic', 'police', 'nitroPicks', 'healthPicks'].forEach(k => st[k].forEach(o => { o.y += (seq.vel[o.id] || 0) * slow; }));
    updateScene(st);
    stepDebris(seq, slow);
  }

  // Coche siniestrado (ladeado y aplastado); sigue ardiendo por el dano maximo de updateEffects
  const car = playerCar;
  car.rotation.z = 0.14;
  car.scale.y = 0.88;

  // Camara: se aleja y gira alrededor del coche
  const k = Math.min(1, t / 3.2), e = 1 - Math.pow(1 - k, 3);
  const cx = car.position.x, cy = car.position.y + 0.25;
  const ang = e * 1.0, r = 6 + e * 3.5, h = 3.25 + e * 1.6;
  const target = new THREE.Vector3(cx + Math.sin(ang) * r, cy + h, Math.cos(ang) * r);
  camera.position.copy(seq.camStart).lerp(target, e);
  const amp = fx.shake * 0.25;
  if (amp > 0.001) {
    camera.position.x += (Math.random() - 0.5) * amp;
    camera.position.y += (Math.random() - 0.5) * amp;
  }
  camera.lookAt(cx, cy, 0);

  // Mundo en gris, mas contraste y viñeta
  const d = Math.min(1, Math.max(0, (t - 0.3) / 2.2));
  const dd = d * d * (3 - 2 * d);
  {
    renderer.domElement.style.filter = 'contrast(' + (1.08 + 0.17 * dd).toFixed(3) + ') saturate(' + (1.12 - 0.95 * dd).toFixed(3) +
      ') brightness(' + (1 - 0.18 * dd).toFixed(3) + ')';
  }
  fx.vignetteEl.style.opacity = Math.min(1, 0.6 + 0.4 * dd).toFixed(3);

  if (!seq.shown && t >= 3.0) {
    seq.shown = true;
    showGameOverOverlay(seq.score, seq.distance);
  }
}

// Vuelve todo a la normalidad (nueva partida): ruedas al coche, restos fuera, filtro y cuadro de resultados
function cancelGameOver() {
  const seq = startGameOver.seq;
  if (!seq) return;
  startGameOver.seq = null;
  seq.wheels.forEach(w => {
    w.parent.add(w.obj);
    w.obj.position.copy(w.pos);
    w.obj.rotation.copy(w.rot);
    w.obj.scale.copy(w.scl);
  });
  if (playerCar) {
    playerCar.userData.wheels = seq.savedWheels;
    playerCar.rotation.set(0, 0, 0);
    playerCar.scale.set(1, 1, 1);
  }
  seq.debris.forEach(d => {
    if (!d.wheel) {
      scene.remove(d.obj);
      d.obj.geometry.dispose();
    }
  });
  const el = document.getElementById('gameOver');
  el.style.transition = '';
  el.style.opacity = '';
  const fx = initEffects.fx;
  if (fx) renderer.domElement.style.filter = '';
}


// ============================================================
// MODO LOCAL (v3.15): el juego corre en ESTA pantalla, sin pasar por el servidor.
//   - La simulacion vive en public/game-engine.js (window.HHGame) y avanza aqui a 60 Hz.
//   - El telefono se conecta DIRECTO a la pantalla por WebRTC (canal de datos); el servidor
//     solo presenta a ambos (senalizacion) y sirve los archivos. En el mismo Wi-Fi la respuesta
//     es de ~10-20 ms en vez de ~200-400 ms.
//   - Si el canal directo no se abre (sin WebRTC, red que lo bloquea, http://192.168... sin HTTPS),
//     todo sigue por el servidor como siempre (modo relevo, plan B automatico).
//   - El modo se decide en cada inicio de partida: directo si el canal esta abierto (o no hay
//     telefono), relevo si no. Una partida empezada en relevo NO cambia a directo a mitad de camino.
//   - Sin auto-centrado: al soltar, el coche se queda donde esta, igual que antes.
// ============================================================
const HHGame = (typeof window !== 'undefined' && window.HHGame) ? window.HHGame : null;
const HH_STEP_MS = 1000 / 60;
const HH_RTC_TIMEOUT_MS = 8000;    // si el canal directo no se abre en 8 s, se sigue por el servidor
let hhMode = 'relay';              // modo de la partida en curso: 'relay' (servidor) | 'local' (pantalla)
let localGs = null;                // estado del juego cuando simula la pantalla
let hhPc = null;                   // RTCPeerConnection con el telefono
let hhDc = null;                   // canal de datos WebRTC con el telefono
let hhRtcState = 'idle';           // idle | offering | open | failed | closed
let hhPhoneConnected = false;      // un telefono se unio a la sala alguna vez
let hhLocalAcc = 0, hhLocalLast = 0;

function hhClamp(v, min, max) { return Math.max(min, Math.min(max, v)); }
function hhLocalActive() { return !!(HHGame && hhMode === 'local' && localGs); }
function hhSendToPhone(msg) {
  if (hhDc && hhDc.readyState === 'open') {
    try { hhDc.send(JSON.stringify(msg)); } catch (e) {}
  }
}

// --- Entradas: al motor local si la partida es local, al servidor si es por relevo ---
function hhSendOrientation(x) {
  if (hhLocalActive()) localGs.player.targetX = hhClamp(x, -1.2, 1.2);
  else socket.emit('phone:orientation', { x: x });
}
function hhSendNitro(active) {
  if (hhLocalActive()) localGs.player.nitroActive = !!active && localGs.player.nitro > 0;
  else socket.emit('phone:nitro', { active: !!active });
}
function hhTogglePause() {
  if (hhLocalActive()) {
    localGs.paused = !localGs.paused;
    if (!localGs.paused) localGs.lastUpdate = Date.now();
    kb.paused = localGs.paused;
  } else {
    socket.emit(kb.paused ? 'phone:resume' : 'phone:pause');
  }
}
function hhStartGame() {
  // Directo si el canal esta abierto; tambien directo si no hay telefono (solo teclado: sin red de por medio).
  if (HHGame && hhDc && hhDc.readyState === 'open') startLocalGame();
  else if (!hhPhoneConnected && HHGame) startLocalGame();
  else socket.emit('screen:keyboard-start');
}
function hhRequestContinue() {
  if (hhLocalActive()) {
    if (adState.canContinue && !adState.busy) { runAd(); hhSendToPhone({ t: 'ad-started' }); }   // avisa al telefono como lo hace el servidor en relevo
  } else {
    socket.emit('screen:continue-request');
  }
}
function hhSendAdResult(ok) {
  if (hhLocalActive()) hhApplyAdResultLocal(ok);
  else socket.emit('screen:ad-result', { ok: !!ok });
}
function hhApplyAdResultLocal(ok) {
  if (!ok || !localGs || !localGs.gameOver || localGs.continuesUsed >= HHGame.CONSTANTS.MAX_CONTINUES) {
    handleAdFailed();
    hhSendToPhone({ t: 'ad-failed' });
    return;
  }
  HHGame.applyContinue(localGs);
  handleGameContinue();
  hhSendToPhone({ t: 'continued' });
}
function hhReportObstacleHit(bx, z) {
  if (hhLocalActive()) {
    if (localGs.running && !localGs.gameOver && !localGs.paused && !localGs.player.isJumping) {
      localGs.pendingDamage += HHGame.CONSTANTS.OBSTACLE_DAMAGE;
    }
  } else {
    socket.emit('screen:obstacle-hit', { type: 'parked-bus', x: bx, z: z });
  }
}

// --- Partida local ---
function startLocalGame() {
  if (!HHGame) return;
  localGs = HHGame.createGameState();
  HHGame.resetGame(localGs, { startHeat: 0 });
  hhMode = 'local';
  hhLocalAcc = 0; hhLocalLast = 0;
  handleGameStart();
  hhSendToPhone({ t: 'started' });
  console.log('Partida local iniciada (directo, sin servidor)');
}

const hhLocalEmit = {
  state: function () {},   // en local la pantalla ya tiene el estado: no hay nada que enviar
  over: function (over) { handleLocalGameOver(over); }
};

function handleLocalGameOver(over) {
  hhSendToPhone({ t: 'over', score: over.score, distance: over.distance, canContinue: over.canContinue });
  handleGameOver(over);
}

function hhLocalTick() {
  if (!hhLocalActive() || !gameRunning) return;
  const now = performance.now();
  const dt = hhLocalLast ? Math.min(100, now - hhLocalLast) : HH_STEP_MS;
  hhLocalLast = now;
  hhLocalAcc = Math.min(hhLocalAcc + dt, HH_STEP_MS * 3);
  let steps = 0;
  while (hhLocalAcc >= HH_STEP_MS && steps < 8) {
    hhLocalAcc -= HH_STEP_MS;
    steps++;
    HHGame.gameTick(localGs, hhLocalEmit);
    trackStates(localGs);
    perfDiag.applied++;
    if (!gameRunning) break;   // game over en mitad del paso: la secuencia toma el control
  }
  if (gameRunning) updateScene(localGs);
  kb.paused = !!localGs.paused;
}

// --- WebRTC: canal directo pantalla <-> telefono (senalizacion por Socket.IO) ---
function hhCloseRtc() {
  try { if (hhDc) hhDc.close(); } catch (e) {}
  try { if (hhPc) hhPc.close(); } catch (e) {}
  hhDc = null; hhPc = null;
}

function hhStartRtc() {
  if (!HHGame || typeof RTCPeerConnection === 'undefined') return;   // sin WebRTC: relevo
  if (hhRtcState === 'offering' || hhRtcState === 'open') return;
  try {
    hhCloseRtc();
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    hhPc = pc;
    hhRtcState = 'offering';
    const dc = pc.createDataChannel('hh', { ordered: true });
    hhDc = dc;
    dc.onopen = () => {
      hhRtcState = 'open';
      try { socket.emit('rtc:ready'); } catch (e) {}
      if (!localGs) localGs = HHGame.createGameState();
      console.log('Canal directo con el telefono abierto (WebRTC)');
    };
    dc.onclose = () => {
      const wasOpen = hhRtcState === 'open';
      hhRtcState = 'closed';
      try { socket.emit('rtc:closed'); } catch (e) {}
      hhDc = null;
      if (wasOpen) console.log('Canal directo cerrado; la partida local sigue y el proximo intento usa el relevo');
    };
    dc.onmessage = (ev) => {
      try { hhOnPhoneMessage(JSON.parse(ev.data)); } catch (e) {}
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) { try { socket.emit('rtc:ice', { candidate: ev.candidate }); } catch (e) {} }
    };
    pc.createOffer()
      .then((offer) => pc.setLocalDescription(offer))
      .then(() => { try { socket.emit('rtc:offer', { sdp: pc.localDescription.sdp }); } catch (e) {} })
      .catch(() => { hhRtcState = 'failed'; });
    setTimeout(() => {
      if (hhRtcState === 'offering') {
        hhRtcState = 'failed';
        hhCloseRtc();
        console.log('WebRTC directo no se establecio a tiempo; se sigue por el servidor');
      }
    }, HH_RTC_TIMEOUT_MS);
  } catch (e) {
    hhRtcState = 'failed';
  }
}

function hhOnPhoneMessage(msg) {
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'orientation') {
    if (localGs) localGs.player.targetX = hhClamp(msg.x, -1.2, 1.2);
  } else if (msg.t === 'nitro') {
    if (localGs) localGs.player.nitroActive = !!msg.active && localGs.player.nitro > 0;
  } else if (msg.t === 'start') {
    startLocalGame();
  } else if (msg.t === 'pause') {
    if (localGs && localGs.running && !localGs.gameOver) { localGs.paused = true; kb.paused = true; }
  } else if (msg.t === 'resume') {
    if (localGs) { localGs.paused = false; localGs.lastUpdate = Date.now(); kb.paused = false; }
  } else if (msg.t === 'continue') {
    hhRequestContinue();   // en local corre el anuncio aqui; en relevo lo pide el servidor
  } else if (msg.t === 'ping') {
    hhSendToPhone({ t: 'pong', id: msg.id });
  } else if (msg.t === 'pong') {
    if (typeof msg.id === 'number') window.hhPing = Math.round(performance.now() - msg.id);
  }
}

// Latido: en modo local la partida no genera trafico Socket.IO y la sala no debe caducar.
setInterval(() => {
  if (hhRtcState === 'open') { try { socket.emit('hh:keepalive'); } catch (e) {} }
}, 30000);


// --- Arranque / fin / continuar: la misma logica para el relevo (eventos del servidor)
//     y para el modo local (llamadas directas). Antes habia un socket.on por seccion; ahora hay uno.
function handleGameStart() {
  hhLocalAcc = 0; hhLocalLast = 0;
  resetStateQueue();
  cancelGameOver();
  trackStates.last = null;
  trackStates.prev = null;
  gameRunning = true;
  document.getElementById('gameOver').style.display = 'none';
  document.getElementById('pauseOverlay').style.display = 'none';
  document.getElementById('hud').style.display = 'block';

  Object.keys(trafficCars).forEach(id => { scene.remove(trafficCars[id]); });
  Object.keys(policeCars).forEach(id => { scene.remove(policeCars[id]); });
  trafficCars = {};
  policeCars = {};
  updateHelis([], { player: {} });   // quita los helicopteros
  updateTanks([], [], { player: {} });   // quita tanques y proyectiles

  Object.keys(nitroPicks).forEach(id => { scene.remove(nitroPicks[id]); });
  Object.keys(healthPicks).forEach(id => { scene.remove(healthPicks[id]); });
  nitroPicks = {};
  healthPicks = {};

  clearWorld();
  populateWorld();

  buildingSpawnTimer = 0;
  treeSpawnTimer = 0;
  lampSpawnTimer = 0;
  pedestrianSpawnTimer = 0;
  busStopSpawnTimer = 0;
  billboardSpawnTimer = 0;
  crosswalkSpawnTimer = 0;
  currentJumpHeight = 0;
  resetEffects();

  kb.value = 0; kb.sent = 0; kb.paused = false;
  document.getElementById('qr').style.display = 'none';
  document.getElementById('loading').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  showKbHint(true, 7000);          // la ayuda se oculta sola a los 7 s

  adState.canContinue = false;
  adState.busy = false;
  hideContinueButton();
  if (adState.overlay) { adState.overlay.remove(); adState.overlay = null; }

  clearTimeout(tc.startTimer); tcShowStart(false); tcShowControls(true);

  console.log('Partida iniciada!');
}

function handleGameOver(data) {
  data = data || {};
  gameRunning = false;
  resetStateQueue();
  document.getElementById('hud').style.display = 'none';
  document.getElementById('pauseOverlay').style.display = 'none';
  startGameOver(data.score, data.distance);     // el cuadro de puntos aparece al terminar la secuencia
  console.log('Game Over');

  kb.nitro = false; kb.value = 0; kb.sent = 0;
  showKbHint(false);               // el cuadro de fin de partida ya indica como reintentar

  adState.canContinue = !!(data && data.canContinue) && AD_CONFIG.enabled;
  hideContinueButton();             // aparece cuando termina la secuencia (showGameOverOverlay)
  const go = document.getElementById('gameOver');
  if (go && go.style.display === 'block') showContinueButton();   // por si el cuadro ya estaba visible

  tcShowControls(false);
  clearTimeout(tc.startTimer);
  tc.startTimer = setTimeout(() => { if (!gameRunning) tcShowStart(true, true); }, 1500);
}

function handleGameContinue() {
  adState.canContinue = false;
  hideContinueButton();
  cancelGameOver();                                  // ruedas, restos, filtro gris y camara a su sitio
  resetStateQueue();
  resetEffects();
  const fx = initEffects.fx;
  if (fx && fx.vignetteEl) fx.vignetteEl.style.opacity = '0.6';
  document.getElementById('gameOver').style.display = 'none';
  document.getElementById('pauseOverlay').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  gameRunning = true;
  showKbHint(false);
  adToast('Sigues en carrera. 3 s de proteccion.', 3000);
  tcShowStart(false); tcShowControls(true);
}

function handleAdFailed() {
  adState.busy = false;
  adToast('No se pudo mostrar el anuncio. Prueba otra vez.');
  showContinueButton();
  tcShowStart(true, true);
}
// ============================================================
// SOCKET.IO
// ============================================================
// Identificador anonimo del navegador (para contar jugadores que vuelven; no contiene datos personales)
let HH_CID = null;
try {
  HH_CID = localStorage.getItem('hh_cid');
  if (!HH_CID) {
    HH_CID = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem('hh_cid', HH_CID);
  }
} catch (e) { HH_CID = null; }
let hhRoom = null;            // sala actual: si la conexion se cae un momento, el servidor devuelve la partida (en pausa)

socket.on('connect', () => {
  console.log('Conectado al servidor');
  socket.emit('screen:register', { cid: HH_CID, resume: hhRoom });
});

socket.on('screen:qr', ({ qr, room, url }) => {
  hhRoom = room;
  document.getElementById('loading').style.display = 'none';
  document.getElementById('qr').style.display = 'block';
  document.getElementById('qrImg').src = qr;
  document.getElementById('roomCode').textContent = 'Sala: ' + room;
  console.log('Escanea el QR o abre: ' + url);
});

socket.on('phone:connected', () => {
  hhPhoneConnected = true;
  document.getElementById('qr').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  console.log('Telefono conectado. Listo para jugar.');
  hhStartRtc();   // intenta el canal directo; si falla, todo sigue por el servidor
});

// Respuestas de senalizacion WebRTC del telefono
socket.on('rtc:answer', ({ sdp }) => {
  if (!hhPc || !sdp) return;
  hhPc.setRemoteDescription({ type: 'answer', sdp: sdp }).catch(() => {});
});
socket.on('rtc:ice', ({ candidate }) => {
  if (!hhPc || !candidate) return;
  hhPc.addIceCandidate(candidate).catch(() => {});
});

socket.on('game:start', () => {
  hhMode = 'relay';   // esta partida la simula el servidor (plan B)
  handleGameStart();
});

socket.on('game:state', (state) => {
  if (gameRunning) {
    trackStates(state);
    stateQueue.items.push(state);     // se aplica en el siguiente fotograma (ver pumpStateQueue)
    perfDiag.recv++;
    const nowR = performance.now();
    if (perfDiag.lastRecv) perfDiag.maxGap = Math.max(perfDiag.maxGap, nowR - perfDiag.lastRecv);
    perfDiag.lastRecv = nowR;
  }
});

socket.on('game:over', (data) => { handleGameOver(data); });

// ============================================================
// TECLADO DEL ORDENADOR (jugar sin telefono)
//   Flechas / A D = dirigir (se queda donde lo dejas; ambas a la vez = centro) | ESPACIO = turbo | ENTER = iniciar / pausar / reanudar
// ============================================================
const KB_RATE = IS_TOUCH ? 5.5 : 2.4;       // cuanto se mueve la direccion por segundo mientras se mantiene la tecla (-1..1)
const KB_RECENTER = 3;     // velocidad al volver al centro (izquierda + derecha a la vez)
const kb = { left: false, right: false, value: 0, sent: 0, nitro: false, paused: false, last: performance.now() };

function createKeyboardHint() {
  const el = document.createElement('div');
  el.id = 'kbHint';
  el.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:30;padding:10px 18px;' +
    'background:rgba(8,12,24,0.78);border:1px solid rgba(0,255,255,0.55);border-radius:10px;color:#cfefff;' +
    'font:13px/1.5 Arial,sans-serif;text-align:center;pointer-events:none;transition:opacity 0.6s;';
  el.innerHTML = '<b style="color:#0ff">JUGAR CON EL TECLADO</b><br>' +
    'ENTER iniciar / pausar &nbsp;·&nbsp; ← → mover (← + → = centrar) &nbsp;·&nbsp; ESPACIO turbo &nbsp;·&nbsp; Q calidad &nbsp;·&nbsp; F diagnóstico';
  document.body.appendChild(el);
  return el;
}
let kbHint = null;
let kbHintTimer = null;
function ensureKbHint() {
  if (IS_TOUCH) return null;                                       // en el movil no hay teclado: no se muestra la ayuda de teclas
  if (!kbHint && document.body) kbHint = createKeyboardHint();   // si el script carga en <head>, body aun no existe
  return kbHint;
}
function showKbHint(show, autoHideMs) {
  clearTimeout(kbHintTimer);
  const el = ensureKbHint();
  if (!el) return;
  el.style.opacity = show ? '1' : '0';
  if (show && autoHideMs) kbHintTimer = setTimeout(() => { el.style.opacity = '0'; }, autoHideMs);
}
if (document.body) showKbHint(true);
else document.addEventListener('DOMContentLoaded', () => showKbHint(true));

function kbKey(e) {
  const k = e.key;
  if (k === 'ArrowLeft' || k === 'a' || k === 'A') return 'left';
  if (k === 'ArrowRight' || k === 'd' || k === 'D') return 'right';
  if (k === ' ' || k === 'Spacebar') return 'nitro';
  if (k === 'Enter') return 'enter';
  return null;
}

window.addEventListener('keydown', (e) => {
  const a = kbKey(e);
  if (!a) return;
  e.preventDefault();
  if (a === 'left') kb.left = true;
  else if (a === 'right') kb.right = true;
  else if (a === 'nitro') {
    if (!kb.nitro && gameRunning) { kb.nitro = true; hhSendNitro(true); }
  } else if (a === 'enter' && !e.repeat) {
    if (adState.busy) return;
    if (!gameRunning) hhStartGame();
    else hhTogglePause();
  }
});

window.addEventListener('keyup', (e) => {
  const a = kbKey(e);
  if (!a) return;
  e.preventDefault();
  if (a === 'left') kb.left = false;
  else if (a === 'right') kb.right = false;
  else if (a === 'nitro' && kb.nitro) { kb.nitro = false; hhSendNitro(false); }
});

// Si la ventana pierde el foco con una tecla pulsada, se suelta todo
window.addEventListener('blur', () => {
  kb.left = kb.right = false;
  if (kb.nitro) { kb.nitro = false; hhSendNitro(false); }
});

// La direccion se mueve mientras se mantiene la tecla y SE QUEDA donde la dejas (como al inclinar el telefono).
// Izquierda + derecha a la vez = volver al centro. Solo se envia cuando cambia (no pisa al telefono).
setInterval(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - kb.last) / 1000);
  kb.last = now;
  const dir = (kb.right ? 1 : 0) - (kb.left ? 1 : 0);
  if (kb.left && kb.right) {
    kb.value += Math.max(-KB_RECENTER * dt, Math.min(KB_RECENTER * dt, -kb.value));
  } else if (dir !== 0) {
    kb.value = Math.max(-1, Math.min(1, kb.value + dir * KB_RATE * dt));
  } else return;
  if (Math.abs(kb.value) < 0.001) kb.value = 0;
  if (Math.abs(kb.value - kb.sent) > 0.002) {
    kb.sent = kb.value;
    hhSendOrientation(kb.value);
  }
}, 16);

// Estado de pausa y arranque (listeners adicionales; los existentes no se tocan)
socket.on('game:state', (state) => { kb.paused = !!state.paused; });



// ============================================================
// CONTINUAR VIENDO UN ANUNCIO (v3.5)
// Al perder aparece el boton "Ver anuncio y continuar" (o tecla C, o el boton del telefono). Se muestra el anuncio
// y, si se ve completo, el servidor devuelve la partida con 60 de vida y 3 s de proteccion (1 vez por partida).
//
// AD_CONFIG.simulate = true  -> anuncio de PRUEBA (cuenta atras de unos segundos). NO es un anuncio real.
// Para anuncios reales: pon simulate = false, carga el SDK de tu red publicitaria en screen.html y adapta
// AdProvider.show (abajo hay un ejemplo con Google AdSense for Games / H5 Games Ads: adBreak de tipo 'reward').
// Las redes exigen cuenta aprobada y un dominio real (no funcionan en localhost ni con la IP de tu red).
// ============================================================
const AD_CONFIG = { enabled: true, simulate: true, seconds: 5, key: 'c' };
const adState = { busy: false, canContinue: false, btn: null, overlay: null, toast: null, toastTimer: null };

const AdProvider = {
  // done(true) = el usuario vio el anuncio completo; done(false) = no se pudo mostrar / lo cerro antes
  show(done) {
    if (AD_CONFIG.simulate) { showSimulatedAd(done); return; }
    if (typeof window.adBreak !== 'function') { done(false); return; }     // el SDK no esta cargado
    let rewarded = false;
    window.adBreak({
      type: 'reward',
      name: 'continuar-partida',
      beforeReward: (showAdFn) => { showAdFn(); },
      adViewed: () => { rewarded = true; },
      adDismissed: () => { rewarded = false; },
      adBreakDone: () => { done(rewarded); }
    });
  }
};

function adToast(text, ms) {
  if (!document.body) return;
  if (!adState.toast) {
    adState.toast = document.createElement('div');
    adState.toast.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);z-index:70;padding:8px 18px;' +
      'background:rgba(8,12,24,0.85);border:1px solid rgba(0,255,255,0.6);border-radius:10px;color:#cfefff;' +
      'font:15px Arial,sans-serif;pointer-events:none;transition:opacity 0.5s;opacity:0;';
    document.body.appendChild(adState.toast);
  }
  adState.toast.textContent = text;
  adState.toast.style.opacity = '1';
  clearTimeout(adState.toastTimer);
  adState.toastTimer = setTimeout(() => { adState.toast.style.opacity = '0'; }, ms || 2500);
}

function showSimulatedAd(done) {
  const ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:100;background:#101522;color:#fff;display:flex;flex-direction:column;' +
    'align-items:center;justify-content:center;font-family:Arial,sans-serif;text-align:center;';
  ov.innerHTML = '<div style="font-size:13px;letter-spacing:3px;color:#8aa">ANUNCIO DE PRUEBA</div>' +
    '<div style="font-size:42px;font-weight:bold;margin:18px 0 6px">Aqui va tu anuncio</div>' +
    '<div style="font-size:16px;color:#9ab;max-width:480px">Este es un marcador de posicion: no es un anuncio real. ' +
    'Cuando conectes una red publicitaria se mostrara aqui.</div>' +
    '<div id="adCount" style="font-size:20px;margin-top:28px;color:#0ff"></div>' +
    '<div style="width:320px;height:8px;background:#26304a;border-radius:4px;margin-top:12px;overflow:hidden">' +
    '<div id="adBar" style="height:100%;width:0;background:#0ff"></div></div>';
  document.body.appendChild(ov);
  adState.overlay = ov;
  const total = AD_CONFIG.seconds * 1000;
  const t0 = performance.now();
  const count = ov.querySelector('#adCount');
  const bar = ov.querySelector('#adBar');
  const timer = setInterval(() => {
    const left = Math.max(0, total - (performance.now() - t0));
    count.textContent = left > 0 ? 'Podras continuar en ' + Math.ceil(left / 1000) + ' s' : 'Listo';
    bar.style.width = (100 * (1 - left / total)) + '%';
    if (left <= 0) {
      clearInterval(timer);
      setTimeout(() => { ov.remove(); adState.overlay = null; done(true); }, 250);
    }
  }, 100);
}

function ensureContinueButton() {
  if (adState.btn || !document.body) return adState.btn;
  const b = document.createElement('button');
  b.style.cssText = 'position:fixed;left:50%;bottom:5%;transform:translateX(-50%);z-index:35;padding:14px 28px;display:none;' +
    'font:bold 18px Arial,sans-serif;color:#001018;background:linear-gradient(#35e0ff,#00a8d6);border:2px solid #fff;' +
    'border-radius:12px;cursor:pointer;box-shadow:0 0 24px rgba(0,220,255,0.6);';
  b.innerHTML = '&#9654; VER UN ANUNCIO Y CONTINUAR <span style="font-weight:normal;font-size:13px">(C)</span>';
  b.addEventListener('click', requestContinue);
  document.body.appendChild(b);
  adState.btn = b;
  return b;
}

function showContinueButton() {
  if (!AD_CONFIG.enabled || !adState.canContinue || adState.busy || gameRunning) return;
  const b = ensureContinueButton();
  if (b) b.style.display = 'block';
}

function hideContinueButton() {
  if (adState.btn) adState.btn.style.display = 'none';
}

function requestContinue() {
  if (!AD_CONFIG.enabled || !adState.canContinue || adState.busy || gameRunning) return;
  hideContinueButton();
  hhRequestContinue();   // en local corre el anuncio aqui; en relevo lo pide el servidor
}

function runAd() {
  if (adState.busy) return;
  adState.busy = true;
  hideContinueButton();
  tcShowStart(false);   // en movil, esconde el boton JUGAR mientras se ve el anuncio
  AdProvider.show((ok) => {
    adState.busy = false;
    hhSendAdResult(!!ok);
  });
}

window.addEventListener('keydown', (e) => {
  if (e.key && e.key.toLowerCase() === AD_CONFIG.key && !e.repeat) requestContinue();
});



socket.on('game:ad-request', runAd);                 // lo pide el servidor (boton propio o del telefono)
socket.on('game:ad-failed', () => { handleAdFailed(); });
socket.on('game:continue', () => { handleGameContinue(); });

// ============================================================
// BOTONES TACTILES + CONEXION (v3.11)
//   En movil/tablet: JUGAR / REINTENTAR, flechas izquierda y derecha (se mantienen pulsadas; la direccion se queda donde
//   la dejas, igual que con el teclado), TURBO y PAUSA. Reutiliza el estado de teclado (kb) y los mismos mensajes.
// ============================================================
const tc = { box: null, start: null, left: null, right: null, turbo: null, pause: null, rotate: null, startTimer: null, first: true };

function tcButton(label, css) {
  const b = document.createElement('button');
  b.innerHTML = label;
  b.style.cssText = 'position:fixed;z-index:34;border:2px solid rgba(255,255,255,0.75);color:#fff;font:bold 22px Arial,sans-serif;' +
    'background:rgba(10,18,40,0.45);border-radius:50%;touch-action:none;user-select:none;-webkit-user-select:none;' +
    '-webkit-tap-highlight-color:transparent;backdrop-filter:blur(2px);display:none;align-items:center;justify-content:center;padding:0;' + css;
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  document.body.appendChild(b);
  return b;
}

// Mantener pulsado: down = activo, up/cancel = suelta (y vuelve a quedar activo si se mantiene otro dedo)
function tcHold(btn, on, off) {
  const down = (e) => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch (x) {} btn.style.background = 'rgba(0,200,255,0.55)'; on(); };
  const up = (e) => { e.preventDefault(); btn.style.background = 'rgba(10,18,40,0.45)'; off(); };
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('lostpointercapture', up);
}

function initTouchUI() {
  if (!IS_TOUCH || tc.box || !document.body) return;
  tc.box = true;
  // Sin zoom ni desplazamiento de la pagina mientras se juega
  let vp = document.querySelector('meta[name=viewport]');
  if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; document.head.appendChild(vp); }
  vp.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  document.body.style.overscrollBehavior = 'none';
  document.body.style.touchAction = 'none';

  const S = 'clamp(74px,19vh,118px)';
  tc.left = tcButton('&#9664;', 'left:3vw;bottom:5vh;width:' + S + ';height:' + S + ';');
  tc.right = tcButton('&#9654;', 'left:calc(3vw + ' + S + ' + 14px);bottom:5vh;width:' + S + ';height:' + S + ';');
  tc.turbo = tcButton('TURBO', 'right:3vw;bottom:5vh;width:' + S + ';height:' + S + ';font-size:16px;background:rgba(255,120,0,0.45);');
  tc.pause = tcButton('&#10074;&#10074;', 'right:3vw;top:12vh;width:52px;height:52px;font-size:18px;border-radius:12px;');
  tc.pause.style.zIndex = '150';                // por encima del aviso de pausa, para poder reanudar
  tcHold(tc.left, () => { kb.left = true; }, () => { kb.left = false; });
  tcHold(tc.right, () => { kb.right = true; }, () => { kb.right = false; });
  tcHold(tc.turbo,
    () => { if (!kb.nitro && gameRunning) { kb.nitro = true; hhSendNitro(true); } },
    () => { if (kb.nitro) { kb.nitro = false; hhSendNitro(false); } });
  tc.pause.addEventListener('click', () => { if (gameRunning) hhTogglePause(); });

  tc.start = document.createElement('button');
  tc.start.style.cssText = 'position:fixed;left:50%;bottom:16%;transform:translateX(-50%);z-index:36;padding:16px 44px;display:none;' +
    'font:bold 26px Arial,sans-serif;color:#001018;background:linear-gradient(#ffe45c,#ffb000);border:3px solid #fff;border-radius:14px;' +
    'box-shadow:0 0 28px rgba(255,200,0,0.7);touch-action:manipulation;-webkit-tap-highlight-color:transparent;';
  tc.start.addEventListener('click', () => {
    if (adState.busy || gameRunning) return;
    try {                                   // pantalla completa y horizontal donde el navegador lo permita
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        el.requestFullscreen().then(() => { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {}); }).catch(() => {});
      }
    } catch (e) {}
    tcShowStart(false);
    hhStartGame();
  });
  document.body.appendChild(tc.start);

  tc.rotate = document.createElement('div');
  tc.rotate.style.cssText = 'position:fixed;left:50%;top:14%;transform:translateX(-50%);z-index:40;padding:10px 18px;display:none;' +
    'background:rgba(8,12,24,0.85);border:1px solid #0ff;border-radius:10px;color:#cfefff;font:15px Arial,sans-serif;text-align:center;pointer-events:none;';
  tc.rotate.innerHTML = '&#8635; Gira el telefono en horizontal para jugar mejor';
  document.body.appendChild(tc.rotate);
  const checkRotate = () => { tc.rotate.style.display = window.innerHeight > window.innerWidth ? 'block' : 'none'; };
  window.addEventListener('resize', checkRotate);
  window.addEventListener('orientationchange', checkRotate);
  checkRotate();
}

function tcShowStart(show, retry) {
  if (!IS_TOUCH) return;
  initTouchUI();
  if (!tc.start) return;
  if (show) tc.start.innerHTML = '&#9654; ' + (retry ? 'REINTENTAR' : 'JUGAR');
  tc.start.style.display = show ? 'block' : 'none';
}

function tcShowControls(show) {
  if (!IS_TOUCH) return;
  initTouchUI();
  if (!tc.left) return;
  const d = show ? 'flex' : 'none';
  tc.left.style.display = tc.right.style.display = tc.turbo.style.display = tc.pause.style.display = d;
  if (!show) { kb.left = kb.right = false; }
}

if (IS_TOUCH) {
  if (document.body) initTouchUI(); else document.addEventListener('DOMContentLoaded', initTouchUI);
}

socket.on('screen:qr', () => {
  if (!IS_TOUCH) return;
  document.getElementById('qr').style.display = 'none';   // en el movil no se muestra el QR: se juega aqui mismo
  tcShowStart(true, false);
});






// Mensajes del servidor y de la conexion
socket.on('screen:error', ({ message }) => {
  const l = document.getElementById('loading');
  if (l) { l.style.display = 'block'; l.textContent = message; }
  document.getElementById('qr').style.display = 'none';
});
socket.on('screen:expired', () => { location.reload(); });          // la sala se cerro por inactividad: se crea otra
socket.on('screen:resumed', ({ room }) => {
  hhRoom = room;
  document.getElementById('loading').style.display = 'none';
  adToast(IS_TOUCH ? 'Reconectado. Pulsa el boton de pausa para seguir.' : 'Reconectado. Pulsa ENTER para seguir.', 4000);
});
socket.on('disconnect', () => { adToast('Conexion perdida. Reconectando...', 6000); });

// ============================================================
// INICIAR
// ============================================================
initThree();
loadGLBCars();   // modelos 3D reales (Kenney Car Kit): si fallan, el juego sigue con los procedurales
if (IS_TOUCH) applyQuality(perfGov.startLevel);   // los moviles empiezan en nivel 1 (sombras mas ligeras); el gobernador sigue ajustando solo
animate();

// Diagnostico en cualquier dispositivo: abre la pagina con ?diag=1 (FPS, estados del servidor por segundo, ping)
try {
  if (/[?&]diag=1/.test(location.search)) {
    perfDiag.el = document.createElement('div');
    perfDiag.el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:200;padding:4px 8px;background:rgba(0,0,0,0.7);' +
      'color:#9f9;font:11px monospace;pointer-events:none;border-radius:4px;max-width:92vw;';
    document.body.appendChild(perfDiag.el);
    perfDiag.on = true;
    setInterval(() => {
      if (hhMode === 'local' && hhDc && hhDc.readyState === 'open') {
        hhSendToPhone({ t: 'ping', id: performance.now() });   // la respuesta llega por el canal y pone window.hhPing
      } else {
        const t = performance.now();
        socket.timeout(3000).emit('hh:ping', (err) => { if (!err) window.hhPing = Math.round(performance.now() - t); });
      }
    }, 2000);
  }
} catch (e) {}
