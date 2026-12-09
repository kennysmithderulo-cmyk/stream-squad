import { createVote, resolveVote } from "./votes.js";

const TICK_RATE = 20;
const MATCH_DURATION_MS = 180000;
const WINNING_SCORE = 10;
const PLAYER_SIZE = 32;
const WALL_WIDTH = 28;
const WALL_HEIGHT = 180;
const HIT_COOLDOWN_MS = 1000;

function cleanPlayerName(name) {
  if (typeof name !== "string") return "";

  return name.replace(/[^\w \-]/g, "").trim().slice(0, 16);
}

export class Match {
  constructor() {
    this.players = new Map();
    this.onVoteResult = null;
    this.wins = {};
    this.resetMatch();
  }

  resetMatch() {
    this.tick = 0;
    this.startedAt = Date.now();
    this.endedAt = null;
    this.phase = "playing";
    this.activeEvents = [];
    this.currentVote = null;
    this.shards = [];

    for (let i = 0; i < 8; i += 1) {
      this.shards.push({
        id: `shard_${i}`,
        x: 100 + Math.random() * 1040,
        y: 100 + Math.random() * 480,
        collected: false
      });
    }

    let index = 0;

    for (const player of this.players.values()) {
      player.x = 120 + index * 100;
      player.y = 320;
      player.vx = 0;
      player.vy = 0;
      player.score = 0;
      player.speedMultiplier = 1;
      player.controlsReversed = false;
      player.shielded = false;
      player.hitUntil = 0;
      player.spawnX = player.x;
      player.queuedActions = [];
      index += 1;
    }
  }

