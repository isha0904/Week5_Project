// Gap 1 acceptance test (owned): a finished game is clearly finished.
//   W5_BROWSER_DIR="$W5_PACKAGE/browser" node browser-tests/completed-game.mjs http://127.0.0.1:5055
// Plays the 7-move line to win, then proves: a completion message, disabled move buttons, a move sent
// straight to the API is 409 GAME_COMPLETE and stored state does not change; the same after Load
// session; the lost case says so too; New game makes the buttons usable again.
import { OPTIMAL_LINE, checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/completed-game.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');
  const moveButtons = page.locator('[data-move]');
  const allDisabled = async () => {
    const states = await moveButtons.evaluateAll((buttons) => buttons.map((b) => b.disabled));
    return states.length === 6 && states.every(Boolean);
  };
  const allEnabled = async () => (await moveButtons.evaluateAll((buttons) => buttons.map((b) => b.disabled))).every((d) => !d);
  const result = page.locator('#result');
  const resultText = async () => ((await result.count()) && (await result.isVisible()) ? result.innerText() : '');

  // --- Won -------------------------------------------------------------------------------------
  await ui.click('#new-game');
  check(await allEnabled(), 'move buttons enabled while playing');
  check((await resultText()) === '', 'no completion message while playing');
  for (const [from, to] of OPTIMAL_LINE) await ui.move(from, to);
  const won = await ui.shown();
  check(won.status === 'won' && won.score === '15', 'precondition: the 7-move line wins with score 15');

  const message = await resultText();
  check(message.includes('Solved in 7 moves') && message.includes('score 15'),
    `completion banner visible ("${message}")`);
  check(await allDisabled(), 'move buttons disabled after win');

  const direct = await ui.directMove('C', 'A');
  check(direct.status === 409 && direct.body.code === 'GAME_COMPLETE' && Boolean(direct.body.requestId),
    `move sent to the API after the win is 409 GAME_COMPLETE (${direct.status} ${direct.body.code} ${direct.body.requestId})`);
  const stored = await ui.stored();
  check(stored.status === 'won' && same(stored.pegs, { A: [], B: [], C: [3, 2, 1] }) && stored.movesRemaining === 3,
    'independent GET unchanged after the completed-game move');

  await ui.click('#load-session');
  check((await resultText()).includes('Solved in 7 moves'), 'completion banner still shown after Load session');
  check(await allDisabled(), 'move buttons still disabled after Load session');

  // --- Lost ------------------------------------------------------------------------------------
  await ui.click('#new-game');
  check(await allEnabled(), 'New game enables the move buttons again');
  check((await resultText()) === '', 'New game clears the completion message');
  for (let i = 0; i < 5; i += 1) { await ui.move('A', 'B'); await ui.move('B', 'A'); }
  const lost = await ui.shown();
  check(lost.status === 'lost' && lost.moves === '0', 'precondition: ten moves without solving lose');
  const lostMessage = await resultText();
  check(lostMessage.includes('Out of moves'), `lost banner visible ("${lostMessage}")`);
  check(await allDisabled(), 'move buttons disabled after a loss');
} finally {
  await browser.close();
}
process.exit(finish('completed-game test'));
