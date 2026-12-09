// Page logic: renders confirmed state only. Busy/error is UI state, separate from the game's
// playing/won/lost status. No automatic state-changing retries.
//
// Moving a disc (button, click peg -> peg, or drag and drop) only REQUESTS the move. The disc slides
// to its new peg after the server confirms it; a rejected move slides back (or shakes) and explains why.
import {
  type Board, type GameState, type Session,
  type Leaderboard, type PlayerGame,
  createSession, getLeaderboard, getPlayerGames, listBoards, loadSession, requestHint, sendMove,
} from './client.js';
import { setEffects, setMusic, sfx } from './sound.js';

interface ShownError {
  code?: string;
  message: string;
  requestId?: string | null;
}

function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

let boards: Board[] = []; // difficulty levels from GET /api/boards
let board: Board | null = null; // the board of the confirmed session (or the selected level before a game)
let confirmed: Session | null = null; // the last envelope the server confirmed
let busy = false;

/** Short level names by disc count. */
export function levelLabel(b: Board): string {
  const name = ({ 3: 'Classic', 4: 'Tricky', 5: 'Expert' } as Record<number, string>)[b.discs] ?? 'Custom';
  return `${name} · ${b.discs} discs`;
}

function boardFor(id: string | undefined): Board | null {
  return boards.find((b) => b.id === id) ?? boards[0] ?? null;
}

// --- Saved session (reload recovery) -------------------------------------------------------------

/** The only thing the browser keeps between page loads: the current session ID (never the state). */
const SAVED_SESSION_KEY = 'hanoi.sessionId';

function rememberSession(session: Session): void {
  try { localStorage.setItem(SAVED_SESSION_KEY, session.sessionId); } catch { /* storage unavailable: no reload recovery */ }
}

function savedSessionId(): string | null {
  try { return localStorage.getItem(SAVED_SESSION_KEY); } catch { return null; }
}

function forgetSavedSession(): void {
  try { localStorage.removeItem(SAVED_SESSION_KEY); } catch { /* nothing to forget */ }
}

// --- Pure helpers (exported for reuse in tests) ---------------------------------------------------

/** True once the confirmed game has ended (won or lost): no more moves are possible. */
function finished(): boolean {
  return confirmed !== null && confirmed.state.status !== 'playing';
}

/** A move can be requested: a game is loaded, still playing, and no request is in flight. */
function canMove(): boolean {
  return confirmed !== null && confirmed.state.status === 'playing' && !busy;
}

/** Completion message for a finished game, derived from the confirmed state only. */
export function completionText(state: GameState, b: Board, player?: string): string {
  const used = b.initialMoves - state.movesRemaining;
  if (state.status === 'won') {
    const best = used === b.optimalMoves;
    const shortest = best ? ' (shortest!)' : '';
    const star = player
      ? ` ★ ${best ? 'Gold' : 'Blue'} star for ${player}!`
      : ' Enter your name before a New game to earn a star on the leaderboard.';
    return `Solved in ${used} moves${shortest}: score ${state.score}.${star} Start a New game to play again.`;
  }
  const onGoal = (state.pegs[b.goalPeg] ?? []).length;
  return `Out of moves: ${onGoal} of ${b.discs} discs on ${b.goalPeg}. Start a New game to try again.`;
}

/** Compact, test-friendly text for the pegs: "A[3,2,1] B[] C[]". */
export function pegsText(state: GameState, names: string[]): string {
  return names.map((peg) => `${peg}[${(state.pegs[peg] ?? []).join(',')}]`).join(' ');
}

/**
 * Plain-language reason for a move the server rejected with ILLEGAL_ACTION. The server decides; this
 * only explains its decision, using the state the server had confirmed just before the move.
 */
export function explainRejection(state: GameState, from: string, to: string): string {
  if (from === to) return 'Pick two different pegs.';
  const source = state.pegs[from] ?? [];
  const disc = source[source.length - 1];
  if (disc === undefined) return `Peg ${from} is empty: there is no disc to move.`;
  const target = state.pegs[to] ?? [];
  const under = target[target.length - 1];
  if (under !== undefined && under < disc) {
    return `Disc ${disc} can't go on disc ${under}: a larger disc never goes on a smaller one.`;
  }
  return 'That move is not allowed here.';
}

