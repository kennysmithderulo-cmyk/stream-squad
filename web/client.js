const SERVER_URL = `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.host}`;
const ROOM_ID = "room_001";
const WORLD_WIDTH = 1280;
const WORLD_HEIGHT = 720;
const INPUT_INTERVAL_MS = 50;

const canvas = document.getElementById("game");
const context = canvas.getContext("2d");
const hud = document.getElementById("hud");

let socket;
let myPlayerId = null;
let roomFull = false;
let players = {};
let activeEvents = [];
let previousEventIds = [];
let currentVote = null;
let lastVoteOptions = [];
let voteTimer = null;
let shards = [];
let walls = [];
let leaderboard = [];
let winner = null;
let timeLeft = 0;
let heldActions = [];
let previousTotalScore = null;
let audioContext = null;

let level = 1;
let levelCount = 1;
let levelName = "";
let levelGoal = 0;
let levelCollected = 0;
let levelComplete = false;
let maxPlayers = 12;
let previousLevel = null;

const joystick = document.getElementById("joystick");
const joystickHandle = document.getElementById("joystick-handle");

let joystickActive = false;
let joystickCenterX = 0;
let joystickCenterY = 0;
let joystickX = 0;
let joystickY = 0;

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

function checkScoreSounds() {
  const me = players[myPlayerId];

  if (!me) return;

  if (previousTotalScore !== null) {
    if (me.score > previousTotalScore) soundCollect();
    if (me.score < previousTotalScore) soundHit();
  }

  previousTotalScore = me.score;
}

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
      players = {};

      for (const player of message.players) {
        players[player.id] = player;
      }

      checkScoreSounds();

      activeEvents = message.active_events;
      checkForNewEvents();

      if (message.current_vote) {
        currentVote = message.current_vote;
        lastVoteOptions = currentVote.options;

        if (!voteTimer) {
          voteTimer = setInterval(updateVotePanel, 1000);
        }
      }

      shards = message.shards;
      walls = message.walls || [];
      leaderboard = message.leaderboard || [];
      winner = message.winner;
      timeLeft = message.time_left_ms;

      level = message.level || 1;
      levelCount = message.level_count || 1;
      levelName = message.level_name || "";
      levelGoal = message.level_goal || 0;
      levelCollected = message.level_collected || 0;
      levelComplete = Boolean(message.level_complete);
      maxPlayers = message.max_players || maxPlayers;

      if (previousLevel !== null && level > previousLevel) {
        soundLevelUp();
      }

      previousLevel = level;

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

function sortedPlayers() {
  return Object.values(players).sort((a, b) => b.score - a.score);
}

function drawScoreboard() {
  const list = sortedPlayers().slice(0, 8);

  if (list.length === 0) return;

  const panelWidth = 190;
  const rowHeight = 24;
  const panelHeight = 30 + list.length * rowHeight;
  const x = WORLD_WIDTH - panelWidth - 12;
  const y = 12;

  context.fillStyle = "rgba(0, 0, 0, 0.55)";
  context.fillRect(x, y, panelWidth, panelHeight);

  context.textAlign = "left";
  context.font = "bold 14px sans-serif";
  context.fillStyle = "white";
  context.fillText(
    `Players ${Object.keys(players).length}/${maxPlayers}`,
    x + 10,
    y + 20
  );

  context.font = "14px sans-serif";

  list.forEach((player, index) => {
    const rowY = y + 30 + index * rowHeight + 14;

    context.fillStyle = player.color || "#38bdf8";
    context.fillRect(x + 10, rowY - 11, 12, 12);

    context.fillStyle = player.id === myPlayerId ? "#facc15" : "white";
    context.fillText(player.name, x + 28, rowY);

    context.textAlign = "right";
    context.fillText(String(player.score), x + panelWidth - 10, rowY);
    context.textAlign = "left";
  });
}

function drawLevelBanner() {
  context.textAlign = "left";
  context.font = "bold 20px sans-serif";
  context.fillStyle = "white";
  context.fillText(
    `Level ${level}/${levelCount}: ${levelName}`,
    16,
    30
  );

  context.font = "16px sans-serif";
  context.fillStyle = "#facc15";
  context.fillText(`Shards ${levelCollected}/${levelGoal}`, 16, 54);

  if (levelComplete) {
    context.fillStyle = "rgba(0, 0, 0, 0.6)";
    context.fillRect(0, WORLD_HEIGHT / 2 - 50, WORLD_WIDTH, 100);

    context.fillStyle = "#4ade80";
    context.textAlign = "center";
    context.font = "bold 48px sans-serif";
    context.fillText(
      "Level complete!",
      WORLD_WIDTH / 2,
      WORLD_HEIGHT / 2 + 16
    );
    context.textAlign = "left";
  }
}

