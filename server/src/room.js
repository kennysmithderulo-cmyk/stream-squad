import { Match } from "./match.js";
import { addVote } from "./votes.js";

export function createRoom(roomId) {
  const clients = new Set();
  const match = new Match();

  const room = {
    id: roomId,
    clients,
    match,

    broadcast(message) {
      const payload = JSON.stringify(message);

      for (const client of clients) {
        if (client.readyState === 1) {
          client.send(payload);
        }
      }
    },

    handleMessage(socket, message) {
      if (message.type === "join") {
        clients.add(socket);
        match.addPlayer(socket, message.name);

        this.broadcast({
          type: "room_state",
          room_id: this.id,
          players: match.getPlayerSummaries()
        });
      }

      if (message.type === "spectate") {
        clients.add(socket);
        socket.send(JSON.stringify(match.getState()));
      }

      if (message.type === "input") {
        match.queueInput(socket, message.actions);
      }

      if (message.type === "cast_vote") {
        const vote = match.currentVote;

        if (
          vote &&
          !vote.resolved &&
          Object.hasOwn(vote.tally, message.option_id) &&
          !vote.voters.has(socket)
        ) {
          vote.voters.add(socket);
          addVote(vote, message.option_id);
          this.broadcast(match.getState());
        }
      }
    },

    removeClient(socket) {
      clients.delete(socket);
      match.removePlayer(socket);
    }
  };

  room.match.onVoteResult = (winnerId) => {
    room.broadcast({
      type: "vote_result",
      winner: winnerId
    });
  };

  return room;
}
