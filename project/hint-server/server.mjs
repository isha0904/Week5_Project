// Local hint server (the Week 3 hint handler, packaged for Week 5 and adapted to Tower of Hanoi).
//
//   POST /api/hint  { board, state, stateVersion }
//     -> 200 { hint: { action: { type: "move", from, to }, explanation } | null, source, requestId }
//   (the Week 3 W3.07 envelope: a Hint is an action plus an explanation)
//   GET  /healthz   ->  200 Healthy
//
// The .NET API is the only caller: it sends the stored, authoritative board and state.
// The "model" is a deterministic simulation selected with HINT_MODE; no live provider or key is used:
//   success     the simulated model suggests the first move of the shortest solution (validated, source "model")
//   validation  the simulated model answers with an impossible move (fails validation -> fallback)
//   timeout     the simulated model answers after the deadline (-> fallback)
// Fallback: the first permitted move in A-B, A-C, B-A, B-C, C-A, C-B order, or null. Advice never changes state.
import http from 'node:http';
import { allMoves, evaluate, shortestSolution } from './hanoi-rules.mjs';

const PORT = Number(process.env.HINT_PORT ?? 5056);
const MODE = process.env.HINT_MODE ?? 'success';
const DEADLINE_MS = Number(process.env.HINT_DEADLINE_MS ?? 400);
const MAX_EXPLANATION = 160; // JavaScript string units, as in W3.07
const move = (from, to) => ({ type: 'move', from, to });
const label = (m) => `${m.from}->${m.to}`;

if (!['success', 'validation', 'timeout'].includes(MODE)) {
  console.error(`Unknown HINT_MODE '${MODE}'. Use success, validation or timeout.`);
  process.exit(2);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Moves the rules accept from this state, in the fixed fallback order. */
export function permittedMoves(board, state) {
  if (state.status !== 'playing') return [];
  return allMoves(board).filter((m) => evaluate(board, state, m).accepted);
}

/** Simulated model. Deterministic per mode so classroom evidence is repeatable. */
async function simulatedModel(board, state, permitted) {
  if (MODE === 'timeout') {
    await sleep(DEADLINE_MS * 4);
    const late = permitted[0];
    return { from: late?.from ?? null, to: late?.to ?? null, explanation: 'Late answer.' };
  }
  if (MODE === 'validation') {
    return { from: 'A', to: 'D', explanation: 'Simulated invalid answer.' };
  }
  // success: the first move of the shortest solution from the stored layout.
  const path = shortestSolution(board, state) ?? [];
  const next = path[0] ?? permitted[0];
  if (!next) return { from: null, to: null, explanation: 'No move to suggest.' };
  const pegs = state.pegs[next.from];
  const disc = pegs[pegs.length - 1];
  const left = path.length > 0 ? `${path.length} move${path.length === 1 ? '' : 's'} to solve` : 'keeps you moving';
  return { from: next.from, to: next.to,
    explanation: `Simulated model: move disc ${disc} from ${next.from} to ${next.to}; shortest route, ${left}.` };
}

/** Runtime gate (W3.07): shape and legality only; explanation non-empty, at most 160 string units.
 * Usefulness is a separate human judgement. */
function validate(answer, permitted) {
  return answer !== null && typeof answer === 'object'
    && typeof answer.from === 'string' && typeof answer.to === 'string'
    && permitted.some((m) => m.from === answer.from && m.to === answer.to)
    && typeof answer.explanation === 'string' && answer.explanation.length > 0 && answer.explanation.length <= MAX_EXPLANATION;
}

async function advise(board, state) {
  const permitted = permittedMoves(board, state);
  const answer = await Promise.race([simulatedModel(board, state, permitted), sleep(DEADLINE_MS).then(() => 'TIMEOUT')]);
  if (answer !== 'TIMEOUT' && validate(answer, permitted)) {
    return { hint: { action: move(answer.from, answer.to), explanation: answer.explanation }, source: 'model' };
  }
  const why = answer === 'TIMEOUT' ? 'simulated model timed out' : 'simulated model answer failed validation';
  const first = permitted[0] ?? null;
  // No permitted move: hint is null (nothing to advise).
  return {
    hint: first
      ? { action: move(first.from, first.to), explanation: `Fallback (${why}): ${label(first)} is the first permitted move in A-B, A-C, B-A, B-C, C-A, C-B order.` }
      : null,
    source: 'fallback',
  };
}

function send(res, status, body, requestId) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'X-Request-Id': requestId });
  res.end(JSON.stringify({ ...body, requestId }));
}

const server = http.createServer(async (req, res) => {
  const requestId = String(req.headers['x-request-id'] ?? `hint-${Date.now()}`);
  if (req.method === 'GET' && req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Healthy');
    return;
  }
  if (req.method !== 'POST' || req.url !== '/api/hint') {
    send(res, 404, { code: 'NOT_FOUND', message: 'Unknown route' }, requestId);
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    send(res, 400, { code: 'INVALID_REQUEST', message: 'Body must be JSON.' }, requestId);
    return;
  }
  if (!Array.isArray(body?.board?.pegs) || typeof body?.state?.pegs !== 'object' || body.state.pegs === null) {
    send(res, 400, { code: 'INVALID_REQUEST', message: 'Expected { board, state, stateVersion }.' }, requestId);
    return;
  }
  const result = await advise(body.board, body.state);
  // Bounded metadata only: no board or state contents in the log.
  console.log(JSON.stringify({ ts: new Date().toISOString(), requestId, mode: MODE, source: result.source,
    move: result.hint ? label(result.hint.action) : null, stateVersion: body.stateVersion ?? null }));
  send(res, 200, result, requestId);
});

server.listen(PORT, '127.0.0.1', () => console.log(`Hint server (simulated model mode: ${MODE}) on http://127.0.0.1:${PORT}`));
