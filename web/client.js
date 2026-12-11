import * as THREE from "three";

window.__squadLoaded = true;

const SERVER_URL = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`;
const ROOM_ID = "room_001";
const WORLD_WIDTH = 1280;
const WORLD_HEIGHT = 720;
const INPUT_INTERVAL_MS = 50;
const LOW_QUALITY =
  new URLSearchParams(window.location.search).get("q") === "low";

const canvas = document.getElementById("game");
const hud = document.getElementById("hud");

let socket;
let myPlayerId = null;
let roomFull = false;
let activeEvents = [];
let previousEventIds = [];
let currentVote = null;
let lastVoteOptions = [];
let voteTimer = null;
let leaderboard = [];
let winner = null;
let timeLeft = 0;
let heldActions = [];
let previousTotalScore = null;
let audioContext = null;
let latestPlayers = [];

let level = 1;
let levelCount = 1;
let levelName = "";
let levelGoal = 0;
let levelCollected = 0;
let levelComplete = false;
let previousLevelComplete = false;
let maxPlayers = 12;
let previousLevel = null;

const joystick = document.getElementById("joystick");
const joystickHandle = document.getElementById("joystick-handle");

let joystickActive = false;
let joystickCenterX = 0;
let joystickCenterY = 0;
let joystickX = 0;
let joystickY = 0;

/* ---------- helpers ---------- */

const toX = (x) => x - WORLD_WIDTH / 2;
const toZ = (y) => y - WORLD_HEIGHT / 2;

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function getPlayerName() {
  let name = localStorage.getItem("playerName");

  if (!name) {
    name = prompt("Enter your player name (max 16 characters):") || "";
    name = name.trim().slice(0, 16);

    if (name) {
      localStorage.setItem("playerName", name);
    }
  }

  return name;
}

/* ---------- audio ---------- */

function unlockAudio() {
  if (!audioContext) {
    const AudioClass = window.AudioContext || window.webkitAudioContext;

    if (AudioClass) {
      audioContext = new AudioClass();
    }
  }

  if (audioContext && audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function playTone(frequency, duration, type, volume, delay) {
  if (!audioContext) return;

  const startTime = audioContext.currentTime + (delay || 0);
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();

  oscillator.type = type || "sine";
  oscillator.frequency.value = frequency;

  gain.gain.setValueAtTime(volume || 0.08, startTime);
  gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

  oscillator.connect(gain);
  gain.connect(audioContext.destination);

  oscillator.start(startTime);
  oscillator.stop(startTime + duration);
}

function soundCollect() {
  playTone(880, 0.12, "sine", 0.08, 0);
  playTone(1320, 0.12, "sine", 0.06, 0.08);
}

function soundHit() {
  playTone(160, 0.3, "sawtooth", 0.1, 0);
}

function soundEvent() {
  playTone(440, 0.15, "square", 0.05, 0);
  playTone(660, 0.2, "square", 0.05, 0.12);
}

function soundVoteResult() {
  playTone(523, 0.15, "triangle", 0.1, 0);
  playTone(659, 0.15, "triangle", 0.1, 0.15);
  playTone(784, 0.25, "triangle", 0.1, 0.3);
}

function soundLevelUp() {
  playTone(523, 0.12, "triangle", 0.1, 0);
  playTone(659, 0.12, "triangle", 0.1, 0.1);
  playTone(784, 0.12, "triangle", 0.1, 0.2);
  playTone(1047, 0.3, "triangle", 0.1, 0.3);
}

function checkScoreSounds(players) {
  const me = players.find((player) => player.id === myPlayerId);

  if (!me) return;

  if (previousTotalScore !== null) {
    if (me.score > previousTotalScore) soundCollect();
    if (me.score < previousTotalScore) soundHit();
  }

  previousTotalScore = me.score;
}

/* ---------- three.js scene ---------- */

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !LOW_QUALITY,
  powerPreference: "high-performance"
});

let pixelRatio = LOW_QUALITY
  ? 1
  : Math.min(window.devicePixelRatio || 1, 1.5);

renderer.setPixelRatio(pixelRatio);

const BG_NORMAL = new THREE.Color(0x2c3a5e);
const BG_REVERSED = new THREE.Color(0x230a3c);

const scene = new THREE.Scene();
scene.background = BG_NORMAL.clone();
scene.fog = new THREE.Fog(0x2c3a5e, 1100, 2600);

const camera = new THREE.PerspectiveCamera(45, 1, 10, 5000);
const cameraBase = new THREE.Vector3(0, 900, 600);

scene.add(new THREE.AmbientLight(0xb0b8ff, 1.8));

const sunLight = new THREE.DirectionalLight(0xffffff, 2.0);
sunLight.position.set(-300, 700, 350);
scene.add(sunLight);

const rimLight = new THREE.DirectionalLight(0x8b5cf6, 0.55);
rimLight.position.set(400, 300, -500);
scene.add(rimLight);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(WORLD_WIDTH, WORLD_HEIGHT),
  new THREE.MeshStandardMaterial({
    color: 0x252a5a,
    roughness: 0.9,
    metalness: 0.1
  })
);
floor.rotation.x = -Math.PI / 2;
const floorCanvas = document.createElement("canvas");
floorCanvas.width = floorCanvas.height = 512;
const floorCtx = floorCanvas.getContext("2d");
const floorGradient = floorCtx.createRadialGradient(256, 256, 20, 256, 256, 362);
floorGradient.addColorStop(0, "#9af2da");
floorGradient.addColorStop(0.6, "#7ddfc3");
floorGradient.addColorStop(1, "#4fb59c");
floorCtx.fillStyle = floorGradient;
floorCtx.fillRect(0, 0, 512, 512);
const floorTexture = new THREE.CanvasTexture(floorCanvas);
floorTexture.colorSpace = THREE.SRGBColorSpace;
floor.material = new THREE.MeshBasicMaterial({ map: floorTexture });
scene.add(floor);

const grid = new THREE.GridHelper(WORLD_WIDTH, 32, 0x2f8f78, 0x4fb59c);
grid.scale.z = WORLD_HEIGHT / WORLD_WIDTH;
grid.position.y = 0.6;
scene.add(grid);

const border = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(WORLD_WIDTH, 30, WORLD_HEIGHT)),
  new THREE.LineBasicMaterial({ color: 0x6366f1 })
);
border.position.y = 15;
scene.add(border);

function placeCamera() {
  const tangent = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const distanceForWidth =
    (WORLD_WIDTH / 2 * 1.06) / (tangent * camera.aspect);
  const distanceForHeight = (WORLD_HEIGHT / 2 * 1.55) / tangent;
  const distance = Math.max(distanceForWidth, distanceForHeight);
  const tilt = THREE.MathUtils.degToRad(72);

  cameraBase.set(0, Math.sin(tilt) * distance, Math.cos(tilt) * distance);
}

function resize() {
  const width = window.innerWidth;
  const height = Math.floor(window.innerHeight * 0.7);

  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  placeCamera();
}

window.addEventListener("resize", resize);
resize();

/* ---------- textures ---------- */

function makeGlowTexture() {
  const glowCanvas = document.createElement("canvas");
  glowCanvas.width = 64;
  glowCanvas.height = 64;

  const glowContext = glowCanvas.getContext("2d");
  const gradient = glowContext.createRadialGradient(32, 32, 0, 32, 32, 32);

  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.5)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");

  glowContext.fillStyle = gradient;
  glowContext.fillRect(0, 0, 64, 64);

  const texture = new THREE.CanvasTexture(glowCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeLabelTexture(text, isMe) {
  const labelCanvas = document.createElement("canvas");
  labelCanvas.width = 256;
  labelCanvas.height = 64;

  const labelContext = labelCanvas.getContext("2d");

  labelContext.font = "bold 30px sans-serif";
  labelContext.textAlign = "center";
  labelContext.lineWidth = 6;
  labelContext.strokeStyle = "rgba(0,0,0,0.85)";
  labelContext.strokeText(text, 128, 42);
  labelContext.fillStyle = isMe ? "#facc15" : "#ffffff";
  labelContext.fillText(text, 128, 42);

  const texture = new THREE.CanvasTexture(labelCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const glowTexture = makeGlowTexture();

/* ---------- particles ---------- */

const MAX_PARTICLES = LOW_QUALITY ? 150 : 400;
const particlePositions = new Float32Array(MAX_PARTICLES * 3);
const particleColors = new Float32Array(MAX_PARTICLES * 3);
const particleBase = new Float32Array(MAX_PARTICLES * 3);
const particleVelocity = new Float32Array(MAX_PARTICLES * 3);
const particleLife = new Float32Array(MAX_PARTICLES);
const particleMaxLife = new Float32Array(MAX_PARTICLES);
let particleNext = 0;

const particleGeometry = new THREE.BufferGeometry();
particleGeometry.setAttribute(
  "position",
  new THREE.BufferAttribute(particlePositions, 3)
);
particleGeometry.setAttribute(
  "color",
  new THREE.BufferAttribute(particleColors, 3)
);

const particles = new THREE.Points(
  particleGeometry,
  new THREE.PointsMaterial({
    size: 16,
    map: glowTexture,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  })
);
particles.frustumCulled = false;
scene.add(particles);

function emitParticle(x, y, z, color, speed, life) {
  const index = particleNext;
  particleNext = (particleNext + 1) % MAX_PARTICLES;

  const angle = Math.random() * Math.PI * 2;
  const spread = Math.random() * speed;
  const base = index * 3;

  particlePositions[base] = x;
  particlePositions[base + 1] = y;
  particlePositions[base + 2] = z;

  particleVelocity[base] = Math.cos(angle) * spread;
  particleVelocity[base + 1] = 40 + Math.random() * speed;
  particleVelocity[base + 2] = Math.sin(angle) * spread;

  particleBase[base] = color.r;
  particleBase[base + 1] = color.g;
  particleBase[base + 2] = color.b;

  particleLife[index] = life;
  particleMaxLife[index] = life;
}

function burst(x, y, z, color, count, speed) {
  const total = LOW_QUALITY ? Math.ceil(count / 2) : count;

  for (let i = 0; i < total; i += 1) {
    emitParticle(x, y, z, color, speed, 0.5 + Math.random() * 0.5);
  }
}

function updateParticles(delta) {
  for (let i = 0; i < MAX_PARTICLES; i += 1) {
    const base = i * 3;

    if (particleLife[i] <= 0) {
      particleColors[base] = 0;
      particleColors[base + 1] = 0;
      particleColors[base + 2] = 0;
      continue;
    }

    particleLife[i] -= delta;
    particleVelocity[base + 1] -= 260 * delta;

    particlePositions[base] += particleVelocity[base] * delta;
    particlePositions[base + 1] += particleVelocity[base + 1] * delta;
    particlePositions[base + 2] += particleVelocity[base + 2] * delta;

    if (particlePositions[base + 1] < 2) {
      particlePositions[base + 1] = 2;
      particleVelocity[base + 1] *= -0.3;
    }

    const fade = Math.max(0, particleLife[i] / particleMaxLife[i]);

    particleColors[base] = particleBase[base] * fade;
    particleColors[base + 1] = particleBase[base + 1] * fade;
    particleColors[base + 2] = particleBase[base + 2] * fade;
  }

  particleGeometry.attributes.position.needsUpdate = true;
  particleGeometry.attributes.color.needsUpdate = true;
}

const YELLOW = new THREE.Color(0xffb000);
const RED = new THREE.Color(0xef4444);

/* ---------- scene objects ---------- */

const cubeGeometry = new THREE.BoxGeometry(32, 32, 32);
const shieldGeometry = new THREE.SphereGeometry(30, 16, 12);
const shadowGeometry = new THREE.CircleGeometry(22, 16);
const ringGeometry = new THREE.RingGeometry(26, 31, 28);
const shardGeometry = new THREE.OctahedronGeometry(16);

const playerObjects = new Map();
const shardObjects = new Map();
const wallObjects = new Map();

function setLabel(object, name, isMe) {
  if (object.label.material.map) {
    object.label.material.map.dispose();
  }

  object.label.material.map = makeLabelTexture(name, isMe);
  object.label.material.needsUpdate = true;
  object.name = name;
  object.isMe = isMe;
}

function createPlayerObject(player) {
  const group = new THREE.Group();
  const color = new THREE.Color(player.color || "#38bdf8");

  const body = new THREE.Mesh(
    cubeGeometry,
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 2.0,
      roughness: 0.35,
      metalness: 0.2
    })
  );
  body.position.y = 20;
  body.scale.setScalar(1.2);
  body.add(new THREE.LineSegments(new THREE.EdgesGeometry(cubeGeometry), new THREE.LineBasicMaterial({ color: 0x000000 })));

  const shield = new THREE.Mesh(
    shieldGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xa78bfa,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  shield.position.y = 18;
  shield.visible = false;

  const shadow = new THREE.Mesh(
    shadowGeometry,
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.4
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.8;

  const ring = new THREE.Mesh(
    ringGeometry,
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide
    })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 1;
  ring.visible = false;

  const label = new THREE.Sprite(
    new THREE.SpriteMaterial({ depthTest: false, transparent: true })
  );
  label.scale.set(130, 32, 1);
  label.position.y = 60;
  label.renderOrder = 10;

  const aura = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  aura.scale.set(90, 90, 1);
  aura.position.y = 26;

  group.add(body, shield, shadow, ring, label, aura);
  scene.add(group);

  const object = {
    group,
    body,
    shield,
    ring,
    label,
    color,
    name: null,
    isMe: false,
    targetX: 0,
    targetZ: 0,
    prevScore: player.score,
    wobble: Math.random() * 6
  };

  setLabel(object, player.name || player.id, false);

  return object;
}

function removePlayerObject(object) {
  scene.remove(object.group);
  object.body.material.dispose();
  object.shield.material.dispose();
  object.ring.material.dispose();
  object.label.material.map.dispose();
  object.label.material.dispose();
}

function syncPlayers(list) {
  const seen = new Set();

  for (const player of list) {
    seen.add(player.id);

    let object = playerObjects.get(player.id);

    if (!object) {
      object = createPlayerObject(player);
      object.group.position.set(toX(player.x + 16), 0, toZ(player.y + 16));
      playerObjects.set(player.id, object);
    }

    const isMe = player.id === myPlayerId;

    object.targetX = toX(player.x + 16);
    object.targetZ = toZ(player.y + 16);

    if (object.name !== player.name || object.isMe !== isMe) {
      setLabel(object, player.name || player.id, isMe);
    }

    object.ring.visible = isMe;
    object.shield.visible = Boolean(player.shielded);

    const change = player.score - object.prevScore;
    const position = object.group.position;

    if (change > 0) {
      burst(position.x, 24, position.z, object.color, 14, 120);
    }

    if (change === -1) {
      burst(position.x, 24, position.z, RED, 22, 180);

      if (isMe) shake = 1;
    }

    object.prevScore = player.score;
  }

  for (const [id, object] of playerObjects) {
    if (!seen.has(id)) {
      removePlayerObject(object);
      playerObjects.delete(id);
    }
  }
}

function createShardObject(shard) {
  const group = new THREE.Group();

  const crystal = new THREE.Mesh(
    shardGeometry,
    new THREE.MeshStandardMaterial({
      color: 0xffb000,
      emissive: 0xffb000,
      emissiveIntensity: 3.0,
      roughness: 0.3,
      metalness: 0.4
    })
  );

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture,
      color: 0xffb000,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  glow.scale.set(55, 55, 1);

  crystal.add(new THREE.LineSegments(new THREE.EdgesGeometry(shardGeometry), new THREE.LineBasicMaterial({ color: 0x000000 })));
  group.add(crystal, glow);
  group.position.set(toX(shard.x + 16), 20, toZ(shard.y + 16));
  group.scale.setScalar(1.2);
  scene.add(group);

  return { group, crystal, glow, phase: Math.random() * 6 };
}

function removeShardObject(id) {
  const object = shardObjects.get(id);

  if (!object) return;

  scene.remove(object.group);
  object.crystal.material.dispose();
  object.glow.material.dispose();
  shardObjects.delete(id);
}

function syncShards(list) {
  const seen = new Set();

  for (const shard of list) {
    seen.add(shard.id);

    const object = shardObjects.get(shard.id);

    if (shard.collected) {
      if (object) {
        burst(object.group.position.x, 20, object.group.position.z, YELLOW, 16, 150);
        removeShardObject(shard.id);
      }

      continue;
    }

    if (!object) {
      shardObjects.set(shard.id, createShardObject(shard));
    }
  }

  for (const id of [...shardObjects.keys()]) {
    if (!seen.has(id)) removeShardObject(id);
  }
}

function createWallObject(wall) {
  const isSolid = wall.kind === "solid";
  const height = isSolid ? 50 : 40;
  const geometry = new THREE.BoxGeometry(wall.w, height, wall.h);

  const material = new THREE.MeshStandardMaterial({
    color: isSolid ? 0x475569 : 0xef4444,
    emissive: isSolid ? 0x1e293b : 0xef4444,
    emissiveIntensity: isSolid ? 0.4 : 0.9,
    roughness: 0.5,
    metalness: 0.3
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(
    toX(wall.x + wall.w / 2),
    height / 2,
    toZ(wall.y + wall.h / 2)
  );

  scene.add(mesh);

  return {
    mesh,
    geometry,
    material,
    isSolid,
    targetX: mesh.position.x,
    targetZ: mesh.position.z
  };
}

function removeWallObject(id) {
  const object = wallObjects.get(id);

  if (!object) return;

  scene.remove(object.mesh);
  object.geometry.dispose();
  object.material.dispose();
  wallObjects.delete(id);
}

function syncWalls(list) {
  const seen = new Set();

  for (const wall of list) {
    seen.add(wall.id);

    let object = wallObjects.get(wall.id);

    if (!object) {
      object = createWallObject(wall);
      wallObjects.set(wall.id, object);
    }

    object.targetX = toX(wall.x + wall.w / 2);
    object.targetZ = toZ(wall.y + wall.h / 2);
  }

  for (const id of [...wallObjects.keys()]) {
    if (!seen.has(id)) removeWallObject(id);
  }
}

/* ---------- html overlay ---------- */

const ui = document.createElement("div");
ui.style.cssText =
  "position:fixed;top:0;left:0;width:100vw;height:70vh;" +
  "pointer-events:none;font-family:sans-serif;color:white;";

const uiLevel = document.createElement("div");
uiLevel.style.cssText =
  "position:absolute;top:46px;left:12px;text-shadow:0 1px 3px #000;";

const uiBoard = document.createElement("div");
uiBoard.style.cssText =
  "position:absolute;bottom:6px;left:8px;right:8px;display:flex;flex-wrap:wrap;gap:4px 14px;" +
  "background:rgba(0,0,0,0.55);border-radius:8px;padding:8px 10px;" +
  "font-size:13px;";

const uiBanner = document.createElement("div");
uiBanner.style.cssText =
  "position:absolute;left:0;right:0;top:40%;display:none;" +
  "justify-content:center;font-size:36px;font-weight:700;" +
  "color:#4ade80;text-shadow:0 2px 8px #000;";
uiBanner.textContent = "Level complete!";

const uiWinner = document.createElement("div");
uiWinner.style.cssText =
  "position:absolute;inset:0;display:none;flex-direction:column;" +
  "align-items:center;justify-content:center;" +
  "background:rgba(0,0,0,0.75);text-align:center;";

ui.append(uiLevel, uiBoard, uiBanner, uiWinner);
document.body.appendChild(ui);

function renderUi() {
  const percent = levelGoal
    ? Math.round((levelCollected / levelGoal) * 100)
    : 0;

  uiLevel.innerHTML =
    `<div style="font-weight:700;font-size:18px">Level ${level}: ${escapeHtml(levelName)}</div>` +
    `<div style="margin-top:6px;width:170px;height:8px;background:rgba(255,255,255,0.18);border-radius:4px">` +
    `<div style="width:${percent}%;height:100%;background:#facc15;border-radius:4px"></div></div>` +
    `<div style="font-size:13px;margin-top:3px;color:#facc15">Shards ${levelCollected}/${levelGoal}</div>`;

  const sorted = [...latestPlayers].sort((a, b) => b.score - a.score);

  let boardHtml =
    `<div style="font-weight:700;margin-bottom:4px">Players ${sorted.length}/${maxPlayers}</div>`;

  for (const player of sorted.slice(0, 8)) {
    const nameColor = player.id === myPlayerId ? "#facc15" : "white";

    boardHtml +=
      `<div style="display:flex;justify-content:space-between;gap:10px;color:${nameColor}">` +
      `<span><span style="display:inline-block;width:10px;height:10px;background:${escapeHtml(player.color || "#38bdf8")};margin-right:6px"></span>${escapeHtml(player.name)}</span>` +
      `<span>${player.score}</span></div>`;
  }

  uiBoard.innerHTML = boardHtml;
  uiBanner.style.display = levelComplete ? "flex" : "none";

  if (winner) {
    let winnerHtml =
      `<div style="font-size:40px;font-weight:700">${escapeHtml(winner)} wins!</div>` +
      `<div style="font-size:20px;margin-top:12px">`;

    for (const player of sorted.slice(0, 6)) {
      winnerHtml += `<div>${escapeHtml(player.name)}: ${player.score}</div>`;
    }

    winnerHtml += "</div>";

    if (leaderboard.length > 0) {

      winnerHtml +=
        `<div style="font-size:22px;font-weight:700;margin-top:16px">Leaderboard (wins)</div>` +
        `<div style="font-size:18px">`;

      for (const entry of leaderboard.slice(0, 5)) {
        winnerHtml += `<div>${escapeHtml(entry.name)}: ${entry.wins}</div>`;
      }

      winnerHtml += "</div>";
    }

    winnerHtml +=
      `<div style="margin-top:18px;font-size:16px">Next match starting soon...</div>`;

    uiWinner.innerHTML = winnerHtml;
    uiWinner.style.display = "flex";
  } else {
    uiWinner.style.display = "none";
  }
}

