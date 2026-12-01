// Shared helpers for the Tower of Hanoi browser tests (Chromium via Playwright).
//
// Playwright is loaded from W5_BROWSER_DIR when that folder has it installed (the course pattern:
// W5_BROWSER_DIR="$W5_PACKAGE/browser"), otherwise from this project's own node_modules
// (npm install && npx playwright install chromium).
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

export function loadChromium() {
  const candidates = [process.env.W5_BROWSER_DIR, projectRoot].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(join(dir, 'node_modules', 'playwright'))) {
      return createRequire(join(dir, 'package.json'))('playwright').chromium;
    }
  }
  console.error(`Playwright not found in ${candidates.join(' or ')}. Run "npm install" and `
    + '"npx playwright install chromium" in the project folder, or set W5_BROWSER_DIR.');
  process.exit(2);
}

/** Collects ok/FAIL lines; each line names one observable fact. */
export function checker(prefix = 'browser') {
  let failures = 0;
  return {
    check(condition, message) {
      console.log(`  ${condition ? 'ok  ' : 'FAIL'} ${prefix}: ${message}`);
      if (!condition) failures += 1;
    },
    finish(name) {
      console.log(failures === 0 ? `PASS ${name}` : `FAIL ${name} (${failures})`);
      return failures === 0 ? 0 : 1;
    },
  };
}

/** Page helpers for the Hanoi page. Every action waits until the page is idle again. */
export function hanoiPage(page) {
  const field = (name) => page.locator(`[data-field="${name}"]`).innerText();
  const shown = async () => ({
    pegs: await field('pegs'), moves: await field('movesRemaining'),
    score: await field('score'), status: await field('status'),
  });
  const idle = () => page.waitForSelector('#busy', { state: 'hidden' });
  const click = async (selector) => { await page.click(selector); await idle(); };
  const move = (from, to) => click(`[data-move="${from}-${to}"]`);
  /** Independent read of the stored session through the API (not the page's own state); null if none. */
  const stored = () => page.evaluate(async () => {
    const id = document.querySelector('#session-id').value;
    if (!id) return null;
    const response = await fetch(`/api/sessions/${encodeURIComponent(id)}`);
    return response.ok ? (await response.json()).state : null;
  });
  /** Sends a move straight to the API, bypassing the page; returns { status, body }. */
  const directMove = (from, to) => page.evaluate(async ([f, t]) => {
    const id = document.querySelector('#session-id').value;
    const response = await fetch(`/api/sessions/${id}/actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'move', from: f, to: t }),
    });
    return { status: response.status, body: await response.json() };
  }, [from, to]);
  const errorText = async () => ((await page.locator('#error').isVisible()) ? page.locator('#error').innerText() : '');
  return { field, shown, idle, click, move, stored, directMove, errorText };
}

/** The shortest solution from the start. */
export const OPTIMAL_LINE = [['A', 'C'], ['A', 'B'], ['C', 'B'], ['A', 'C'], ['B', 'A'], ['B', 'C'], ['A', 'C']];

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
