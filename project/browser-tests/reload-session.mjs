// Gap 3 acceptance test (owned): a page reload recovers the current session from the server.
//   W5_BROWSER_DIR="$W5_PACKAGE/browser" node browser-tests/reload-session.mjs http://127.0.0.1:5055
// Only the session ID may be kept in the browser; the state shown after a reload must come from a GET.
import { checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/reload-session.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');

  await ui.click('#new-game');
  await ui.move('A', 'C');
  await ui.move('A', 'B');
  const before = await ui.shown();
  const id = await page.locator('#session-id').inputValue();
  check(before.pegs === 'A[3] B[2] C[1]' && before.moves === '8', 'precondition: A->C, A->B gives A[3] B[2] C[1], eight moves');

  await page.reload();
  await page.waitForSelector('.peg');
  await page.waitForFunction(() => document.querySelector('[data-field="pegs"]')?.textContent !== '-', null, { timeout: 5000 })
    .catch(() => {});
  await ui.idle();
  const after = await ui.shown();
  check(after.pegs === before.pegs, `after reload, pegs match stored state (${after.pegs})`);
  check(same(after, before), 'after reload, every shown field matches');
  check((await page.locator('#session-id').inputValue()) === id, 'after reload, the same session ID is shown');
  const stored = await ui.stored();
  check(stored !== null && same(stored.pegs, { A: [3], B: [2], C: [1] }) && stored.movesRemaining === 8,
    'independent GET of the shown session ID agrees with the reloaded page');

  const kept = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage)));
  check(Object.values(kept).length === 1 && Object.values(kept)[0] === id,
    `browser storage holds only the session ID, never the state (${JSON.stringify(kept)})`);

  // A saved ID the server no longer knows: a clear message, nothing invented.
  await page.evaluate(() => { const [key] = Object.keys(localStorage); localStorage.setItem(key ?? 'hanoi.sessionId', 'missing-session'); });
  await page.reload();
  await page.waitForSelector('.peg');
  await page.waitForSelector('#error:not([hidden])', { timeout: 5000 }).catch(() => {});
  const error = await ui.errorText();
  check(error.includes('NOT_FOUND') && error.includes('New game'), `unknown saved session explains what to do ("${error}")`);
  check((await ui.shown()).pegs === 'A[] B[] C[]' && (await ui.field('status')) === '-', 'unknown saved session shows no game state');
} finally {
  await browser.close();
}
process.exit(finish('reload-session test'));