// --- Board rendering with smooth movement ----------------------------------------------------------

const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const discElements = new Map<number, HTMLDivElement>();
const stacks = new Map<string, HTMLDivElement>();
let selected: string | null = null; // peg picked by a click, waiting for the destination click
let droppedDisc: number | null = null; // disc released by a drag: slides straight from where it was dropped

interface Drag {
  el: HTMLDivElement;
  disc: number;
  from: string;
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
}
let drag: Drag | null = null;
let suppressClickUntil = 0;

/** Builds the three pegs once; discs are reused elements moved between stacks. */
function buildBoard(b: Board): void {
  const area = $('#board');
  area.replaceChildren();
  stacks.clear();
  for (const peg of b.pegs) {
    const column = document.createElement('div');
    column.className = 'peg' + (peg === b.goalPeg ? ' goal' : '');
    column.dataset.peg = peg;
    const stack = document.createElement('div');
    stack.className = 'stack';
    const name = document.createElement('div');
    name.className = 'peg-name';
    name.textContent = peg + (peg === b.goalPeg ? ' (goal)' : '');
    column.append(stack, name);
    column.addEventListener('click', () => pegClicked(peg));
    area.append(column);
    stacks.set(peg, stack);
  }
}

function discElement(disc: number): HTMLDivElement {
  let el = discElements.get(disc);
  if (!el) {
    el = document.createElement('div');
    el.className = 'disc';
    el.dataset.disc = String(disc);
    el.textContent = String(disc);
    el.addEventListener('pointerdown', onPointerDown);
    discElements.set(disc, el);
  }
  return el;
}

/**
 * Places every disc on its confirmed peg. Discs that changed position animate from where they were
 * (FLIP): an arc over the pegs for button/click moves, a short slide for a dropped disc.
 */
function renderPegs(state: GameState | undefined): void {
  if (!board) return;
  const before = new Map<number, DOMRect>();
  for (const [disc, el] of discElements) if (el.isConnected) before.set(disc, el.getBoundingClientRect());
  for (const el of discElements.values()) {
    for (const animation of el.getAnimations()) animation.cancel();
    el.style.transform = '';
    el.classList.remove('dragging', 'moving', 'top', 'lifted');
  }

  const present = new Set<number>();
  const discs = board.discs;
  $('.board-wrap').style.setProperty('--discs', String(discs)); // stack height fits the level
  for (const peg of board.pegs) {
    const stack = stacks.get(peg);
    if (!stack) continue;
    const onPeg = state?.pegs[peg] ?? [];
    for (const disc of onPeg) { // bottom first; the stack renders bottom-up (column-reverse)
      const el = discElement(disc);
      el.style.width = `${30 + (disc / discs) * 60}%`; // of the peg column, so discs scale with the screen
      el.dataset.shade = String(Math.round(((disc - 1) / Math.max(1, discs - 1)) * 4) + 1); // 1 light .. 5 dark
      stack.append(el);
      present.add(disc);
    }
    const top = onPeg[onPeg.length - 1];
    if (top !== undefined && canMove()) discElement(top).classList.add('top');
    if (top !== undefined && selected === peg) discElement(top).classList.add('lifted');
    stack.parentElement?.classList.toggle('selected', selected === peg);
  }
  for (const [disc, el] of discElements) if (!present.has(disc)) el.remove();

  const dropped = droppedDisc;
  droppedDisc = null;
  if (!motion) return;
  const liftTo = $('.board-wrap').getBoundingClientRect().top + 4; // the arc passes above the peg tops
  for (const disc of present) {
    const el = discElements.get(disc);
    const from = before.get(disc);
    if (!el || !from) continue;
    const to = el.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
    el.classList.add('moving');
    const lift = liftTo - to.top;
    const animation = disc === dropped || Math.abs(dx) < 1
      ? el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }],
        { duration: 200, easing: 'ease-out' })
      : el.animate([
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: `translate(${dx}px, ${lift}px)`, offset: 0.3 },
        { transform: `translate(0px, ${lift}px)`, offset: 0.7 },
        { transform: 'translate(0, 0)' },
      ], { duration: 480, easing: 'ease-in-out' });
    const done = (): void => el.classList.remove('moving');
    animation.onfinish = done;
    animation.oncancel = done;
  }
}

