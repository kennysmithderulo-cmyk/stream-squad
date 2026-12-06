const TICK_RATE = 20;
const MATCH_DURATION_MS = 180000;
const WINNING_SCORE = 10;

export class Match {
  constructor() {
    this.players = new Map();
    this.tick = 0;
    this.startedAt = Date.now();
    this.phase = "playing";
    this.activeEvents = [];
    this.currentVote = null;
  }

  addPlayer(socket) {
    const playerId = `player_${this.players.size + 1}`;

    this.players.set(socket, {
      id: playerId,
      x: 120 + this.players.size * 100,
      y: 320,
      vx: 0,
      vy: 0,
      score: 0,
      speedMultiplier: 1,
      controlsReversed: false,
      queuedActions: []
    });
  }

  removePlayer(socket) {
    this.players.delete(socket);
  }

  queueInput(socket, actions) {
    const player = this.players.get(socket);

    if (!player || this.phase !== "playing") return;

    player.queuedActions.push(...(actions || []));
  }

  update() {
    if (this.phase !== "playing") return;

    this.tick += 1;

    for (const player of this.players.values()) {
      this.applyInput(player);
      this.applyPhysics(player);
      this.applyEvents(player);
    }

    if (Date.now() - this.startedAt >= MATCH_DURATION_MS) {
      this.phase = "ended";
    }
  }

  applyInput(player) {
    const actions = player.queuedActions;
    player.queuedActions = [];

    let directionX = 0;
    let directionY = 0;

    for (const action of actions) {
      if (action === "move_left") directionX -= 1;
      if (action === "move_right") directionX += 1;
      if (action === "move_up") directionY -= 1;
      if (action === "move_down") directionY += 1;
    }

    if (player.controlsReversed) {
      directionX *= -1;
      directionY *= -1;
    }

    const speed = 260 * player.speedMultiplier;

    player.vx = directionX * speed;
    player.vy = directionY * speed;
  }

  applyPhysics(player) {
    const deltaTime = 1 / 20;

    player.x += player.vx * deltaTime;
    player.y += player.vy * deltaTime;

    player.x = Math.max(20, Math.min(1240, player.x));
    player.y = Math.max(20, Math.min(680, player.y));
  }

  applyEvents(player) {
    for (const event of this.activeEvents) {
      if (event.id === "speed_boost") {
        player.speedMultiplier = 1.6;
      }

      if (event.id === "reverse_controls") {
        player.controlsReversed = true;
      }
    }
  }

  getPlayerSummaries() {
    return [...this.players.values()].map((player) => ({
      id: player.id,
      x: player.x,
      y: player.y,
      score: player.score
    }));
  }

  getState() {
    return {
      type: "state_snapshot",
      tick: this.tick,
      phase: this.phase,
      time_left_ms: Math.max(
        0,
        MATCH_DURATION_MS - (Date.now() - this.startedAt)
      ),
      players: this.getPlayerSummaries(),
      active_events: this.activeEvents,
      current_vote: this.currentVote
    };
  }
}
