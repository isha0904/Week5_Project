// Player names, leaderboard stars and "My games" (resume by game ID), through the real page.
//   node browser-tests/leaderboard.mjs http://127.0.0.1:5055
// Ada wins Classic in the shortest 7 moves (gold star); Bo wins in 9 (blue star); a guest win is not listed.
import { OPTIMAL_LINE, checker, hanoiPage, loadChromium, same } from './support.mjs';

const [base] = process.argv.slice(2);
if (!base) { console.error('usage: node browser-tests/leaderboard.mjs <baseUrl>'); process.exit(2); }
const { check, finish } = checker();

const browser = await loadChromium().launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.goto(base);
  const ui = hanoiPage(page);
  await page.waitForSelector('.peg');
  const rows = () => page.locator('#lb-list .lb-row').evaluateAll((els) => els.map((r) =>
    `${r.dataset.rank}:${r.dataset.player}:${r.querySelector('[data-gold]').dataset.gold}g`
    + `${r.querySelector('[data-blue]').dataset.blue}b:${r.querySelector('.lb-score').textContent}${r.classList.contains('me') ? ':me' : ''}`));
  const waitRows = (want) => page.waitForFunction((w) =>
    [...document.querySelectorAll('#lb-list .lb-row')].map((r) => r.dataset.player).join(',') === w, want, { timeout: 8000 })
    .catch(() => {});
  const setName = async (name) => {
    await page.fill('#player-name', name);
    await page.waitForTimeout(600); // the field saves and refreshes after a short pause
  };

  check(await page.locator('#leaderboard').isVisible(), 'leaderboard is visible beside the game');
  // The sidebar loads with a GET just after the page starts.
  const emptyShown = await page.waitForSelector('#lb-empty', { state: 'visible', timeout: 5000 }).then(() => true, () => false);
  check(emptyShown, 'empty leaderboard says no winners yet');

  // --- Ada: shortest solution, gold star ------------------------------------------------------
  await setName('Ada');
  await ui.click('#new-game');
  for (const [from, to] of OPTIMAL_LINE) await ui.move(from, to);
  const adaMessage = await page.locator('#result').innerText();
  check(adaMessage.includes('Solved in 7 moves (shortest!)') && adaMessage.includes('Gold star for Ada'),
    `win message announces Ada's gold star ("${adaMessage}")`);
  await waitRows('Ada');
  check(same(await rows(), ['1:Ada:1g0b:15:me']), `leaderboard: Ada first, 1 gold star, 15, highlighted (${await rows()})`);
  const adaId = await page.locator('#session-id').inputValue();

  // --- Bo: wins in 9 moves, blue star -----------------------------------------------------------
  await setName('Bo');
  await ui.click('#new-game');
  await ui.move('A', 'B');
  await ui.move('B', 'A');
  for (const [from, to] of OPTIMAL_LINE) await ui.move(from, to);
  const boMessage = await page.locator('#result').innerText();
  check(boMessage.includes('Solved in 9 moves') && boMessage.includes('Blue star for Bo'), `win message announces Bo's blue star ("${boMessage}")`);
  await waitRows('Ada,Bo');
  check(same(await rows(), ['1:Ada:1g0b:15', '2:Bo:0g1b:10:me']), `leaderboard: Ada 15 then Bo 10 with a blue star (${await rows()})`);

  // --- My games: a second, unfinished game, then resume each by game ID -------------------------
  await page.selectOption('#level', 'tower-4');
  await ui.idle();
  await ui.move('A', 'B');
  await ui.move('A', 'C');
  const trickyId = await page.locator('#session-id').inputValue();
  const trickyPegs = (await ui.shown()).pegs;
  await page.waitForFunction(() => document.querySelectorAll('#my-games .my-game').length === 2, null, { timeout: 8000 }).catch(() => {});
  check((await page.locator('#my-games .my-game').count()) === 2, 'My games lists both of Bo\'s games');
  const currentRow = await page.locator('#my-games .my-game.current .meta').innerText();
  check(currentRow.includes('18 moves left'), `the current game's row follows each move ("${currentRow}")`);
  const boWonId = await page.locator('#my-games button[data-resume]').evaluateAll(
    (bs, current) => bs.map((b) => b.dataset.resume).find((id) => id !== current), trickyId);
  await page.click(`#my-games button[data-resume="${boWonId}"]`);
  await ui.idle();
  check((await ui.field('status')) === 'won' && (await page.locator('#session-id').inputValue()) === boWonId
    && (await page.locator('#level').inputValue()) === 'reference', 'Resume loads Bo\'s won Classic game with its level');
  await page.click(`#my-games button[data-resume="${trickyId}"]`);
  await ui.idle();
  check((await ui.shown()).pegs === trickyPegs && (await ui.field('status')) === 'playing',
    `Resume loads the unfinished Tricky game exactly as it was (${trickyPegs})`);

  // --- Reload: the name and the current game come back from storage and the server ---------------
  await page.reload();
  await page.waitForSelector('.peg');
  await page.waitForFunction(() => document.querySelector('[data-field="status"]')?.textContent !== '-', null, { timeout: 8000 }).catch(() => {});
  await ui.idle();
  check((await page.locator('#player-name').inputValue()) === 'Bo', 'after reload the name field still says Bo');
  check((await page.locator('#session-id').inputValue()) === trickyId && (await ui.shown()).pegs === trickyPegs,
    'after reload the current game is restored from the server');
  await waitRows('Ada,Bo');
  check(same((await rows()).map((r) => r.replace(':me', '')), ['1:Ada:1g0b:15', '2:Bo:0g1b:10']), 'after reload the leaderboard is unchanged');

  // --- Guest: wins but is not listed ------------------------------------------------------------
  await setName('');
  await page.selectOption('#level', 'reference');
  await ui.click('#new-game');
  for (const [from, to] of OPTIMAL_LINE) await ui.move(from, to);
  const guestMessage = await page.locator('#result').innerText();
  check(guestMessage.includes('Enter your name'), `guest win suggests entering a name ("${guestMessage}")`);
  await page.waitForTimeout(800);
  check((await rows()).length === 2, 'a guest win is not added to the leaderboard');
  check((await page.locator('#lb-you').innerText()).includes('guest'), 'sidebar says you are playing as a guest');

  // --- Ada's game is still stored and can be resumed by its ID ----------------------------------
  if ((await page.locator('#resume').getAttribute('open')) === null) await page.click('#resume summary');
  await page.fill('#load-id', adaId);
  await ui.click('#load-session');
  check((await ui.field('status')) === 'won' && (await ui.field('score')) === '15', "Ada's game resumes by game ID: won, 15");
} finally {
  await browser.close();
}
process.exit(finish('leaderboard test'));
