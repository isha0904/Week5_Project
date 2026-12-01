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
  if (confirmed) $<HTMLInputElement>('#session-id').value = confirmed.sessionId;
}

function setBusy(busy: boolean): void {
  $('#busy').hidden = !busy;
  for (const button of document.querySelectorAll('button')) button.disabled = busy;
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

/** Runs one request; confirmed state is assigned only after the awaited request succeeds. */
async function perform(work: () => Promise<Session>): Promise<void> {
  setBusy(true);
  showError(null);
  try {
    confirmed = await work();
  } catch (error) {
    showError(asShown(error)); // recoverable: the previous confirmed state stays on screen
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
    void perform(() => sendMove(sessionId, from, to, fail));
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

getBoard().then((b) => { board = b; render(); }).catch((error: unknown) => showError(asShown(error)));
