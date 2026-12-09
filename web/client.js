const SERVER_URL = "ws://localhost:8080";
const ROOM_ID = "room_001";

const canvas = document.getElementById("game");
const context = canvas.getContext("2d");
const hud = document.getElementById("hud");

let socket;
let players = {};
let activeEvents = [];
let previousEventIds = [];
let currentVote = null;
let lastVoteOptions = [];
let voteTimer = null;
let shards = [];
let walls = [];
let winner = null;
let timeLeft = 0;
let heldActions = [];

const joystick = document.getElementById("joystick");
const joystickHandle = document.getElementById("joystick-handle");

let joystickActive = false;
let joystickCenterX = 0;
let joystickCenterY = 0;
let joystickX = 0;
let joystickY = 0;

function connect() {
  socket = new WebSocket(SERVER_URL);

  socket.onopen = () => {
    hud.textContent = "Connected";

    socket.send(JSON.stringify({
      type: "join",
      room_id: ROOM_ID
    }));
  };

  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);

    if (message.type === "state_snapshot") {
      players = {};

      for (const player of message.players) {
        players[player.id] = player;
      }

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
      winner = message.winner;
      timeLeft = message.time_left_ms;

      updateHud();
    }

    if (message.type === "vote_result") {
      showVoteWinner(message.winner);
    }
  };

  socket.onclose = () => {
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
    document.body.classList.add("event-active");

    setTimeout(() => {
      document.body.classList.remove("event-active");
    }, 500);
  }

  previousEventIds = currentIds;
}

function showWinner() {
  if (!winner) return;

  context.fillStyle = "rgba(0, 0, 0, 0.75)";
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = "white";
  context.font = "bold 42px sans-serif";
  context.textAlign = "center";
  context.fillText(
    `${winner} wins!`,
    canvas.width / 2,
    canvas.height / 2 - 60
  );

  context.font = "24px sans-serif";

  const playerIds = Object.keys(players);
  const scoreLines = playerIds.map(
    (id) => `${id}: ${players[id].score}`
  );

  scoreLines.forEach((line, index) => {
    context.fillText(
      line,
      canvas.width / 2,
      canvas.height / 2 - 10 + index * 30
    );
  });

  context.font = "20px sans-serif";
  context.fillText(
    "Next match starting soon...",
    canvas.width / 2,
    canvas.height / 2 + 40 + scoreLines.length * 30
  );
}

function updateHud() {
  const seconds = Math.ceil(timeLeft / 1000);
  const eventNames = activeEvents
    .map((event) => event.id)
    .join(", ");

  hud.textContent = `Time: ${seconds}s | Events: ${eventNames || "None"}`;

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

  for (const option of currentVote.options) {
    const count = currentVote.tally[option.id] || 0;

    html += `
      <button class="vote-button" data-option="${option.id}">
        ${option.label} (${count})
      </button>
    `;
  }

  panel.innerHTML = html;

  for (const button of panel.querySelectorAll(".vote-button")) {
    button.onclick = () => {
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
  joystick.addEventListener("pointerdown", startJoystick);
  joystick.addEventListener("pointermove", updateJoystick);
  joystick.addEventListener("pointerup", stopJoystick);
  joystick.addEventListener("pointercancel", stopJoystick);

  const buttons = document.querySelectorAll("button");

  for (const button of buttons) {
    const action = button.dataset.action;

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
}

function sendInput() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;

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

  context.fillStyle = "#181828";
  context.fillRect(0, 0, canvas.width, canvas.height);

  for (const shard of shards) {
    if (shard.collected) continue;

    context.fillStyle = "#facc15";
    context.beginPath();
    context.arc(shard.x + 16, shard.y + 16, 10, 0, Math.PI * 2);
    context.fill();
  }

  for (const wall of walls) {
    context.fillStyle = "#ef4444";
    context.fillRect(wall.x, wall.y, wall.w, wall.h);
  }

  for (const playerId in players) {
    const player = players[playerId];

    if (player.shielded) {
      context.fillStyle = "#a78bfa";
    } else {
      context.fillStyle = "#38bdf8";
    }

    context.fillRect(player.x, player.y, 32, 32);

    context.fillStyle = "white";
    context.fillText(player.id, player.x, player.y - 8);
  }

  showWinner();

  requestAnimationFrame(draw);
}

function gameLoop() {
  sendInput();
  requestAnimationFrame(gameLoop);
}

setupControls();
connect();
draw();
gameLoop();
