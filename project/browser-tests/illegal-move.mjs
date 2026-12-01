// Gap 2 acceptance test (owned): a rejected move says, in plain words, why.
//   W5_BROWSER_DIR="$W5_PACKAGE/browser" node browser-tests/illegal-move.mjs http://127.0.0.1:5055
// Each rejection must keep the API code and request ID, explain the rule that was broken, and leave
// both the page and the stored state unchanged.
import { checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/illegal-move.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');

  await ui.click('#new-game');
  await ui.move('A', 'C');
  const confirmed = await ui.shown();
  check(confirmed.pegs === 'A[3,2] B[] C[1]', 'precondition: A->C gives A[3,2] B[] C[1]');

  // Larger on smaller: disc 2 from A onto disc 1 on C.
  await ui.move('A', 'C');
  let error = await ui.errorText();
  check(error.includes('ILLEGAL_ACTION') && error.includes('request req-'), `keeps the code and request ID ("${error}")`);
  check(error.includes("Disc 2 can't go on disc 1"), 'error explains which disc (larger on smaller)');
  check(same(await ui.shown(), confirmed), 'display unchanged after the larger-on-smaller move');
  let stored = await ui.stored();
  check(same(stored.pegs, { A: [3, 2], B: [], C: [1] }) && stored.movesRemaining === 9,
    'independent GET unchanged after the larger-on-smaller move');

  // Empty peg: nothing to move on B.
  await ui.move('B', 'A');
  error = await ui.errorText();
  check(error.includes('ILLEGAL_ACTION') && error.includes('request req-'), `keeps the code and request ID ("${error}")`);
  check(error.includes('Peg B is empty'), 'error explains the empty peg');
  check(same(await ui.shown(), confirmed), 'display unchanged after the empty-peg move');
  stored = await ui.stored();
  check(same(stored.pegs, { A: [3, 2], B: [], C: [1] }) && stored.movesRemaining === 9,
    'independent GET unchanged after the empty-peg move');

  // A legal move clears the explanation.
  await ui.move('A', 'B');
  check((await ui.errorText()) === '', 'a legal move clears the error');
} finally {
  await browser.close();
}
process.exit(finish('illegal-move test'));
