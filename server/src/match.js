import { resolveVote } from "./votes.js";
import { LEVELS, getLevel } from "./levels.js";

const TICK_RATE = 20;
const PLAYER_SIZE = 32;
const WALL_WIDTH = 28;
const WALL_HEIGHT = 180;
const HIT_COOLDOWN_MS = 1000;
const INTERMISSION_MS = 6000;
const BASE_SPEED = 260;
const MAX_PLAYERS = 12;
const INPUT_HOLD_MS = 120;

const COLORS = [
  "#38bdf8",
  "#f472b6",
  "#4ade80",
  "#fb923c",
  "#c084fc",
  "#facc15",
  "#2dd4bf",
  "#f87171",
  "#a3e635",
  "#60a5fa",
  "#e879f9",
  "#fbbf24"
];

function cleanPlayerName(name) {
  if (typeof name !== "string") return "";

  return name.replace(/[^\w \-]/g, "").trim().slice(0, 16);
}

function spawnPoint(index) {
  return {
    x: 60 + (index % 5) * 80,
    y: 320 + (Math.floor(index / 5) % 4) * 60
  };
}

function overlaps(x, y, wall) {
  return (
    x < wall.x + wall.w &&
    x + PLAYER_SIZE > wall.x &&
    y < wall.y + wall.h &&
    y + PLAYER_SIZE > wall.y
  );
}

export class Match {
  constructor() {
    this.players = new Map();
    this.onVoteResult = null;
    this.wins = {};
    this.playerCounter = 0;
    this.maxPlayers = MAX_PLAYERS;
    this.resetMatch();
  }

  get level() {
    return getLevel(this.levelIndex);
  }

  isFull() {
    return this.players.size >= MAX_PLAYERS;
  }

  resetMatch() {
    this.tick = 0;
    this.endedAt = null;
    this.phase = "playing";
    this.activeEvents = [];
    this.currentVote = null;
    this.intermissionUntil = 0;
    this.frozenAt = 0;

    for (const player of this.players.values()) {
      player.score = 0;
      player.speedMultiplier = 1;
      player.controlsReversed = false;
      player.shielded = false;
      player.hitUntil = 0;
    }

    this.startLevel(0);
  }

  startLevel(levelIndex) {
    this.levelIndex = levelIndex;
    this.levelCollected = 0;
    this.levelResults = [];
    for (const p of this.players.values()) p.levelShards = 0;
    this.startedAt = Date.now();
    this.levelStartedAt = Date.now();
    this.intermissionUntil = 0;
    this.frozenAt = 0;
    this.shards = [];
    this.powerups = [];
    this.nextPowerupAt = Date.now() + 4000;

    const shardCount = this.level.shardGoal + Math.floor(this.players.size / 3);

    for (let i = 0; i < shardCount; i += 1) {
      this.shards.push(this.makeShard(`shard_${levelIndex}_${i}`));
    }

    this.levelGoal = shardCount;

    let index = 0;

    for (const player of this.players.values()) {
      const spawn = spawnPoint(index);

      player.x = spawn.x;
      player.y = spawn.y;
      player.spawnX = spawn.x;
      player.spawnY = spawn.y;
      player.vx = 0;
      player.vy = 0;
      player.queuedActions = [];
      player.lastActions = [];
      player.lastInputAt = 0;
      index += 1;
    }

    console.log(
      `[match] level ${levelIndex + 1}: ${this.level.name}` +
        ` (${this.players.size} players, goal ${this.levelGoal})`
    );
  }

  makeShard(id) {
    let x = 0;
    let y = 0;

    for (let attempt = 0; attempt < 60; attempt += 1) {
      x = 100 + Math.random() * 1040;
      y = 100 + Math.random() * 480;

      const blocked = this.level.walls.some((wall) =>
        overlaps(x - 20, y - 20, {
          x: wall.x - 20,
          y: wall.y - 20,
          w: wall.w + 40,
          h: wall.h + 40
        })
      );

      if (!blocked) break;
    }

    return { id, x, y, collected: false };
  }

  pickColor() {
    const used = new Set(
      [...this.players.values()].map((player) => player.color)
    );

    return (
      COLORS.find((color) => !used.has(color)) ||
      COLORS[this.playerCounter % COLORS.length]
    );
  }

  addPlayer(socket, name) {
    this.playerCounter += 1;
    const playerId = `player_${this.playerCounter}`;
    const spawn = spawnPoint(this.players.size);

    this.players.set(socket, {
      id: playerId,
      name: cleanPlayerName(name) || playerId,
      color: this.pickColor(),
      x: spawn.x,
      y: spawn.y,
      spawnX: spawn.x,
      spawnY: spawn.y,
      vx: 0,
      vy: 0,
      score: 0,
      speedMultiplier: 1,
      controlsReversed: false,
      shielded: false,
      hitUntil: 0,
      queuedActions: [],
      lastActions: [],
      lastInputAt: 0
    });

    return playerId;
  }

  removePlayer(socket) {
    this.players.delete(socket);
  }