/** A short shake of a peg's top disc after a rejected move (when it was not dragged). */
function shakeTop(peg: string): void {
  const top = confirmed?.state.pegs[peg]?.at(-1);
  if (!motion || top === undefined) return;
  discElement(top).animate([
    { transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' },
    { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' },
  ], { duration: 280, easing: 'ease-in-out' });
}

// --- Drag and drop, click peg -> peg --------------------------------------------------------------

/** The peg column under the pointer, with some slack around each column. */
function pegAt(x: number, y: number): string | null {
  for (const column of document.querySelectorAll<HTMLElement>('.peg')) {
    const r = column.getBoundingClientRect();
    if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 90 && y <= r.bottom + 40) return column.dataset.peg ?? null;
  }
  return null;
}

function highlightDropTarget(peg: string | null): void {
  for (const column of document.querySelectorAll<HTMLElement>('.peg')) {
    column.classList.toggle('drop-target', peg !== null && column.dataset.peg === peg && peg !== drag?.from);
  }
}

function onPointerDown(event: PointerEvent): void {
  const el = event.currentTarget as HTMLDivElement;
  if (event.button !== 0 || !el.classList.contains('top') || !canMove()) return;
  const from = el.closest<HTMLElement>('.peg')?.dataset.peg;
  if (!from) return;
  event.preventDefault();
  el.setPointerCapture(event.pointerId);
  drag = { el, disc: Number(el.dataset.disc), from, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
}

document.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.clientX - drag.x;
  const dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  if (!drag.moved) {
    drag.moved = true;
    selected = null;
    for (const column of document.querySelectorAll('.peg.selected')) column.classList.remove('selected');
    drag.el.classList.remove('lifted');
    drag.el.classList.add('dragging');
    sfx.pick(drag.disc);
  }
  drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
  highlightDropTarget(pegAt(event.clientX, event.clientY));
});

function finishDrag(event: PointerEvent, cancelled: boolean): void {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const current = drag;
  drag = null;
  highlightDropTarget(null);
  if (!current.moved) return; // a plain click: the peg's click handler selects it
  suppressClickUntil = performance.now() + 100; // the click that follows a drag is not a selection
  current.el.classList.remove('dragging');
  const target = cancelled ? null : pegAt(event.clientX, event.clientY);
  droppedDisc = current.disc; // stays where it was dropped until the server answers, then slides
  if (target && target !== current.from) void requestMove(current.from, target);
  else render(); // dropped nowhere useful: slide back
}

document.addEventListener('pointerup', (event) => finishDrag(event, false));
document.addEventListener('pointercancel', (event) => finishDrag(event, true));

function pegClicked(peg: string): void {
  if (performance.now() < suppressClickUntil || !confirmed || !canMove()) return;
  if (selected === null) {
    const top = confirmed.state.pegs[peg]?.at(-1);
    if (top === undefined) return; // nothing to pick up
    selected = peg;
    sfx.pick(top);
  } else if (selected === peg) {
    selected = null; // put it back down
  } else {
    const from = selected;
    selected = null;
    void requestMove(from, peg);
    return;
  }
  render();
}

// --- Page state ------------------------------------------------------------------------------------