/* ---------- networking ---------- */

function connect() {
  socket = new WebSocket(SERVER_URL);

  socket.onopen = () => {
    hud.textContent = "Connected";
    roomFull = false;

    socket.send(JSON.stringify({
      type: "join",
      room_id: ROOM_ID,
      name: getPlayerName()
    }));
  };

  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);

    if (message.type === "welcome") {
      myPlayerId = message.player_id;
      maxPlayers = message.max_players || maxPlayers;
    }

    if (message.type === "room_full") {
      roomFull = true;
      hud.textContent =
        `Room is full (${message.max_players} players max). Refresh to try again.`;
    }

    if (message.type === "state_snapshot") {
      latestPlayers = message.players;

      checkScoreSounds(latestPlayers);

      activeEvents = message.active_events;
      checkForNewEvents();

      if (message.current_vote) {
        currentVote = message.current_vote;
        lastVoteOptions = currentVote.options;

        if (!voteTimer) {
          voteTimer = setInterval(updateVotePanel, 1000);
        }
      }

      leaderboard = message.leaderboard || [];
      winner = message.winner;
      timeLeft = message.time_left_ms;

      level = message.level || 1;
      levelCount = message.level_count || 1;
      levelName = message.level_name || "";
      levelGoal = message.level_goal || 0;
      levelCollected = message.level_collected || 0;
      levelComplete = Boolean(message.level_complete);
      showLevelResults(message);
      maxPlayers = message.max_players || maxPlayers;

      if (previousLevel !== null && level > previousLevel) {
        soundLevelUp();
      }

      previousLevel = level;

      if (levelComplete && !previousLevelComplete) {
        celebrate();
      }

      previousLevelComplete = levelComplete;

      syncPlayers(message.players);
      syncShards(message.shards || []);
      syncPowerups(message);
      syncWalls(message.walls || []);

      updateHud();
    }

    if (message.type === "vote_result") {
      soundVoteResult();
      showVoteWinner(message.winner);
    }
  };

  socket.onclose = () => {
    myPlayerId = null;
    previousTotalScore = null;
    hud.textContent = "Disconnected. Reconnecting...";
    setTimeout(connect, 2000);
  };
}