  queueInput(socket, actions) {
    const player = this.players.get(socket);

    if (!player || this.phase !== "playing") return;
    if (this.intermissionUntil) return;
    if (!Array.isArray(actions)) return;

    player.queuedActions = actions.slice(0, 8);
    player.lastActions = player.queuedActions;
    player.lastInputAt = Date.now();
  }

  endMatch() {
    if (this.phase === "ended") return;

    this.phase = "ended";
    this.intermissionUntil = 0;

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

    const now = Date.now();

    this.tick += 1;

    if (this.intermissionUntil) {
      this.updateVote();

      if (now >= this.intermissionUntil) {
        this.startLevel(this.levelIndex + 1);
      }

      return;
    }

    for (const player of this.players.values()) {
      this.applyInput(player, now);
      this.applyPhysics(player);
      this.applyEvents(player);
    }

    this.updateVote();
    this.checkWallCollisions();
    this.updatePowerups();
    this.checkShardCollisions();

    if (this.phase !== "playing" || this.intermissionUntil) return;

    if (now - this.startedAt >= this.level.timeMs) {
      this.endMatch();
    }
  }

  applyInput(player, now) {
    const fresh = now - player.lastInputAt <= INPUT_HOLD_MS;
    const actions = fresh ? player.lastActions : [];

    player.queuedActions = [];

    let directionX = 0;
    let directionY = 0;

    for (const action of actions) {
      if (action === "move_left") directionX -= 1;
      if (action === "move_right") directionX += 1;
      if (action === "move_up") directionY -= 1;
      if (action === "move_down") directionY += 1;
    }

    directionX = Math.max(-1, Math.min(1, directionX));
    directionY = Math.max(-1, Math.min(1, directionY));

    if (player.controlsReversed) {
      directionX *= -1;
      directionY *= -1;
    }

    if (directionX !== 0 && directionY !== 0) {
      directionX *= 0.7071;
      directionY *= 0.7071;
    }

    const speed = BASE_SPEED * this.level.speed * player.speedMultiplier;

    player.vx = directionX * speed;
    player.vy = directionY * speed;
  }

  applyPhysics(player) {
    const deltaTime = 1 / TICK_RATE;
    const walls = this.level.walls;

    let nextX = player.x + player.vx * deltaTime;
    nextX = Math.max(20, Math.min(1240, nextX));

    if (!walls.some((wall) => overlaps(nextX, player.y, wall))) {
      player.x = nextX;
    }

    let nextY = player.y + player.vy * deltaTime;
    nextY = Math.max(20, Math.min(680, nextY));

    if (!walls.some((wall) => overlaps(player.x, nextY, wall))) {
      player.y = nextY;
    }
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

      if (event.id === "molasses") {
        player.speedMultiplier = 0.55;
      }
    }

    if ((player.fx?.shield || 0) > Date.now()) {
      player.shielded = true;
    }

    if ((player.fx?.speed || 0) > Date.now()) {
      player.speedMultiplier = Math.max(player.speedMultiplier, 1.6);
    }

