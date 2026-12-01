// Page logic: renders confirmed state only. Busy/error is UI state, separate from the game's
// playing/won/lost status. No automatic state-changing retries.
import {
  type Board, type GameState, type Session,
  createSession, getBoard, loadSession, requestHint, sendMove,
} from './client.js';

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

let board: Board | null = null;
let confirmed: Session | null = null; // the last envelope the server confirmed
let busy = false;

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

/** True once the confirmed game has ended (won or lost): no more moves are possible. */
function finished(): boolean {
  return confirmed !== null && confirmed.state.status !== 'playing';
}

/** Completion message for a finished game, derived from the confirmed state only. */
export function completionText(state: GameState, b: Board): string {
  const used = b.initialMoves - state.movesRemaining;
  if (state.status === 'won') {
    const shortest = used === b.optimalMoves ? ' (shortest!)' : '';
    return `Solved in ${used} moves${shortest}: score ${state.score}. Start a New game to play again.`;
  }
  const onGoal = (state.pegs[b.goalPeg] ?? []).length;
  return `Out of moves: ${onGoal} of ${b.discs} discs on ${b.goalPeg}. Start a New game to try again.`;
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
  box.textContent = completionText(state, board);
}

/** Buttons are disabled while a request is in flight; move buttons also once the game has ended. */
function updateControls(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('button')) {
    button.disabled = busy || (button.dataset.move !== undefined && finished());
  }
}

/** Compact, test-friendly text for the pegs: "A[3,2,1] B[] C[]". */
export function pegsText(state: GameState, names: string[]): string {
  return names.map((peg) => `${peg}[${(state.pegs[peg] ?? []).join(',')}]`).join(' ');
}

function renderPegs(state: GameState | undefined): void {
  const area = $('#board');
  area.replaceChildren();
  if (!board) return;
  for (const peg of board.pegs) {
    const column = document.createElement('div');
    column.className = 'peg' + (peg === board.goalPeg ? ' goal' : '');
    column.dataset.peg = peg;
    const stack = document.createElement('div');
    stack.className = 'stack';
    // Bottom first in state; the column stacks from the bottom with flex-direction: column-reverse.
    for (const disc of state?.pegs[peg] ?? []) {
      const block = document.createElement('div');
      block.className = 'disc';
      block.dataset.disc = String(disc);
      block.style.width = `${30 + disc * 22}px`;
      block.textContent = String(disc);
      stack.append(block);
    }
    const name = document.createElement('div');
    name.className = 'peg-name';
    name.textContent = peg + (peg === board.goalPeg ? ' (goal)' : '');
    column.append(stack, name);
    area.append(column);
  }
}

function render(): void {
  const s = confirmed?.state;
  renderPegs(s);
  const show = (field: string, value: string): void => { $(`[data-field="${field}"]`).textContent = value; };
  show('pegs', s && board ? pegsText(s, board.pegs) : '-');
  show('movesRemaining', s ? String(s.movesRemaining) : '-');
  show('score', s ? String(s.score) : '-');
  show('status', s ? s.status : '-');
  renderResult(s);
  updateControls();
  if (confirmed) $<HTMLInputElement>('#session-id').value = confirmed.sessionId;
}

function setBusy(value: boolean): void {
  busy = value;
  $('#busy').hidden = !value;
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

/** Runs one request; confirmed state is assigned only after the awaited request succeeds. */
async function perform(work: () => Promise<Session>, describe?: (error: ShownError) => ShownError): Promise<void> {
  setBusy(true);
  showError(null);
  try {
    confirmed = await work();
    rememberSession(confirmed);
  } catch (error) {
    const shown = asShown(error);
    showError(describe ? describe(shown) : shown); // recoverable: the previous confirmed state stays on screen
  } finally {
    setBusy(false);
    render();
  }
}

$('#new-game').addEventListener('click', () => perform(() => createSession()));
$('#load-session').addEventListener('click', () =>
  perform(() => loadSession($<HTMLInputElement>('#session-id').value.trim())));

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-move]')) {
  button.addEventListener('click', () => {
    if (!confirmed) { showError({ code: 'NO_SESSION', message: 'Choose New game or Load session first.' }); return; }
    const [from = '', to = ''] = (button.dataset.move ?? '').split('-');
    const failBox = $<HTMLInputElement>('#fail-next');
    const fail = failBox.checked;
    failBox.checked = false; // the failure hook applies to one request only
    const sessionId = confirmed.sessionId;
    const before = confirmed.state;
    void perform(() => sendMove(sessionId, from, to, fail), (error) =>
      error.code === 'ILLEGAL_ACTION'
        ? { ...error, message: `${explainRejection(before, from, to)} Nothing moved.` }
        : error);
  });
}

$('#hint').addEventListener('click', async () => {
  if (!confirmed) { showError({ code: 'NO_SESSION', message: 'Choose New game or Load session first.' }); return; }
  const box = $('#hint-result');
  setBusy(true);
  showError(null);
  try {
    const advice = await requestHint(confirmed.sessionId); // advice only: confirmed state is not replaced
    box.hidden = false;
    box.dataset.source = advice.source;
    box.textContent = advice.hint
      ? `Hint (${advice.source}): ${advice.hint.action.from} -> ${advice.hint.action.to} - ${advice.hint.explanation}`
      : `Hint (${advice.source}): none - no permitted move`;
  } catch (error) {
    box.hidden = true;
    showError(asShown(error));
  } finally {
    setBusy(false);
  }
});

/** Page start: load the board, then reload the saved session (if any) from the server with a GET. */
async function start(): Promise<void> {
  try {
    board = await getBoard();
  } catch (error) {
    showError(asShown(error));
    return;
  }
  render();
  const saved = savedSessionId();
  if (!saved) return;
  await perform(() => loadSession(saved), (error) => {
    if (error.code !== 'NOT_FOUND') return error; // e.g. server down: keep the ID and let the user retry
    forgetSavedSession();
    return { ...error, message: `Saved session ${saved} was not found on the server. Start a New game.` };
  });
}

void start();