function celebrate() {
  const colors = [0x4ade80, 0xffb000, 0x38bdf8, 0xf472b6, 0xc084fc];

  for (let i = 0; i < 8; i += 1) {
    const color = new THREE.Color(colors[i % colors.length]);

    setTimeout(() => {
      burst(
        (Math.random() - 0.5) * WORLD_WIDTH * 0.8,
        40,
        (Math.random() - 0.5) * WORLD_HEIGHT * 0.8,
        color,
        24,
        260
      );
    }, i * 120);
  }
}

function checkForNewEvents() {
  const currentIds = activeEvents.map((event) => event.id);

  const newEvents = currentIds.filter(
    (id) => !previousEventIds.includes(id)
  );

  if (newEvents.length > 0) {
    soundEvent();
    document.body.classList.add("event-active");

    setTimeout(() => {
      document.body.classList.remove("event-active");
    }, 500);
  }

  previousEventIds = currentIds;
}

function updateHud() {
  renderUi();

  if (roomFull) return;

  const seconds = Math.ceil(timeLeft / 1000);
  const eventNames = activeEvents
    .map((event) => event.id)
    .join(", ");

  hud.textContent =
    `Level ${level} | Time: ${seconds}s | ` +
    `Events: ${eventNames || "None"}`;

  updateVotePanel();
}

