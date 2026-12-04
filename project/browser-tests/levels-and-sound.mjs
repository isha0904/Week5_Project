// Game design checks: difficulty levels and audio.
//   node browser-tests/levels-and-sound.mjs http://127.0.0.1:5055
// Levels: the picker lists three towers; Tricky (4 discs) is played to a shortest-solution win through the
// real page, and a resumed game shows its own level. Audio: every synthesised note is counted by wrapping
// AudioContext.createOscillator, so effects, the mute toggle and the music loop are checked, not assumed.
import { checker, hanoiPage, loadChromium } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/levels-and-sound.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const optimal = (n, from, to, via) => (n === 0 ? [] : [
  ...optimal(n - 1, from, via, to), [from, to], ...optimal(n - 1, via, to, from)]);

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__notes = 0;
    const original = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function count() { window.__notes += 1; return original.call(this); };
  });
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');
  const notes = () => page.evaluate(() => window.__notes);

  // --- Levels ----------------------------------------------------------------------------------
  const options = await page.locator('#level option').evaluateAll((os) => os.map((o) => `${o.value}=${o.textContent}`));
  check(options.join('|') === 'reference=Classic · 3 discs|tower-4=Tricky · 4 discs|tower-5=Expert · 5 discs',
    `level picker lists the three towers (${options.join(', ')})`);

  await page.selectOption('#level', 'tower-4');
  await ui.idle();
  let shown = await ui.shown();
  check(shown.pegs === 'A[4,3,2,1] B[] C[]' && shown.moves === '20', `choosing Tricky starts a 4-disc game (${shown.pegs}, ${shown.moves} moves)`);
  check((await ui.field('optimal')) === '15', 'Shortest shows 15 for 4 discs');
  const fourId = await page.locator('#session-id').inputValue();

  const before = await notes();
  await ui.move('A', 'B');
  await page.waitForTimeout(600);
  check((await notes()) > before, 'a confirmed move plays a sound');

  for (const [from, to] of optimal(4, 'A', 'C', 'B').slice(1)) await ui.move(from, to);
  // A->B was the first optimal move, so the rest of the line wins.
  shown = await ui.shown();
  const message = await page.locator('#result').innerText();
  check(shown.status === 'won' && shown.score === '30' && shown.pegs === 'A[] B[] C[4,3,2,1]',
    `Tricky: won with score 30 (${shown.status}, ${shown.score})`);
  check(message.includes('Solved in 15 moves (shortest!)'), `Tricky completion message ("${message}")`);
  const stored = await ui.stored();
  check(stored.status === 'won' && stored.score === 30, 'independent GET agrees: won, 30');

  // Resuming a 4-disc game from a Classic page shows its own level.
  await page.selectOption('#level', 'reference');
  await ui.idle();
  check((await ui.shown()).pegs === 'A[3,2,1] B[] C[]', 'choosing Classic after a finished game starts a 3-disc game');
  await page.locator('#resume summary').click();
  await page.fill('#load-id', fourId);
  await ui.click('#load-session');
  check((await page.locator('#level').inputValue()) === 'tower-4' && (await ui.shown()).pegs === 'A[] B[] C[4,3,2,1]',
    'resumed 4-disc game shows level Tricky and its own discs');

  // --- Audio -------------------------------------------------------------------------------------
  await page.selectOption('#level', 'reference');
  await ui.idle();
  let n = await notes();
  await ui.move('A', 'C');
  await ui.move('A', 'C'); // illegal: disc 2 onto disc 1
  await page.waitForTimeout(500);
  check((await notes()) - n >= 4, 'a move and an illegal move each play sounds');

  await page.click('#sound-toggle');
  check((await page.locator('#sound-toggle').getAttribute('aria-pressed')) === 'false', 'Sound toggle switches off');
  n = await notes();
  await ui.move('A', 'B');
  await ui.move('A', 'B'); // illegal: disc 3 onto disc 2
  await page.waitForTimeout(600);
  check((await notes()) === n, 'with Sound off, moves are silent');

  await page.click('#music-toggle');
  check((await page.locator('#music-toggle').getAttribute('aria-pressed')) === 'true', 'Music toggle switches on');
  n = await notes();
  await page.waitForTimeout(1500);
  check((await notes()) > n, 'music plays on its own while switched on');
  await page.click('#music-toggle');
  await page.waitForTimeout(700); // let already-scheduled notes run out
  n = await notes();
  await page.waitForTimeout(1200);
  check((await notes()) === n, 'music stops when switched off');
  check(!(await page.locator('#sound-toggle').isDisabled()) && !(await page.locator('#music-toggle').isDisabled()),
    'audio toggles are never disabled');
} finally {
  await browser.close();
}
process.exit(finish('levels-and-sound test'));