function render(): void {
  const s = confirmed?.state;
  board = boardFor(confirmed?.boardId ?? $<HTMLSelectElement>('#level').value);
  renderPegs(s);
  const show = (field: string, value: string): void => { $(`[data-field="${field}"]`).textContent = value; };
  show('pegs', s && board ? pegsText(s, board.pegs) : '-');
  show('optimal', board ? String(board.optimalMoves) : '-');
  show('movesRemaining', s ? String(s.movesRemaining) : '-');
  show('score', s ? String(s.score) : '-');
  show('status', s ? s.status : '-');
  $('[data-field="status"]').dataset.value = s?.status ?? '';
  renderResult(s);
  updateControls();
  $<HTMLInputElement>('#session-id').value = confirmed?.sessionId ?? '';
}

function renderResult(state: GameState | undefined): void {
  const box = $('#result');
  if (!state || !board || state.status === 'playing') {
    box.hidden = true;
    box.textContent = '';
    box.className = 'result';
    return;
  }
  box.hidden = false;
  box.className = `result ${state.status}`;
  box.textContent = completionText(state, board, confirmed?.playerName);
}

// --- Player name, leaderboard and "My games" -------------------------------------------------------

/** The player's chosen name (a label, not an account). Kept in the browser so it is remembered. */
const PLAYER_KEY = 'hanoi.playerName';

function playerName(): string {
  return $<HTMLInputElement>('#player-name').value.trim().replace(/\s+/g, ' ');
}

function rememberPlayerName(): void {
  try {
    const name = playerName();
    if (name) localStorage.setItem(PLAYER_KEY, name); else localStorage.removeItem(PLAYER_KEY);
  } catch { /* storage unavailable: the name is just not remembered */ }
}

const LEVEL_SHORT: Record<string, string> = { reference: 'Classic', 'tower-4': 'Tricky', 'tower-5': 'Expert' };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text; // always textContent: names are user input
  return node;
}

function renderLeaderboard(view: Leaderboard): void {
  const me = playerName().toLowerCase();
  const list = $('#lb-list');
  list.replaceChildren(...view.entries.map((e) => {
    const row = el('li', 'lb-row' + (me && e.player.toLowerCase() === me ? ' me' : ''));
    row.dataset.rank = String(e.rank);
    row.dataset.player = e.player;
    const stars = el('span', 'lb-stars');
    stars.title = `${e.goldStars} gold (shortest), ${e.blueStars} blue (within the moves), ${e.wins} wins`;
    const gold = el('span', '', ''); gold.append(el('span', 'star gold', '★'), ` ${e.goldStars}`);
    const blue = el('span', '', ''); blue.append(el('span', 'star blue', '★'), ` ${e.blueStars}`);
    gold.dataset.gold = String(e.goldStars);
    blue.dataset.blue = String(e.blueStars);
    stars.append(gold, blue);
    const score = el('span', 'lb-score', String(e.totalScore));
    score.title = `Total score (best game ${e.bestScore})`;
    row.append(el('span', 'lb-rank', String(e.rank)), el('span', 'lb-name', e.player), stars, score);
    return row;
  }));
  $('#lb-empty').hidden = view.entries.length > 0;
}

/** "Classic · playing · 9 moves left · score 0 ★" as DOM nodes (text only). */
function gameMeta(boardId: string, status: string, moves: number, score: number, star: string | null): Node[] {
  const nodes: Node[] = [el('b', '', LEVEL_SHORT[boardId] ?? boardId), document.createTextNode(` · ${status} · ${moves} moves left · score ${score}`)];
  if (star) nodes.push(el('span', `star ${star}`, ' ★'));
  return nodes;
}

/** Keeps the current game's "My games" row in step with every confirmed move (no extra request). */
function updateCurrentGameRow(): void {
  if (!confirmed) return;
  const row = document.querySelector<HTMLElement>(`#my-games button[data-resume="${confirmed.sessionId}"]`)?.closest('.my-game');
  const meta = row?.querySelector<HTMLElement>('.meta');
  if (!meta) return;
  const s = confirmed.state;
  const b = boardFor(confirmed.boardId);
  const star = s.status === 'won' && b ? (b.initialMoves - s.movesRemaining === b.optimalMoves ? 'gold' : 'blue') : null;
  meta.replaceChildren(...gameMeta(confirmed.boardId, s.status, s.movesRemaining, s.score, star));
}

