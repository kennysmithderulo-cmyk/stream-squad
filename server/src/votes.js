export const VOTE_EVENTS = [
  {
    id: "speed_boost",
    label: "Speed Boost",
    duration_ms: 10000
  },
  {
    id: "reverse_controls",
    label: "Reverse Controls",
    duration_ms: 8000
  },
  {
    id: "moving_walls",
    label: "Moving Walls",
    duration_ms: 12000
  },
  {
    id: "extra_shards",
    label: "Extra Shards",
    duration_ms: 0
  },
  {
    id: "shield",
    label: "Shield",
    duration_ms: 10000
  }
];

const FORCE_TEST = false;

export function createVote() {
  let options;

  if (FORCE_TEST) {
    options = [
      VOTE_EVENTS.find((event) => event.id === "moving_walls"),
      VOTE_EVENTS.find((event) => event.id === "shield")
    ];
  } else {
    const shuffled = [...VOTE_EVENTS].sort(() => Math.random() - 0.5);
    options = shuffled.slice(0, 2);
  }

  const vote = {
    vote_id: `vote_${Date.now()}`,
    options,
    tally: {
      [options[0].id]: 0,
      [options[1].id]: 0
    },
    ends_at: Date.now() + 15000,
    resolved: false
  };

  Object.defineProperty(vote, "voters", {
    value: new Set(),
    enumerable: false
  });

  return vote;
}

export function addVote(vote, optionId) {
  if (!vote || vote.resolved) return;

  if (!(optionId in vote.tally)) return;

  vote.tally[optionId] += 1;
}

export function resolveVote(vote) {
  if (!vote || vote.resolved) return null;

  const entries = Object.entries(vote.tally);

  entries.sort((a, b) => b[1] - a[1]);

  vote.resolved = true;

  return entries[0][0];
}
