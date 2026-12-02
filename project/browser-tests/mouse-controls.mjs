// Mouse controls: drag and drop, click peg -> peg, and an illegal drop that slides back.
//   node browser-tests/mouse-controls.mjs http://127.0.0.1:5055
// Every move is still decided by the server: each check compares the page with an independent GET.
import { checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/mouse-controls.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');
  await ui.click('#new-game');
  const discsOn = (peg) => page.locator(`.peg[data-peg="${peg}"] .disc`).evaluateAll((els) => els.map((e) => Number(e.dataset.disc)));

  // Drag disc 1 from A to C.
  await ui.dragDisc('A', 'C');
  let stored = await ui.stored();
  check(same(stored.pegs, { A: [3, 2], B: [], C: [1] }) && stored.movesRemaining === 9, 'drag A->C: server stored A[3,2] C[1], nine moves');
  check(same(await discsOn('C'), [1]) && same(await discsOn('A'), [3, 2]), 'drag A->C: disc 1 is drawn on peg C');

  // Illegal drop: disc 2 onto disc 1. Rejected, explained, and the disc returns to A.
  await ui.dragDisc('A', 'C');
  const error = await ui.errorText();
  check(error.includes('ILLEGAL_ACTION') && error.includes("Disc 2 can't go on disc 1"), `illegal drop is explained ("${error}")`);
  stored = await ui.stored();
  check(same(stored.pegs, { A: [3, 2], B: [], C: [1] }) && stored.movesRemaining === 9, 'illegal drop: stored state unchanged');
  check(same(await discsOn('A'), [3, 2]) && same(await discsOn('C'), [1]), 'illegal drop: disc 2 is drawn back on peg A');

  // Click peg A, then peg B: moves disc 2 to B.
  await page.click('.peg[data-peg="A"] .stack');
  check(await page.locator('.peg[data-peg="A"]').evaluate((el) => el.classList.contains('selected')), 'click on A selects it');
  await page.click('.peg[data-peg="B"] .stack');
  await ui.idle();
  await ui.settled();
  stored = await ui.stored();
  check(same(stored.pegs, { A: [3], B: [2], C: [1] }) && stored.movesRemaining === 8, 'click A then B: server stored A[3] B[2] C[1]');
  check(same(await discsOn('B'), [2]), 'click A then B: disc 2 is drawn on peg B');

  // Clicking the same peg twice cancels the selection without a request.
  await page.click('.peg[data-peg="C"] .stack');
  await page.click('.peg[data-peg="C"] .stack');
  check(await page.locator('.peg.selected').count() === 0, 'clicking the selected peg again cancels the selection');
  check((await ui.stored()).movesRemaining === 8, 'cancelled selection sent no move');

  // Only the top disc can be dragged.
  check(await page.locator('.peg[data-peg="A"] .disc.top').count() === 1
    && await page.locator('.disc.top').count() === 3, 'exactly one draggable (top) disc per non-empty peg');
} finally {
  await browser.close();
}
process.exit(finish('mouse-controls test'));