function showVoteWinner(winnerId) {
  const panel = document.getElementById("vote-panel");

  if (!panel) return;

  const winnerOption = lastVoteOptions.find(
    (option) => option.id === winnerId
  );

  if (!winnerOption) return;

  for (const button of panel.querySelectorAll(".vote-button")) {
    if (button.dataset.option === winnerId) {
      button.classList.add("vote-winner");
    }
  }

  const timer = panel.querySelector(".vote-timer");

  if (timer) {
    timer.textContent = `Winner: ${winnerOption.label}`;
  }

  setTimeout(() => {
    currentVote = null;
    updateVotePanel();
  }, 3000);
}

/* ---------- controls ---------- */

function startJoystick(event) {
  unlockAudio();
  joystickActive = true;

  const rect = joystick.getBoundingClientRect();

  joystickCenterX = rect.left + rect.width / 2;
  joystickCenterY = rect.top + rect.height / 2;

  joystick.setPointerCapture(event.pointerId);
  updateJoystick(event);
}

function updateJoystick(event) {
  if (!joystickActive) return;

  const maxDistance = 45;
  const deadZone = 8;

  let deltaX = event.clientX - joystickCenterX;
  let deltaY = event.clientY - joystickCenterY;

  const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

  if (distance < deadZone) {
    joystickX = 0;
    joystickY = 0;
  } else {
    const limitedDistance = Math.min(distance, maxDistance);

    joystickX = deltaX / distance;
    joystickY = deltaY / distance;

    deltaX = (deltaX / distance) * limitedDistance;
    deltaY = (deltaY / distance) * limitedDistance;
  }

  joystickHandle.style.left = `${45 + deltaX}px`;
  joystickHandle.style.top = `${45 + deltaY}px`;
}