function renderMyGames(games: PlayerGame[] | null): void {
  const name = playerName();
  const you = $('#lb-you');
  you.replaceChildren();
  if (name) you.append('Playing as ', el('strong', '', name), '. New games are saved under this name.');
  else you.textContent = 'Playing as a guest: guest games are not on the leaderboard.';
  const list = $('#my-games');
  const empty = $('#my-games-empty');
  if (!name || !games) {
    list.replaceChildren();
    empty.hidden = false;
    empty.textContent = 'Enter your name to see your saved games here.';
    return;
  }
  list.replaceChildren(...games.map((g) => {
    const item = el('li', 'my-game' + (confirmed?.sessionId === g.sessionId ? ' current' : ''));
    const meta = el('span', 'meta');
    meta.dataset.board = g.boardId;
    meta.append(...gameMeta(g.boardId, g.status, g.movesRemaining, g.score, g.star));
    const resume = el('button', '', confirmed?.sessionId === g.sessionId ? 'Playing' : 'Resume');
    resume.type = 'button';
    resume.dataset.resume = g.sessionId;
    resume.title = `Resume game ${g.sessionId}`;
    item.append(meta, resume);
    return item;
  }));
  empty.hidden = games.length > 0;
  empty.textContent = 'No saved games yet under this name.';
  updateControls();
}

/** Reloads the leaderboard and "My games" from the server (both are read-only GETs). */
async function refreshSidebar(): Promise<void> {
  try {
    renderLeaderboard(await getLeaderboard($<HTMLSelectElement>('#lb-level').value));
  } catch { /* the board stays as it was; the game itself is unaffected */ }
  const name = playerName();
  try {
    renderMyGames(name ? await getPlayerGames(name) : null);
  } catch {
    renderMyGames(null);
  }
}

let nameTimer: number | undefined;
$('#player-name').addEventListener('input', () => {
  window.clearTimeout(nameTimer);
  nameTimer = window.setTimeout(() => { rememberPlayerName(); void refreshSidebar(); }, 400);
});
$('#lb-level').addEventListener('change', () => void refreshSidebar());
$('#my-games').addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-resume]');
  const id = button?.dataset.resume;
  if (!id || id === confirmed?.sessionId) return;
  selected = null;
  void perform(() => loadSession(id)).then(() => syncLevel());
});

/** Buttons are disabled while a request is in flight; move and hint buttons also once the game has ended. */
function updateControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('button')) {
    if (button.dataset.local !== undefined) continue; // sound/music/copy never wait for the server
    const gameButton = button.dataset.move !== undefined || button.id === 'hint';
    button.disabled = busy || (gameButton && finished());
  }
  document.body.classList.toggle('is-busy', busy);
  document.body.classList.toggle('finished', finished());
}

function setBusy(value: boolean): void {
  busy = value;
  $('#busy').hidden = !value; // fades in only if the request is slow (CSS), and takes no layout space
  updateControls();
}

function showError(error: ShownError | null): void {
  const box = $('#error');
  if (!error) { box.hidden = true; box.textContent = ''; return; }
  box.hidden = false;
  box.textContent = `${error.code ?? 'ERROR'}: ${error.message}` + (error.requestId ? ` (request ${error.requestId})` : '');
}

function asShown(error: unknown): ShownError {
  if (error instanceof Error) {
    const e = error as Error & { code?: string; requestId?: string | null };
    return { code: e.code, message: e.message, requestId: e.requestId };
  }
  return { message: String(error) };
}

function clearHint(): void {
  const box = $('#hint-result');
  box.hidden = true;
  box.textContent = '';
  for (const el of document.querySelectorAll('.suggested')) el.classList.remove('suggested');
}