    if ((player.fx?.freeze || 0) > Date.now()) {
      player.speedMultiplier = 0;
    }
  }

  getHazardWalls() {
    const event = this.activeEvents.find(
      (item) => item.id === "moving_walls"
    );

    if (!event && !this.level.hazards) return [];

    const startedAt = event ? event.started_at : this.levelStartedAt;
    const elapsed = (Date.now() - startedAt) / 1000;
    const rows = [100, 290, 480];

    return rows.map((y, index) => ({
      id: `wall_${index}`,
      kind: "hazard",
      x: 620 + Math.sin(elapsed * 1.5 + index * 2) * 450,
      y,
      w: WALL_WIDTH,
      h: WALL_HEIGHT
    }));
  }

  getSolidWalls() {
    return this.level.walls.map((wall, index) => ({
      id: `solid_${this.levelIndex}_${index}`,
      kind: "solid",
      x: wall.x,
      y: wall.y,
      w: wall.w,
      h: wall.h
    }));
  }

  getWalls() {
    return [...this.getSolidWalls(), ...this.getHazardWalls()];
  }

  checkWallCollisions() {
    const walls = this.getHazardWalls();

    if (walls.length === 0) return;

    const now = Date.now();

    for (const player of this.players.values()) {
      if (player.shielded) continue;
      if (now < player.hitUntil) continue;

      for (const wall of walls) {
        if (overlaps(player.x, player.y, wall)) {
          player.x = player.spawnX;
          player.y = player.spawnY;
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

    if (now >= this.currentVote.ends_at) {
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

    const durations = {
      speed_boost: 10000,
      reverse_controls: 8000,
      moving_walls: 12000,
      extra_shards: 0,
      shield: 10000,
      double_points: 10000,
      magnet: 10000,
      molasses: 10000
    };

    const now = Date.now();

    this.activeEvents.push({
      id: eventId,
      started_at: now,
      ends_at: now + (durations[eventId] ?? 10000)
    });

    if (eventId === "extra_shards") {
      this.spawnExtraShards();
    }
  }

  spawnExtraShards() {
    for (let i = 0; i < 3; i += 1) {
      this.shards.push(this.makeShard(`shard_${Date.now()}_${i}`));
    }
  }

  updatePowerups() {
    if ((this.levelIndex ?? 0) < 4) return;
    const now = Date.now();
    this.powerups = (this.powerups || []).filter(
      (p) => !p.collected && p.expires > now
    );
    if (this.intermissionUntil) return;
    if (!this.nextPowerupAt) this.nextPowerupAt = now + 4000;

    if (now >= this.nextPowerupAt && this.powerups.length < 2) {
      const kinds = ["speed", "double", "magnet", "shield"];
      const p = this.makeShard(`pu_${now}`);
      p.kind = kinds[Math.floor(Math.random() * kinds.length)];
      p.expires = now + 15000;
      this.powerups.push(p);
      this.nextPowerupAt = now + 6000 + Math.random() * 3000;
    }

    for (const player of this.players.values()) {
      for (const p of this.powerups) {
        if (p.collected) continue;
        if (Math.abs(player.x - p.x) < 30 && Math.abs(player.y - p.y) < 30) {
          p.collected = true;
          player.fx = player.fx || {};
          player.fx[p.kind] = now + 8000;
        }
      }
    }
  }

  applyChatPower(command, targetName) {
    if (this.phase !== "playing" || this.intermissionUntil) return false;
    const want = String(targetName).toLowerCase();
    const kind = { boost: "speed", shield: "shield", freeze: "freeze" }[command];
    if (!kind) return false;
    const ms = command === "freeze" ? 3000 : 8000;
    for (const player of this.players.values()) {
      if (String(player.name).toLowerCase() === want) {
        player.fx = player.fx || {};
        player.fx[kind] = Date.now() + ms;
        return true;
      }
    }
    return false;
  }

  getFxList() {
    const now = Date.now();
    const out = [];
    for (const player of this.players.values()) {
      for (const [kind, until] of Object.entries(player.fx || {})) {
        if (until > now) out.push({ name: player.name, kind, left: until - now });
      }
    }
    return out;
  }

  checkShardCollisions() {
    const has = (id) => this.activeEvents.some((event) => event.id === id);
    const reach = has("magnet") ? 70 : 24;
    const points = has("double_points") ? 2 : 1;

    for (const player of this.players.values()) {
      const fx = player.fx || {};
      const t = Date.now();
      const reach = has("magnet") || fx.magnet > t ? 70 : 24;
      const points = has("double_points") || fx.double > t ? 2 : 1;
      for (const shard of this.shards) {
        if (shard.collected) continue;

        const distanceX = Math.abs(player.x - shard.x);
        const distanceY = Math.abs(player.y - shard.y);

        if (distanceX < reach && distanceY < reach) {
          shard.collected = true;
          player.score += points;
          this.levelCollected += 1;
          player.levelShards = (player.levelShards || 0) + 1;
        }
      }
    }

    if (this.levelCollected >= this.levelGoal) {
      this.finishLevel();
    }
  }

  finishLevel() {
    if (this.intermissionUntil || this.phase !== "playing") return;

    this.frozenAt = Date.now();
    const ranked = [...this.players.values()]
      .filter((p) => (p.levelShards || 0) > 0)
      .sort((a, b) => b.levelShards - a.levelShards);
    const bonuses = [3, 1];
    this.levelResults = ranked.slice(0, 3).map((p, i) => {
      const bonus = bonuses[i] || 0;
      p.score += bonus;
      return { name: p.name, shards: p.levelShards, bonus };
    });
    this.intermissionUntil = Date.now() + INTERMISSION_MS;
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
      color: player.color,
      x: player.x,
      y: player.y,
      score: player.score,
      shielded: player.shielded
    }));
  }

  getState() {
    const winnerPlayer =
      this.phase === "ended" ? this.getWinnerPlayer() : null;

    const clock = this.frozenAt || Date.now();

    return {
      type: "state_snapshot",
      tick: this.tick,
      phase: this.phase,
      level: this.levelIndex + 1,
      level_count: 0,
      level_name: this.level.name,
      level_goal: this.levelGoal,
      level_collected: Math.min(this.levelCollected, this.levelGoal),
      level_complete: Boolean(this.intermissionUntil),
      level_results: this.intermissionUntil ? this.levelResults || [] : [],
      max_players: MAX_PLAYERS,
      time_left_ms: Math.max(
        0,
        this.level.timeMs - (clock - this.startedAt)
      ),
      players: this.getPlayerSummaries(),
      active_events: this.activeEvents,
      current_vote: this.currentVote,
      shards: this.shards,
      powerups: this.powerups || [],
      fx_list: this.getFxList(),
      walls: this.getWalls(),
      leaderboard: this.getLeaderboard(),
      winner: winnerPlayer ? winnerPlayer.name : null
    };
  }
}
