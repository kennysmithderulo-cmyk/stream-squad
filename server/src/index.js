import 'dotenv/config';
import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { createRoom } from "./room.js";
import { createVote, addVote } from "./votes.js";
const chatCooldowns = new Map();

const PORT = process.env.PORT || 8080;
const FIRST_VOTE_DELAY_MS = 10000;
const VOTE_COOLDOWN_MS = 20000;

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(currentDir, "../../web");

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".json": "application/json"
};

const httpServer = http.createServer((req, res) => {
  let urlPath;

  try {
    urlPath = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    res.end("Bad request");
    return;
  }

  if (urlPath === "/") urlPath = "/index.html";

  const filePath = path.normalize(path.join(webDir, urlPath));

  if (!filePath.startsWith(webDir + path.sep)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const type =
      CONTENT_TYPES[path.extname(filePath).toLowerCase()] ||
      "application/octet-stream";

    res.writeHead(200, { "Content-Type": type });
    res.end(content);
  });
});

const wss = new WebSocketServer({ server: httpServer });
const rooms = new Map();

wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (!message || typeof message.room_id !== "string") return;

    const room = rooms.get(message.room_id);
    if (!room) {
      rooms.set(message.room_id, createRoom(message.room_id));
    }

    rooms.get(message.room_id).handleMessage(socket, message);
  });

  socket.on("close", () => {
    for (const room of rooms.values()) {
      room.removeClient(socket);
    }
  });
});

setInterval(() => {
  for (const room of rooms.values()) {
    room.match.update();
    room.broadcast(room.match.getState());
  }
}, 50);

setInterval(() => {
  const now = Date.now();

  for (const room of rooms.values()) {
    const match = room.match;

    if (match.phase !== "playing") {
      room.nextVoteAt = now + FIRST_VOTE_DELAY_MS;
      room.sawVote = false;
      continue;
    }

    if (match.currentVote) {
      room.sawVote = true;
      continue;
    }

    if (room.sawVote) {
      room.sawVote = false;
      room.nextVoteAt = now + VOTE_COOLDOWN_MS;
    }

    if (room.nextVoteAt === undefined) {
      room.nextVoteAt = now + FIRST_VOTE_DELAY_MS;
    }

    if (now >= room.nextVoteAt) {
      match.currentVote = createVote();
      room.broadcast(match.getState());
    }
  }
}, 1000);

httpServer.listen(PORT, () => {
  console.log(`Stream Squad running at http://localhost:${PORT}`);
});

// Twitch chat connection
const twitchToken = process.env.TWITCH_OAUTH_TOKEN;
const twitchChannel = (process.env.TWITCH_CHANNEL || '').toLowerCase();
const twitchNick = twitchChannel;

let tws = null;

function twitchSay(text) {
  if (tws && tws.readyState === WebSocket.OPEN) {
    tws.send(`PRIVMSG #${twitchChannel} :${text}\r\n`);
  }
}

function connectTwitch() {
  if (!twitchToken || !twitchChannel) {
    console.log('[twitch] missing TWITCH_OAUTH_TOKEN or TWITCH_CHANNEL in .env');
    return;
  }

  tws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');

  tws.on('open', () => {
    const token = twitchToken.startsWith('oauth:')
      ? twitchToken
      : `oauth:${twitchToken}`;

    tws.send('CAP REQ :twitch.tv/tags twitch.tv/commands\r\n');
    tws.send(`PASS ${token}\r\n`);
    tws.send(`NICK ${twitchNick}\r\n`);
    tws.send(`JOIN #${twitchChannel}\r\n`);
    console.log(`[twitch] joined #${twitchChannel}`);
    twitchSay('Stream Squad vote bot is live! Type !vote 1, !vote 2 or !vote 3');
  });

  tws.on('message', (data) => {
    const lines = data.toString().split('\r\n').filter(Boolean);
    for (const line of lines) {

      if (line.startsWith('PING')) {
        tws.send('PONG :tmi.twitch.tv\r\n');
        continue;
      }

      const match = line.match(/PRIVMSG #\w+ :(.+)/);
      if (match) {
        const msg = match[1].trim();
        const voteMatch = msg.match(/^!vote\s+([1-3])$/i);
        const voteNum = voteMatch ? Number(voteMatch[1]) : null;

        const powerCmd = msg.match(/^!(boost|shield|freeze)\s+@?(\S+)$/i);
        if (powerCmd) {
          const uid = line.match(/user-id=(\d+)/)?.[1];
          const nowMs = Date.now();
          if (uid && nowMs - (chatCooldowns.get(uid) || 0) >= 30000) {
            for (const room of rooms.values()) {
              if (room.match.applyChatPower(powerCmd[1].toLowerCase(), powerCmd[2])) {
                chatCooldowns.set(uid, nowMs);
                break;
              }
            }
          }
        }

        if (voteNum) {
          for (const room of rooms.values()) {
            const vote = room.match.currentVote;
            if (vote && !vote.resolved) {
              const optionIds = Object.keys(vote.tally);
              const optionId = optionIds[voteNum - 1];
              const userId = line.match(/user-id=(\d+)/)?.[1];

              if (optionId && userId && !vote.voters.has(userId)) {
                vote.voters.add(userId);
                addVote(vote, optionId);
              }
            }
          }
        }
      }
    }
  });

  tws.on('error', (err) => {
    console.error('[twitch] error:', err.message);
  });

  tws.on('close', () => {
    console.log('[twitch] disconnected — reconnecting in 5 seconds...');
    setTimeout(() => {
      console.log('[twitch] reconnecting...');
      connectTwitch();
    }, 5000);
  });
}

connectTwitch();