/** Runs one request; confirmed state is assigned only after the awaited request succeeds. */
async function perform(work: () => Promise<Session>, describe?: (error: ShownError) => ShownError): Promise<void> {
  setBusy(true);
  showError(null);
  const before = confirmed;
  try {
    confirmed = await work();
    rememberSession(confirmed);
    clearHint(); // advice was for the previous state
    // A new or resumed game, or a game that just ended, changes the leaderboard and "My games".
    if (confirmed.sessionId !== before?.sessionId || confirmed.state.status !== before.state.status) {
      void refreshSidebar();
    } else {
      updateCurrentGameRow();
    }
  } catch (error) {
    const shown = asShown(error);
    showError(describe ? describe(shown) : shown); // recoverable: the previous confirmed state stays on screen
  } finally {
    setBusy(false);
    render();
  }
}

/** The last move that failed (rejected or not saved); sending it again is reported as a retry. */
let lastFailedMove: string | null = null;

/** Requests one move from the server (from any control). */
async function requestMove(from: string, to: string): Promise<void> {
  if (!confirmed) { showError({ code: 'NO_SESSION', message: 'Start a New game or resume a saved game first.' }); return; }
  selected = null;
  const failBox = $<HTMLInputElement>('#fail-next');
  const fail = failBox.checked;
  failBox.checked = false; // the failure hook applies to one request only
  const sessionId = confirmed.sessionId;
  const before = confirmed.state;
  const wasDragged = droppedDisc !== null;
  const key = `${sessionId}:${from}-${to}`;
  const retry = lastFailedMove === key;
  const outcome = { illegal: false, failed: false };
  await perform(() => sendMove(sessionId, from, to, fail, retry), (error) => {
    outcome.failed = true;
    if (error.code !== 'ILLEGAL_ACTION') return error;
    outcome.illegal = true;
    return { ...error, message: `${explainRejection(before, from, to)} Nothing moved.` };
  });
  lastFailedMove = outcome.failed ? key : null;
  if (outcome.illegal) {
    sfx.illegal();
    if (!wasDragged) shakeTop(from);
    return;
  }
  // Sounds follow the confirmed result only, timed to the end of the slide animation.
  const after = confirmed?.state;
  if (!after || after === before || after.movesRemaining === before.movesRemaining) return;
  const landing = motion ? (wasDragged ? 0.18 : 0.42) : 0;
  const disc = after.pegs[to]?.at(-1);
  if (disc !== undefined) sfx.place(disc, landing);
  if (after.status === 'won' && board) sfx.win(board.initialMoves - after.movesRemaining === board.optimalMoves, landing + 0.15);
  if (after.status === 'lost') sfx.lose(landing + 0.15);
}

// --- Controls ----------------------------------------------------------------------------------------

$('#new-game').addEventListener('click', () => {
  selected = null;
  const level = $<HTMLSelectElement>('#level').value || 'reference';
  rememberPlayerName();
  void perform(() => createSession(level, playerName()));
});

/** A resumed or reloaded game shows its own level in the picker. */
function syncLevel(): void {
  if (confirmed) $<HTMLSelectElement>('#level').value = confirmed.boardId;
}

// Choosing a level starts it straight away, unless a game is in progress (then New game starts it).
$('#level').addEventListener('change', () => {
  const level = $<HTMLSelectElement>('#level').value;
  if (confirmed && confirmed.state.status === 'playing' && confirmed.boardId !== level) {
    clearHint();
    $('#hint-result').hidden = false;
    $('#hint-result').textContent = 'Your current game is kept. Press New game to start this level.';
    return;
  }
  selected = null;
  rememberPlayerName();
  void perform(() => createSession(level, playerName()));
});

/** Sets a button's text label, keeping its icon (the text lives in a .label span when the button has one). */
function setLabel(button: HTMLElement, text: string): void {
  const label = button.querySelector('.label');
  if (label) label.textContent = text;
  else button.textContent = text;
}

function toggle(button: HTMLButtonElement, apply: (on: boolean) => void, onText: string, offText: string): void {
  const on = button.getAttribute('aria-pressed') !== 'true';
  button.setAttribute('aria-pressed', String(on));
  setLabel(button, on ? onText : offText);
  apply(on);
}
$('#sound-toggle').addEventListener('click', (event) =>
  toggle(event.currentTarget as HTMLButtonElement, setEffects, 'Sound on', 'Sound off'));
