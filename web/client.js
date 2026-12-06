const SERVER_URL = "ws://localhost:8080";
const ROOM_ID = "room_001";

const canvas = document.getElementById("game");
const context = canvas.getContext("2d");
const hud = document.getElementById("hud");

let socket;
let players = {};
let activeEvents = [];
let currentVote = null;
let timeLeft = 0;
let heldActions = [];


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
      currentVote = message.current_vote;
      timeLeft = message.time_left_ms;

      updateHud();
    }
  };

  socket.onclose = () => {
    hud.textContent = "Disconnected. Reconnecting...";
    setTimeout(connect, 2000);
  };
}


function updateHud() {
  const seconds = Math.ceil(timeLeft / 1000);
  const eventNames = activeEvents
    .map((event) => event.id)
    .join(", ");

  hud.textContent = `Time: ${seconds}s | Events: ${eventNames || "None"}`;
}


function setupControls() {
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

  if (heldActions.length > 0) {
    socket.send(JSON.stringify({
      type: "input",
      room_id: ROOM_ID,
      actions: heldActions
    }));
  }
}


function draw() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight * 0.7;

  context.fillStyle = "#181828";
  context.fillRect(0, 0, canvas.width, canvas.height);

  for (const playerId in players) {
    const player = players[playerId];

    context.fillStyle = "#38bdf8";
    context.fillRect(player.x, player.y, 32, 32);

    context.fillStyle = "white";
    context.fillText(player.id, player.x, player.y - 8);
  }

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
