// Screenshots of the Grafana views for the evidence folder (called by `tools/hanoi.py telemetry --capture DIR`).
//   node tools/capture-grafana.mjs <grafanaBase> <requestId> <outDir>
// Writes grafana-game-overview.png, grafana-dashboard.png (request-filtered evidence view) and
// grafana-explore.png (the Loki query for the request ID).
import { join } from 'node:path';
import { loadChromium } from '../browser-tests/support.mjs';

const [grafana, requestId, outDir] = process.argv.slice(2);
if (!grafana || !requestId || !outDir) {
  console.error('usage: node tools/capture-grafana.mjs <grafanaBase> <requestId> <outDir>');
  process.exit(2);
}
const pane = encodeURIComponent(JSON.stringify({ a: {
  datasource: 'academy-loki',
  queries: [{ refId: 'A', datasource: { type: 'loki', uid: 'academy-loki' },
    expr: `{job="academy-w5-actions"} |= "${requestId}"`, queryType: 'range' }],
  range: { from: 'now-15m', to: 'now' } } }));
const views = [
  ['grafana-game-overview.png', `${grafana}/d/academy-hanoi-overview?from=now-30m&to=now&kiosk`, { width: 1600, height: 1250 }],
  ['grafana-dashboard.png', `${grafana}/d/academy-w5-hints?var-request_id=${requestId}&from=now-15m&to=now`, { width: 1400, height: 900 }],
  ['grafana-explore.png', `${grafana}/explore?schemaVersion=1&orgId=1&panes=${pane}`, { width: 1400, height: 900 }],
];
const browser = await loadChromium().launch();
try {
  for (const [file, url, viewport] of views) {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(8000); // let the panels query Loki and render
    await page.screenshot({ path: join(outDir, file), fullPage: true });
    console.log(`captured ${file}`);
    await page.close();
  }
} finally {
  await browser.close();
}