$('#music-toggle').addEventListener('click', (event) =>
  toggle(event.currentTarget as HTMLButtonElement, setMusic, 'Music on', 'Music off'));

function resumeGame(): void {
  const input = $<HTMLInputElement>('#load-id');
  const id = input.value.trim();
  if (!id) { showError({ code: 'NO_ID', message: 'Paste a game ID to resume.' }); return; }
  selected = null;
  void perform(() => loadSession(id)).then(() => {
    if (confirmed?.sessionId === id) {
      syncLevel();
      input.value = '';
      $<HTMLDetailsElement>('#resume').open = false;
    }
  });
}
$('#load-session').addEventListener('click', resumeGame);

$('#copy-id').addEventListener('click', async () => {
  const id = $<HTMLInputElement>('#session-id').value;
  const button = $('#copy-id');
  if (!id) return;
  try {
    await navigator.clipboard.writeText(id);
    setLabel(button, 'Copied');
  } catch {
    $<HTMLInputElement>('#session-id').select(); // clipboard blocked: select it so Ctrl+C works
    setLabel(button, 'Press Ctrl+C');
  }
  setTimeout(() => { setLabel(button, 'Copy'); }, 1500);
});
$('#load-id').addEventListener('keydown', (event) => { if (event.key === 'Enter') resumeGame(); });

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-move]')) {
  button.addEventListener('click', () => {
    const [from = '', to = ''] = (button.dataset.move ?? '').split('-');
    void requestMove(from, to);
  });
}

$('#hint').addEventListener('click', async () => {
  if (!confirmed) { showError({ code: 'NO_SESSION', message: 'Start a New game or resume a saved game first.' }); return; }
  const box = $('#hint-result');
  setBusy(true);
  showError(null);
  try {
    const advice = await requestHint(confirmed.sessionId); // advice only: confirmed state is not replaced
    clearHint();
    box.hidden = false;
    box.dataset.source = advice.source;
    if (advice.hint) {
      sfx.hint();
      const { from, to } = advice.hint.action;
      box.textContent = `Hint (${advice.source}): ${from} -> ${to} - ${advice.hint.explanation}`;
      document.querySelector(`[data-move="${from}-${to}"]`)?.classList.add('suggested');
      document.querySelector(`.peg[data-peg="${to}"]`)?.classList.add('suggested');
    } else {
      box.textContent = `Hint (${advice.source}): none - no permitted move`;
    }
  } catch (error) {
    box.hidden = true;
    showError(asShown(error));
  } finally {
    setBusy(false);
  }
});

/** Page start: load the board, then reload the saved session (if any) from the server with a GET. */
async function start(): Promise<void> {
  // Small screens start with How to play collapsed so the board is visible straight away.
  if (window.matchMedia('(max-width: 600px)').matches) $<HTMLDetailsElement>('.about').open = false;
  try { $<HTMLInputElement>('#player-name').value = localStorage.getItem(PLAYER_KEY) ?? ''; } catch { /* no storage */ }
  void refreshSidebar();
  // Other players' wins appear without a reload (read-only GET, paused while the tab is hidden).
  window.setInterval(() => { if (!document.hidden) void refreshSidebar(); }, 15000);
  try {
    boards = await listBoards();
  } catch (error) {
    showError(asShown(error));
    return;
  }
  const level = $<HTMLSelectElement>('#level');
  level.replaceChildren(...boards.map((b) => new Option(levelLabel(b), b.id)));
  board = boards[0] ?? null;
  if (!board) return;
  buildBoard(board); // every level uses the same three pegs
  render();
  const saved = savedSessionId();
  if (!saved) return;
  await perform(() => loadSession(saved), (error) => {
    if (error.code !== 'NOT_FOUND') return error; // e.g. server down: keep the ID and let the user retry
    forgetSavedSession();
    return { ...error, message: `Saved session ${saved} was not found on the server. Start a New game.` };
  });
  syncLevel();
  render();
}

void start();
