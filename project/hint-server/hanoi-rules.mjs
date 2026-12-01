// Tower of Hanoi rules for the hint server: the JavaScript twin of Rules/Rules.cs.
// Pure functions: no DOM, clock, randomness or I/O, and inputs are never mutated.
// Both implementations must agree on every fixture in ../fixtures (see hanoi-rules.test.mjs).

/** Candidate moves in the fixed fallback order: A-B, A-C, B-A, B-C, C-A, C-B. */
export function allMoves(board) {
  const moves = [];
  for (const from of board.pegs) {
    for (const to of board.pegs) {
      if (from !== to) moves.push({ type: 'move', from, to });
    }
  }
  return moves;
}

export function initialState(board) {
  const pegs = {};
  for (const peg of board.pegs) {
    pegs[peg] = peg === board.startPeg ? Array.from({ length: board.discs }, (_, i) => board.discs - i) : [];
  }
  return { pegs, movesRemaining: board.initialMoves, score: 0, status: 'playing' };
}

function copy(state) {
  const pegs = {};
  for (const [peg, discs] of Object.entries(state.pegs)) pegs[peg] = [...discs];
  return { pegs, movesRemaining: state.movesRemaining, score: state.score, status: state.status };
}

function reject(state, reason) {
  return { accepted: false, reason, state: copy(state) };
}

export function evaluate(board, state, action) {
  if (state.status !== 'playing') return reject(state, 'GAME_COMPLETE');
  if (!action || action.type !== 'move'
      || !board.pegs.includes(action.from ?? '') || !board.pegs.includes(action.to ?? '')) {
    return reject(state, 'INVALID_ACTION');
  }
  if (action.from === action.to) return reject(state, 'SAME_PEG');
  const from = state.pegs[action.from];
  if (from.length === 0) return reject(state, 'EMPTY_PEG');
  const disc = from[from.length - 1];
  const to = state.pegs[action.to];
  if (to.length > 0 && to[to.length - 1] < disc) return reject(state, 'LARGER_ON_SMALLER');

  const next = copy(state);
  next.pegs[action.from] = from.slice(0, -1);
  next.pegs[action.to] = [...to, disc];
  next.movesRemaining -= 1;
  // Winning is checked before the zero-budget loss, so a final-move win counts.
  const solved = next.pegs[board.goalPeg].length === board.discs;
  const used = board.initialMoves - next.movesRemaining;
  if (solved) {
    next.score += board.solveScore + (used === board.optimalMoves ? board.optimalBonus : 0);
    next.status = 'won';
  } else if (next.movesRemaining === 0) {
    next.status = 'lost';
  }
  return { accepted: true, reason: null, state: next };
}

/**
 * Shortest sequence of moves from `state` to the goal, ignoring the move budget (breadth-first
 * search over peg layouts; 27 layouts for three discs). Returns [] when already solved.
 */
export function shortestSolution(board, state) {
  const key = (pegs) => board.pegs.map((p) => pegs[p].join(',')).join('|');
  const solved = (pegs) => pegs[board.goalPeg].length === board.discs;
  const start = { pegs: copy(state).pegs, path: [] };
  if (solved(start.pegs)) return [];
  const seen = new Set([key(start.pegs)]);
  const queue = [start];
  while (queue.length > 0) {
    const { pegs, path } = queue.shift();
    for (const move of allMoves(board)) {
      const result = evaluate(board, { pegs, movesRemaining: Infinity, score: 0, status: 'playing' }, move);
      if (!result.accepted) continue;
      const k = key(result.state.pegs);
      if (seen.has(k)) continue;
      const next = { pegs: result.state.pegs, path: [...path, move] };
      if (solved(next.pegs)) return next.path;
      seen.add(k);
      queue.push(next);
    }
  }
  return null;
}