function stopJoystick() {
  joystickActive = false;
  joystickX = 0;
  joystickY = 0;

  joystickHandle.style.left = "45px";
  joystickHandle.style.top = "45px";
}

function setupControls() {
  document.addEventListener("pointerdown", unlockAudio);
  document.addEventListener("keydown", unlockAudio);

  joystick.addEventListener("pointerdown", startJoystick);
  joystick.addEventListener("pointermove", updateJoystick);
  joystick.addEventListener("pointerup", stopJoystick);
  joystick.addEventListener("pointercancel", stopJoystick);

  const keyMap = {
    ArrowLeft: "move_left",
    ArrowRight: "move_right",
    ArrowUp: "move_up",
    ArrowDown: "move_down",
    a: "move_left",
    d: "move_right",
    w: "move_up",
    s: "move_down"
  };

  window.addEventListener("keydown", (event) => {
    const action = keyMap[event.key];

    if (action && !heldActions.includes(action)) {
      heldActions.push(action);
    }
  });

  window.addEventListener("keyup", (event) => {
    const action = keyMap[event.key];

    if (action) {
      heldActions = heldActions.filter((item) => item !== action);
    }
  });
}

function sendInput() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  if (roomFull) return;

  const actions = [...heldActions];

  if (joystickY < -0.3) actions.push("move_up");
  if (joystickY > 0.3) actions.push("move_down");
  if (joystickX < -0.3) actions.push("move_left");
  if (joystickX > 0.3) actions.push("move_right");

  if (actions.length > 0) {
    socket.send(JSON.stringify({
      type: "input",
      room_id: ROOM_ID,
      actions: actions
    }));
  }
}

