// SELF-AUTHORED Hanoi replacement for the supplied browser/rehearse.mjs (which plays the treasure hunt).
//   node browser-tests/hanoi-rehearse.mjs <baseUrl> <hintMode>
// Plays through the real page: start, A->C, rejected A->C (display and GET unchanged), hint (no
// movement), then the rest of the 7-move line to win with score 15; Load session agrees.
import { OPTIMAL_LINE, checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base, mode = 'success'] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/hanoi-rehearse.mjs <baseUrl> <hintMode>'); process.exit(2); }
const expectedSource = mode === 'success' ? 'model' : 'fallback';
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');

  await ui.click('#new-game');
  check((await ui.field('pegs')) === 'A[3,2,1] B[] C[]', 'New game shows A[3,2,1] B[] C[]');

  await ui.move('A', 'C');
  const afterFirst = await ui.shown();
  check(afterFirst.pegs === 'A[3,2] B[] C[1]' && afterFirst.moves === '9' && afterFirst.score === '0',
    'A->C renders A[3,2] B[] C[1], nine moves, score 0');

  await ui.move('A', 'C');
  const error = await ui.errorText();
  check(error.includes('ILLEGAL_ACTION') && error.includes('request '), `A->C again shows ILLEGAL_ACTION with a request ID (${error})`);
  check(same(await ui.shown(), afterFirst), 'display unchanged after the rejected A->C');
  const s = await ui.stored();
  check(same(s.pegs, { A: [3, 2], B: [], C: [1] }) && s.movesRemaining === 9, 'independent GET unchanged after the rejected A->C');

  await ui.click('#hint');
  const hint = await page.locator('#hint-result').innerText();
  check(hint.includes(`(${expectedSource})`), `hint source ${expectedSource} (${hint})`);
  check(hint.includes('A -> B'), 'hint suggests A -> B from the stored layout');
  check(same(await ui.shown(), afterFirst), 'hint did not move a disc');

  for (const [from, to] of OPTIMAL_LINE.slice(1)) await ui.move(from, to);
  const won = await ui.shown();
  check(won.status === 'won' && won.score === '15' && won.pegs === 'A[] B[] C[3,2,1]', '7-move line: won with score 15, all discs on C');
  const final = await ui.stored();
  check(final.status === 'won' && final.score === 15, 'subsequent GET agrees: won, score 15');

  await ui.click('#load-session');
  check(same(await ui.shown(), won), 'Load session shows the same confirmed state');
} finally {
  await browser.close();
}
process.exit(finish('browser checks (self-authored Hanoi rehearse)'));
