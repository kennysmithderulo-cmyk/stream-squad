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
  },
  {
    id: "double_points",
    label: "Double Points",
    duration_ms: 10000
  },
  {
    id: "magnet",
    label: "Magnet",
    duration_ms: 10000
  },
  {
    id: "molasses",
    label: "Molasses",
    duration_ms: 10000
  }
];

const OPTION_COUNT = 3;

export function createVote() {
  const shuffled = [...VOTE_EVENTS].sort(() => Math.random() - 0.5);
  const options = shuffled.slice(0, OPTION_COUNT);

  const tally = {};

  for (const option of options) {
    tally[option.id] = 0;
  }

  const vote = {
    vote_id: `vote_${Date.now()}`,
    options,
    tally,
    ends_at: Date.now() + 15000,
    resolved: false
  };

  // Non-enumerable so it is not sent to clients in the JSON state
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