/* ---------- render loop ---------- */

let shake = 0;
let lastFrame = performance.now();
let frameCount = 0;
let fpsTimer = 0;
let qualityLowered = LOW_QUALITY;

function frame(now) {
  requestAnimationFrame(frame);

  const delta = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  const seconds = now / 1000;
  const follow = 1 - Math.exp(-delta * 14);

  frameCount += 1;
  fpsTimer += delta;

  if (fpsTimer >= 2) {
    const fps = frameCount / fpsTimer;

    if (fps < 28 && !qualityLowered) {
      qualityLowered = true;
      pixelRatio = 1;
      renderer.setPixelRatio(1);
      resize();
    }

    frameCount = 0;
    fpsTimer = 0;
  }

  const speedBoost = activeEvents.some((event) => event.id === "speed_boost");
  const reversed = activeEvents.some(
    (event) => event.id === "reverse_controls"
  );

  scene.background.lerp(reversed ? BG_REVERSED : BG_NORMAL, 0.08);

  for (const object of playerObjects.values()) {
    const position = object.group.position;
    const dx = object.targetX - position.x;
    const dz = object.targetZ - position.z;
    const moving = Math.abs(dx) + Math.abs(dz) > 1.5;

    position.x += dx * follow;
    position.z += dz * follow;

    object.body.rotation.y += delta * (moving ? 3.2 : 0.8);
    object.body.position.y =
      20 + Math.sin(seconds * 3 + object.wobble) * 2;

    if (object.ring.visible) {
      object.ring.material.opacity = 0.6 + Math.sin(seconds * 5) * 0.25;
    }

    if (speedBoost && moving) {
      emitParticle(position.x, 14, position.z, object.color, 30, 0.35);
    }
  }

  for (const object of shardObjects.values()) {
    object.crystal.rotation.y += delta * 2.5;
    object.group.position.y =
      20 + Math.sin(seconds * 2.5 + object.phase) * 4;
  }

  for (const object of wallObjects.values()) {
    object.mesh.position.x += (object.targetX - object.mesh.position.x) * follow;
    object.mesh.position.z += (object.targetZ - object.mesh.position.z) * follow;

    if (!object.isSolid) {
      object.material.emissiveIntensity = 0.7 + Math.sin(seconds * 6) * 0.3;
    }
  }

  updateParticles(delta);

  shake = Math.max(0, shake - delta * 2.5);

  camera.position.set(
    cameraBase.x + (Math.random() - 0.5) * shake * 14,
    cameraBase.y + (Math.random() - 0.5) * shake * 14,
    cameraBase.z
  );
  camera.lookAt(0, 0, 0);

  renderer.render(scene, camera);
}

