import { WebSocketServer } from "ws";
import { createRoom } from "./room.js";
import { createVote } from "./votes.js";

const PORT = process.env.PORT || 8080;
const wss = new WebSocketServer({ port: PORT });
const rooms = new Map();

wss.on("connection", (socket) => {
  socket.on("message", (raw) => {
    let message;

    try {
      message = JSON.parse(raw.toString());
    } catch {
      return;
    }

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
  for (const room of rooms.values()) {
    if (!room.match.currentVote && room.match.phase === "playing") {
      room.match.currentVote = createVote();
      room.broadcast(room.match.getState());
    }
  }
}, 30000);

console.log(`Stream Squad server listening on ws://localhost:${PORT}`);