  addPlayer(socket, name) {
    this.playerCounter = (this.playerCounter || 0) + 1;
    const playerId = `player_${this.playerCounter}`;
    const spawnX = 120 + this.players.size * 100;

    this.players.set(socket, {
      id: playerId,
      name: cleanPlayerName(name) || playerId,
      x: spawnX,
      y: 320,
      spawnX,
      vx: 0,
      vy: 0,
      score: 0,
      speedMultiplier: 1,
      controlsReversed: false,
      shielded: false,
      hitUntil: 0,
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

  endMatch() {
    if (this.phase === "ended") return;

    this.phase = "ended";

    const winnerPlayer = this.getWinnerPlayer();

    if (winnerPlayer) {
      const name = winnerPlayer.name;
      this.wins[name] = (this.wins[name] || 0) + 1;
    }
  }

  update() {
    if (this.phase === "ended") {
      if (this.endedAt === null) this.endedAt = Date.now();

      if (Date.now() - this.endedAt >= 5000) {
        this.resetMatch();
      }

      return;
    }

    if (this.phase !== "playing") return;

    this.tick += 1;

    for (const player of this.players.values()) {
      this.applyInput(player);
      this.applyPhysics(player);
      this.applyEvents(player);
    }

    this.updateVote();
    this.checkWallCollisions();
    this.checkShardCollisions();

    if (
      this.phase === "playing" &&
      Date.now() - this.startedAt >= MATCH_DURATION_MS
    ) {
      this.endMatch();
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
    const deltaTime = 1 / TICK_RATE;

    player.x += player.vx * deltaTime;
    player.y += player.vy * deltaTime;

    player.x = Math.max(20, Math.min(1240, player.x));
    player.y = Math.max(20, Math.min(680, player.y));
  }

  applyEvents(player) {
    player.speedMultiplier = 1;
    player.controlsReversed = false;
    player.shielded = false;

    for (const event of this.activeEvents) {
      if (event.id === "speed_boost") {
        player.speedMultiplier = 1.6;
      }

      if (event.id === "reverse_controls") {
        player.controlsReversed = true;
      }

      if (event.id === "shield") {
        player.shielded = true;
      }
    }
  }

  getWalls() {
    const event = this.activeEvents.find(
      (item) => item.id === "moving_walls"
    );

    if (!event) return [];

    const elapsed = (Date.now() - event.started_at) / 1000;
    const rows = [100, 290, 480];

    return rows.map((y, index) => ({
      id: `wall_${index}`,
      x: 620 + Math.sin(elapsed * 1.5 + index * 2) * 450,
      y,
      w: WALL_WIDTH,
      h: WALL_HEIGHT
    }));
  }

  checkWallCollisions() {
    const walls = this.getWalls();

    if (walls.length === 0) return;

    const now = Date.now();

    for (const player of this.players.values()) {
      if (player.shielded) continue;
      if (now < player.hitUntil) continue;

      for (const wall of walls) {
        const overlapX =
          player.x < wall.x + wall.w && player.x + PLAYER_SIZE > wall.x;
        const overlapY =
          player.y < wall.y + wall.h && player.y + PLAYER_SIZE > wall.y;

        if (overlapX && overlapY) {
          player.score = Math.max(0, player.score - 1);
          player.x = player.spawnX;
          player.y = 320;
          player.hitUntil = now + HIT_COOLDOWN_MS;
          break;
        }
      }
    }
  }

  updateVote() {
    const now = Date.now();

    this.activeEvents = this.activeEvents.filter(
      (event) => event.ends_at > now
    );

    if (!this.currentVote) {
      return;
    }

    if (Date.now() >= this.currentVote.ends_at) {
      const winningEventId = resolveVote(this.currentVote);

      if (winningEventId) {
        this.applyViewerEvent(winningEventId);
      }

      if (this.onVoteResult) {
        this.onVoteResult(winningEventId);
      }

      this.currentVote = null;
    }
  }

  applyViewerEvent(eventId) {
    const alreadyActive = this.activeEvents.some(
      (event) => event.id === eventId
    );

    if (alreadyActive) {
      return;
    }

    const event = {
      id: eventId,
      started_at: Date.now(),
      ends_at: Date.now() + 10000
    };

    if (eventId === "speed_boost") {
      event.ends_at = Date.now() + 10000;
    }

    if (eventId === "reverse_controls") {
      event.ends_at = Date.now() + 8000;
    }

    if (eventId === "moving_walls") {
      event.ends_at = Date.now() + 12000;
    }

    if (eventId === "extra_shards") {
      event.ends_at = Date.now();
    }

    if (eventId === "shield") {
      event.ends_at = Date.now() + 10000;
    }

    this.activeEvents.push(event);

    if (eventId === "extra_shards") {
      this.spawnExtraShards();
    }
  }

  spawnExtraShards() {
    for (let i = 0; i < 3; i += 1) {
      this.shards.push({
        id: `shard_${Date.now()}_${i}`,
        x: 100 + Math.random() * 1040,
        y: 100 + Math.random() * 480,
        collected: false
      });
    }
  }

  checkShardCollisions() {
    for (const player of this.players.values()) {
      for (const shard of this.shards) {
        if (shard.collected) continue;

        const distanceX = Math.abs(player.x - shard.x);
        const distanceY = Math.abs(player.y - shard.y);

        if (distanceX < 24 && distanceY < 24) {
          shard.collected = true;
          player.score += 1;

          if (player.score >= WINNING_SCORE) {
            this.endMatch();
          }
        }
      }
    }
  }

  getWinnerPlayer() {
    let winner = null;
    let highestScore = -1;

    for (const player of this.players.values()) {
      if (player.score > highestScore) {
        highestScore = player.score;
        winner = player;
      }
    }

    return winner;
  }

  getLeaderboard() {
    return Object.entries(this.wins)
      .map(([name, wins]) => ({ name, wins }))
      .sort((a, b) => b.wins - a.wins);
  }

  getPlayerSummaries() {
    return [...this.players.values()].map((player) => ({
      id: player.id,
      name: player.name,
      x: player.x,
      y: player.y,
      score: player.score,
      shielded: player.shielded
    }));
  }

  getState() {
    const winnerPlayer =
      this.phase === "ended" ? this.getWinnerPlayer() : null;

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
      current_vote: this.currentVote,
      shards: this.shards,
      walls: this.getWalls(),
      leaderboard: this.getLeaderboard(),
      winner: winnerPlayer ? winnerPlayer.name : null
    };
  }
}