setupControls();
connect();
requestAnimationFrame(frame);
setInterval(sendInput, INPUT_INTERVAL_MS);

/* ---------- stream features ---------- */

const EVENT_LABELS = {
  double_points: "\u2728 Double Points",
  magnet: "\uD83E\uDDF2 Magnet",
  molasses: "\uD83D\uDC0C Molasses",
  speed_boost: "\u26A1 Speed Boost",
  reverse_controls: "\uD83D\uDD04 Reversed Controls",
  moving_walls: "\uD83E\uDDF1 Moving Walls",
  extra_shards: "\uD83D\uDC8E Extra Shards",
  shield: "\uD83D\uDEE1 Shield"
};

const uiEvents = document.createElement("div");
uiEvents.style.cssText =
  "position:absolute;top:46px;right:10px;display:flex;" +
  "flex-direction:column;align-items:flex-end;gap:6px;";
ui.appendChild(uiEvents);

setInterval(() => {
  const now = Date.now();
  let eventHtml = "";

  for (const event of activeEvents) {
    const left = Math.min(60, Math.max(0, Math.ceil((event.ends_at - now) / 1000)));
    const label = EVENT_LABELS[event.id] || event.id;

    eventHtml +=
      `<div style="background:rgba(0,0,0,0.7);border:2px solid #ffb000;` +
      `border-radius:10px;padding:5px 10px;font-weight:700;font-size:14px">` +
      `${escapeHtml(label)} \u00B7 ${left}s</div>`;
  }

  uiEvents.innerHTML = eventHtml;

  const panel = document.getElementById("vote-panel");

  if (!panel || !currentVote || currentVote.resolved) return;

  let total = 0;

  for (const option of currentVote.options) {
    total += currentVote.tally[option.id] || 0;
  }

  for (const button of panel.querySelectorAll(".vote-button")) {
    if (button.classList.contains("vote-winner")) continue;

    const count = currentVote.tally[button.dataset.option] || 0;
    const percent = total ? Math.round((count / total) * 100) : 0;

    button.style.background =
      `linear-gradient(90deg, #4b4bff ${percent}%, #2b2b45 ${percent}%)`;
  }

}, 250);