function showWinner() {
  if (!winner) return;

  context.fillStyle = "rgba(0, 0, 0, 0.75)";
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = "white";
  context.textAlign = "center";

  let y = canvas.height / 2 - 90;

  context.font = "bold 42px sans-serif";
  context.fillText(`${winner} wins!`, canvas.width / 2, y);

  context.font = "24px sans-serif";
  y += 40;

  for (const player of sortedPlayers().slice(0, 6)) {
    context.fillText(
      `${player.name}: ${player.score}`,
      canvas.width / 2,
      y
    );
    y += 30;
  }

  if (leaderboard.length > 0) {
    y += 15;
    context.font = "bold 24px sans-serif";
    context.fillText("Leaderboard (wins)", canvas.width / 2, y);

    context.font = "22px sans-serif";
    y += 30;

    for (const entry of leaderboard.slice(0, 5)) {
      context.fillText(
        `${entry.name}: ${entry.wins}`,
        canvas.width / 2,
        y
      );
      y += 28;
    }
  }

  context.font = "20px sans-serif";
  context.fillText(
    "Next match starting soon...",
    canvas.width / 2,
    y + 20
  );
}

function updateHud() {
  if (roomFull) return;

  const seconds = Math.ceil(timeLeft / 1000);
  const eventNames = activeEvents
    .map((event) => event.id)
    .join(", ");

  hud.textContent =
    `Level ${level}/${levelCount} | Time: ${seconds}s | ` +
    `Events: ${eventNames || "None"}`;

  updateVotePanel();
}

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
    return;
  }

  panel.style.display = "block";

  const secondsLeft = Math.max(
    0,
    Math.ceil((currentVote.ends_at - Date.now()) / 1000)
  );

  let html = `<div class="vote-timer">Vote ends in ${secondsLeft}s</div>`;

  currentVote.options.forEach((option, index) => {
    const count = currentVote.tally[option.id] || 0;

    html += `
      <button class="vote-button" data-option="${option.id}">
        ${index + 1}. ${option.label} (${count})
      </button>
    `;
  });

  panel.innerHTML = html;

  for (const button of panel.querySelectorAll(".vote-button")) {
    button.onclick = () => {
      unlockAudio();

      socket.send(JSON.stringify({
        type: "cast_vote",
        room_id: ROOM_ID,
        option_id: button.dataset.option
      }));
    };
  }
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

  const buttons = document.querySelectorAll("button");

  for (const button of buttons) {
    const action = button.dataset.action;

    if (!action) continue;

    button.addEventListener("touchstart", (event) => {
      event.preventDefault();

      if (!heldActions.includes(action)) {
        heldActions.push(action);
      }
    });

    button.addEventListener("touchend", (event) => {
      event.preventDefault();
      heldActions = heldActions.filter((item) => item !== action);
    });

    button.addEventListener("mousedown", () => {
      if (!heldActions.includes(action)) {
        heldActions.push(action);
      }
    });

    button.addEventListener("mouseup", () => {
      heldActions = heldActions.filter((item) => item !== action);
    });
  }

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

function draw() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight * 0.7;

  context.fillStyle = "#0b0b14";
  context.fillRect(0, 0, canvas.width, canvas.height);

  const scale = Math.min(
    canvas.width / WORLD_WIDTH,
    canvas.height / WORLD_HEIGHT
  );
  const offsetX = (canvas.width - WORLD_WIDTH * scale) / 2;
  const offsetY = (canvas.height - WORLD_HEIGHT * scale) / 2;

  context.save();
  context.translate(offsetX, offsetY);
  context.scale(scale, scale);

  context.fillStyle = "#181828";
  context.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  for (const shard of shards) {
    if (shard.collected) continue;

    context.fillStyle = "#facc15";
    context.beginPath();
    context.arc(shard.x + 16, shard.y + 16, 10, 0, Math.PI * 2);
    context.fill();
  }

  for (const wall of walls) {
    context.fillStyle = wall.kind === "solid" ? "#64748b" : "#ef4444";
    context.fillRect(wall.x, wall.y, wall.w, wall.h);
  }

  context.font = "14px sans-serif";
  context.textAlign = "left";

  for (const playerId in players) {
    const player = players[playerId];
    const isMe = player.id === myPlayerId;

    context.fillStyle = player.shielded
      ? "#a78bfa"
      : player.color || "#38bdf8";

    context.fillRect(player.x, player.y, 32, 32);

    if (isMe) {
      context.strokeStyle = "white";
      context.lineWidth = 3;
      context.strokeRect(player.x - 1, player.y - 1, 34, 34);
    }

    context.fillStyle = isMe ? "#facc15" : "white";
    context.fillText(player.name || player.id, player.x, player.y - 8);
  }

  drawLevelBanner();
  drawScoreboard();

  context.restore();

  showWinner();

  requestAnimationFrame(draw);
}

setupControls();
connect();
draw();
setInterval(sendInput, INPUT_INTERVAL_MS);
