// Parity check: the JavaScript rules agree with every shared fixture, exactly as the C# rules do
// (Rules.Tests/FixtureParityTests.cs).   node --test hint-server/hanoi-rules.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, initialState, shortestSolution } from './hanoi-rules.mjs';

const dir = join(import.meta.dirname, '..', 'fixtures');
const board = JSON.parse(readFileSync(join(dir, 'board-reference.json'), 'utf8'));
const ids = readdirSync(dir).filter((f) => /^F.*\.json$/.test(f)).map((f) => f.slice(0, -5)).sort();

test('all 13 fixtures are present', () => assert.equal(ids.length, 13));

for (const id of ids) {
  test(`rules agree with ${id}`, () => {
    const fixture = JSON.parse(readFileSync(join(dir, `${id}.json`), 'utf8'));
    const input = fixture.state ?? initialState(board);
    const before = structuredClone(input);
    const actual = fixture.action === null
      ? { accepted: null, reason: null, state: input }
      : evaluate(board, input, fixture.action);
    assert.deepEqual(actual, fixture.expected);
    assert.deepEqual(input, before, `${id}: input state was mutated`);
  });
}

test('shortest solution from the start is the 7-move line', () => {
  const path = shortestSolution(board, initialState(board)).map((m) => `${m.from}${m.to}`);
  assert.deepEqual(path, ['AC', 'AB', 'CB', 'AC', 'BA', 'BC', 'AC']);
});

test('shortest solution after A-C starts with A-B', () => {
  const afterAC = { pegs: { A: [3, 2], B: [], C: [1] }, movesRemaining: 9, score: 0, status: 'playing' };
  const [first] = shortestSolution(board, afterAC);
  assert.deepEqual(first, { type: 'move', from: 'A', to: 'B' });
});

test('levels: the solver finds the 2^n - 1 shortest solution for 4 and 5 discs', () => {
  for (const discs of [4, 5]) {
    const level = { ...board, id: `tower-${discs}`, discs, initialMoves: discs * 10, optimalMoves: 2 ** discs - 1 };
    const path = shortestSolution(level, initialState(level));
    assert.equal(path.length, 2 ** discs - 1);
    let state = initialState(level);
    for (const move of path) state = evaluate(level, state, move).state;
    assert.equal(state.status, 'won');
  }
});