function updateVotePanel() {
  let panel = document.getElementById("vote-panel");

  if (!panel) {
    panel = document.createElement("div");
    panel.id = "vote-panel";
    document.body.appendChild(panel);
  }

  if (!currentVote || currentVote.resolved) {
    if (voteTimer) {
      clearInterval(voteTimer);
      voteTimer = null;
    }

    panel.style.display = "none";
    panel.dataset.sig = "";
    return;
  }

  panel.style.display = "block";

  const signature =
    currentVote.options.map((option) => option.id).join("|") +
    currentVote.ends_at;

  if (panel.dataset.sig !== signature) {
    panel.dataset.sig = signature;
    panel.innerHTML = '<div class="vote-timer"></div>';

    for (const option of currentVote.options) {
      const button = document.createElement("button");

      button.className = "vote-button";
      button.dataset.option = option.id;
      button.onclick = () => {
        unlockAudio();

        socket.send(JSON.stringify({
          type: "cast_vote",
          room_id: ROOM_ID,
          option_id: option.id
        }));
      };

      panel.appendChild(button);
    }
  }

  if (panel.querySelector(".vote-winner")) return;

  const secondsLeft = Math.max(
    0,
    Math.ceil((currentVote.ends_at - Date.now()) / 1000)
  );

  const timer = panel.querySelector(".vote-timer");
  const timerText = `Vote ends in ${secondsLeft}s`;

  if (timer && timer.textContent !== timerText) {
    timer.textContent = timerText;
  }

  currentVote.options.forEach((option, index) => {
    const button = panel.querySelector(
      `.vote-button[data-option="${option.id}"]`
    );

    if (!button) return;

    const count = currentVote.tally[option.id] || 0;
    const text = `${index + 1}. ${option.label} (${count})`;

    if (button.textContent !== text) {
      button.textContent = text;
    }
  });
}


{
  const vignette = document.createElement("div");
  vignette.style.cssText =
    "position:fixed;inset:0;pointer-events:none;z-index:1;" +
    "background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(10,10,30,0.45) 100%);";
  document.body.appendChild(vignette);
}


const puColors = { speed: 0xffd23f, double: 0x4be37a, magnet: 0xb46bff, shield: 0x4db8ff };
const puLabels = { speed: "Speed", double: "2x Points", magnet: "Magnet", shield: "Shield", freeze: "Frozen" };
const puObjects = new Map();
const puHud = document.createElement("div");
puHud.style.cssText =
  "position:fixed;left:12px;bottom:12px;color:#fff;font:14px sans-serif;" +
  "text-shadow:0 0 4px #000;pointer-events:none;z-index:5;white-space:pre";
document.body.appendChild(puHud);

function syncPowerups(msg) {
  const list = msg.powerups || [];
  const seen = new Set();
  for (const p of list) {
    seen.add(p.id);
    if (puObjects.has(p.id)) continue;
    const color = puColors[p.kind] || 0xffffff;
    const mesh = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.8 });
    mesh.add(new THREE.Mesh(new THREE.TorusGeometry(24, 7, 14, 32), mat));
    mesh.add(new THREE.Mesh(new THREE.SphereGeometry(10, 16, 12), mat));
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 7, 140, 16, 1, true),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
    );
    beam.position.y = 70;
    mesh.add(beam);
    mesh.position.set(toX(p.x + 16), 22, toZ(p.y + 16));
    scene.add(mesh);
    puObjects.set(p.id, mesh);
  }
  for (const [id, mesh] of [...puObjects]) {
    if (seen.has(id)) continue;
    scene.remove(mesh);
    mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    puObjects.delete(id);
  }
  puHud.textContent = (msg.fx_list || [])
    .map((f) => `${f.name}: ${puLabels[f.kind] || f.kind} ${Math.ceil(f.left / 1000)}s`)
    .join("\n");
}

(function spinPowerups() {
  const t = performance.now() / 1000;
  for (const mesh of puObjects.values()) {
    mesh.rotation.y = t * 3;
    mesh.scale.setScalar(1 + 0.12 * Math.sin(t * 5));
    mesh.position.y = 22 + Math.sin(t * 2.5) * 4;
  }
  requestAnimationFrame(spinPowerups);
})();


const lvlCard = document.createElement("div");
lvlCard.style.cssText =
  "position:fixed;left:50%;top:18%;transform:translateX(-50%);display:none;" +
  "background:rgba(10,14,30,0.88);color:#fff;font:16px sans-serif;padding:18px 28px;" +
  "border-radius:14px;border:2px solid #ffd23f;text-align:center;z-index:20;" +
  "pointer-events:none;min-width:240px";
document.body.appendChild(lvlCard);

function showLevelResults(msg) {
  const results = msg.level_results || [];
  if (!msg.level_complete || results.length === 0) {
    lvlCard.style.display = "none";
    return;
  }
  const medals = ["\uD83E\uDD47", "\uD83E\uDD48", "\uD83E\uDD49"];
  lvlCard.innerHTML =
    '<div style="font-size:26px;font-weight:700;margin-bottom:8px">Level complete!</div>' +
    results
      .map(
        (r, i) =>
          `<div>${medals[i] || ""} ${escapeHtml(r.name)} \u2014 ${r.shards} shards` +
          (r.bonus ? ` <b style="color:#ffd23f">+${r.bonus}</b>` : "") +
          "</div>"
      )
      .join("");
  lvlCard.style.display = "block";
}
