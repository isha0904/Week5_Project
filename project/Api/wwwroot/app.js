// Page logic: renders confirmed state only. Busy/error is UI state, separate from the game's
// playing/won/lost status. No automatic state-changing retries.
//
// Moving a disc (button, click peg -> peg, or drag and drop) only REQUESTS the move. The disc slides
// to its new peg after the server confirms it; a rejected move slides back (or shakes) and explains why.
import { createSession, getBoard, loadSession, requestHint, sendMove, } from './client.js';
function $(selector) {
    const element = document.querySelector(selector);
    if (!element)
        throw new Error(`Missing element ${selector}`);
    return element;
}
let board = null;
let confirmed = null; // the last envelope the server confirmed
let busy = false;
// --- Saved session (reload recovery) -------------------------------------------------------------
/** The only thing the browser keeps between page loads: the current session ID (never the state). */
const SAVED_SESSION_KEY = 'hanoi.sessionId';
function rememberSession(session) {
    try {
        localStorage.setItem(SAVED_SESSION_KEY, session.sessionId);
    }
    catch { /* storage unavailable: no reload recovery */ }
}
function savedSessionId() {
    try {
        return localStorage.getItem(SAVED_SESSION_KEY);
    }
    catch {
        return null;
    }
}
function forgetSavedSession() {
    try {
        localStorage.removeItem(SAVED_SESSION_KEY);
    }
    catch { /* nothing to forget */ }
}
// --- Pure helpers (exported for reuse in tests) ---------------------------------------------------
/** True once the confirmed game has ended (won or lost): no more moves are possible. */
function finished() {
    return confirmed !== null && confirmed.state.status !== 'playing';
}
/** A move can be requested: a game is loaded, still playing, and no request is in flight. */
function canMove() {
    return confirmed !== null && confirmed.state.status === 'playing' && !busy;
}
/** Completion message for a finished game, derived from the confirmed state only. */
export function completionText(state, b) {
    const used = b.initialMoves - state.movesRemaining;
    if (state.status === 'won') {
        const shortest = used === b.optimalMoves ? ' (shortest!)' : '';
        return `Solved in ${used} moves${shortest}: score ${state.score}. Start a New game to play again.`;
    }
    const onGoal = (state.pegs[b.goalPeg] ?? []).length;
    return `Out of moves: ${onGoal} of ${b.discs} discs on ${b.goalPeg}. Start a New game to try again.`;
}
/** Compact, test-friendly text for the pegs: "A[3,2,1] B[] C[]". */
export function pegsText(state, names) {
    return names.map((peg) => `${peg}[${(state.pegs[peg] ?? []).join(',')}]`).join(' ');
}
/**
 * Plain-language reason for a move the server rejected with ILLEGAL_ACTION. The server decides; this
 * only explains its decision, using the state the server had confirmed just before the move.
 */
export function explainRejection(state, from, to) {
    if (from === to)
        return 'Pick two different pegs.';
    const source = state.pegs[from] ?? [];
    const disc = source[source.length - 1];
    if (disc === undefined)
        return `Peg ${from} is empty: there is no disc to move.`;
    const target = state.pegs[to] ?? [];
    const under = target[target.length - 1];
    if (under !== undefined && under < disc) {
        return `Disc ${disc} can't go on disc ${under}: a larger disc never goes on a smaller one.`;
    }
    return 'That move is not allowed here.';
}
// --- Board rendering with smooth movement ----------------------------------------------------------
const motion = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const discElements = new Map();
const stacks = new Map();
let selected = null; // peg picked by a click, waiting for the destination click
let droppedDisc = null; // disc released by a drag: slides straight from where it was dropped
let drag = null;
let suppressClickUntil = 0;
/** Builds the three pegs once; discs are reused elements moved between stacks. */
function buildBoard(b) {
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
function discElement(disc) {
    let el = discElements.get(disc);
    if (!el) {
        el = document.createElement('div');
        el.className = 'disc';
        el.dataset.disc = String(disc);
        el.style.width = `${25 + disc * 20}%`; // of the peg column: 45%, 65%, 85%, so discs scale with the screen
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
function renderPegs(state) {
    if (!board)
        return;
    const before = new Map();
    for (const [disc, el] of discElements)
        if (el.isConnected)
            before.set(disc, el.getBoundingClientRect());
    for (const el of discElements.values()) {
        for (const animation of el.getAnimations())
            animation.cancel();
        el.style.transform = '';
        el.classList.remove('dragging', 'moving', 'top', 'lifted');
    }
    const present = new Set();
    for (const peg of board.pegs) {
        const stack = stacks.get(peg);
        if (!stack)
            continue;
        const onPeg = state?.pegs[peg] ?? [];
        for (const disc of onPeg) { // bottom first; the stack renders bottom-up (column-reverse)
            stack.append(discElement(disc));
            present.add(disc);
        }
        const top = onPeg[onPeg.length - 1];
        if (top !== undefined && canMove())
            discElement(top).classList.add('top');
        if (top !== undefined && selected === peg)
            discElement(top).classList.add('lifted');
        stack.parentElement?.classList.toggle('selected', selected === peg);
    }
    for (const [disc, el] of discElements)
        if (!present.has(disc))
            el.remove();
    const dropped = droppedDisc;
    droppedDisc = null;
    if (!motion)
        return;
    const liftTo = $('.board-wrap').getBoundingClientRect().top + 4; // the arc passes above the peg tops
    for (const disc of present) {
        const el = discElements.get(disc);
        const from = before.get(disc);
        if (!el || !from)
            continue;
        const to = el.getBoundingClientRect();
        const dx = from.left - to.left;
        const dy = from.top - to.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1)
            continue;
        el.classList.add('moving');
        const lift = liftTo - to.top;
        const animation = disc === dropped || Math.abs(dx) < 1
            ? el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: 200, easing: 'ease-out' })
            : el.animate([
                { transform: `translate(${dx}px, ${dy}px)` },
                { transform: `translate(${dx}px, ${lift}px)`, offset: 0.3 },
                { transform: `translate(0px, ${lift}px)`, offset: 0.7 },
                { transform: 'translate(0, 0)' },
            ], { duration: 480, easing: 'ease-in-out' });
        const done = () => el.classList.remove('moving');
        animation.onfinish = done;
        animation.oncancel = done;
    }
}
/** A short shake of a peg's top disc after a rejected move (when it was not dragged). */
function shakeTop(peg) {
    const top = confirmed?.state.pegs[peg]?.at(-1);
    if (!motion || top === undefined)
        return;
    discElement(top).animate([
        { transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' },
        { transform: 'translateX(-3px)' }, { transform: 'translateX(0)' },
    ], { duration: 280, easing: 'ease-in-out' });
}
// --- Drag and drop, click peg -> peg --------------------------------------------------------------
/** The peg column under the pointer, with some slack around each column. */
function pegAt(x, y) {
    for (const column of document.querySelectorAll('.peg')) {
        const r = column.getBoundingClientRect();
        if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 90 && y <= r.bottom + 40)
            return column.dataset.peg ?? null;
    }
    return null;
}
function highlightDropTarget(peg) {
    for (const column of document.querySelectorAll('.peg')) {
        column.classList.toggle('drop-target', peg !== null && column.dataset.peg === peg && peg !== drag?.from);
    }
}
function onPointerDown(event) {
    const el = event.currentTarget;
    if (event.button !== 0 || !el.classList.contains('top') || !canMove())
        return;
    const from = el.closest('.peg')?.dataset.peg;
    if (!from)
        return;
    event.preventDefault();
    el.setPointerCapture(event.pointerId);
    drag = { el, disc: Number(el.dataset.disc), from, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
}
document.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId)
        return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5)
        return;
    if (!drag.moved) {
        drag.moved = true;
        selected = null;
        for (const column of document.querySelectorAll('.peg.selected'))
            column.classList.remove('selected');
        drag.el.classList.remove('lifted');
        drag.el.classList.add('dragging');
    }
    drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
    highlightDropTarget(pegAt(event.clientX, event.clientY));
});
function finishDrag(event, cancelled) {
    if (!drag || event.pointerId !== drag.pointerId)
        return;
    const current = drag;
    drag = null;
    highlightDropTarget(null);
    if (!current.moved)
        return; // a plain click: the peg's click handler selects it
    suppressClickUntil = performance.now() + 100; // the click that follows a drag is not a selection
    current.el.classList.remove('dragging');
    const target = cancelled ? null : pegAt(event.clientX, event.clientY);
    droppedDisc = current.disc; // stays where it was dropped until the server answers, then slides
    if (target && target !== current.from)
        void requestMove(current.from, target);
    else
        render(); // dropped nowhere useful: slide back
}
document.addEventListener('pointerup', (event) => finishDrag(event, false));
document.addEventListener('pointercancel', (event) => finishDrag(event, true));
function pegClicked(peg) {
    if (performance.now() < suppressClickUntil || !confirmed || !canMove())
        return;
    if (selected === null) {
        if ((confirmed.state.pegs[peg] ?? []).length === 0)
            return; // nothing to pick up
        selected = peg;
    }
    else if (selected === peg) {
        selected = null; // put it back down
    }
    else {
        const from = selected;
        selected = null;
        void requestMove(from, peg);
        return;
    }
    render();
}
// --- Page state ------------------------------------------------------------------------------------
function render() {
    const s = confirmed?.state;
    renderPegs(s);
    const show = (field, value) => { $(`[data-field="${field}"]`).textContent = value; };
    show('pegs', s && board ? pegsText(s, board.pegs) : '-');
    show('movesRemaining', s ? String(s.movesRemaining) : '-');
    show('score', s ? String(s.score) : '-');
    show('status', s ? s.status : '-');
    $('[data-field="status"]').dataset.value = s?.status ?? '';
    renderResult(s);
    updateControls();
    $('#session-id').value = confirmed?.sessionId ?? '';
}
function renderResult(state) {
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
/** Buttons are disabled while a request is in flight; move and hint buttons also once the game has ended. */
function updateControls() {
    for (const button of document.querySelectorAll('button')) {
        const gameButton = button.dataset.move !== undefined || button.id === 'hint';
        button.disabled = busy || (gameButton && finished());
    }
    document.body.classList.toggle('is-busy', busy);
    document.body.classList.toggle('finished', finished());
}
function setBusy(value) {
    busy = value;
    $('#busy').hidden = !value; // fades in only if the request is slow (CSS), and takes no layout space
    updateControls();
}
function showError(error) {
    const box = $('#error');
    if (!error) {
        box.hidden = true;
        box.textContent = '';
        return;
    }
    box.hidden = false;
    box.textContent = `${error.code ?? 'ERROR'}: ${error.message}` + (error.requestId ? ` (request ${error.requestId})` : '');
}
function asShown(error) {
    if (error instanceof Error) {
        const e = error;
        return { code: e.code, message: e.message, requestId: e.requestId };
    }
    return { message: String(error) };
}
function clearHint() {
    const box = $('#hint-result');
    box.hidden = true;
    box.textContent = '';
    for (const el of document.querySelectorAll('.suggested'))
        el.classList.remove('suggested');
}
/** Runs one request; confirmed state is assigned only after the awaited request succeeds. */
async function perform(work, describe) {
    setBusy(true);
    showError(null);
    try {
        confirmed = await work();
        rememberSession(confirmed);
        clearHint(); // advice was for the previous state
    }
    catch (error) {
        const shown = asShown(error);
        showError(describe ? describe(shown) : shown); // recoverable: the previous confirmed state stays on screen
    }
    finally {
        setBusy(false);
        render();
    }
}
/** Requests one move from the server (from any control). */
async function requestMove(from, to) {
    if (!confirmed) {
        showError({ code: 'NO_SESSION', message: 'Start a New game or resume a saved game first.' });
        return;
    }
    selected = null;
    const failBox = $('#fail-next');
    const fail = failBox.checked;
    failBox.checked = false; // the failure hook applies to one request only
    const sessionId = confirmed.sessionId;
    const before = confirmed.state;
    const wasDragged = droppedDisc !== null;
    const outcome = { illegal: false };
    await perform(() => sendMove(sessionId, from, to, fail), (error) => {
        if (error.code !== 'ILLEGAL_ACTION')
            return error;
        outcome.illegal = true;
        return { ...error, message: `${explainRejection(before, from, to)} Nothing moved.` };
    });
    if (outcome.illegal && !wasDragged)
        shakeTop(from);
}
// --- Controls ----------------------------------------------------------------------------------------
$('#new-game').addEventListener('click', () => {
    selected = null;
    void perform(() => createSession());
});
function resumeGame() {
    const input = $('#load-id');
    const id = input.value.trim();
    if (!id) {
        showError({ code: 'NO_ID', message: 'Paste a game ID to resume.' });
        return;
    }
    selected = null;
    void perform(() => loadSession(id)).then(() => {
        if (confirmed?.sessionId === id) {
            input.value = '';
            $('#resume').open = false;
        }
    });
}
$('#load-session').addEventListener('click', resumeGame);
$('#copy-id').addEventListener('click', async () => {
    const id = $('#session-id').value;
    const button = $('#copy-id');
    if (!id)
        return;
    try {
        await navigator.clipboard.writeText(id);
        button.textContent = 'Copied';
    }
    catch {
        $('#session-id').select(); // clipboard blocked: select it so Ctrl+C works
        button.textContent = 'Press Ctrl+C';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 1500);
});
$('#load-id').addEventListener('keydown', (event) => { if (event.key === 'Enter')
    resumeGame(); });
for (const button of document.querySelectorAll('[data-move]')) {
    button.addEventListener('click', () => {
        const [from = '', to = ''] = (button.dataset.move ?? '').split('-');
        void requestMove(from, to);
    });
}
$('#hint').addEventListener('click', async () => {
    if (!confirmed) {
        showError({ code: 'NO_SESSION', message: 'Start a New game or resume a saved game first.' });
        return;
    }
    const box = $('#hint-result');
    setBusy(true);
    showError(null);
    try {
        const advice = await requestHint(confirmed.sessionId); // advice only: confirmed state is not replaced
        clearHint();
        box.hidden = false;
        box.dataset.source = advice.source;
        if (advice.hint) {
            const { from, to } = advice.hint.action;
            box.textContent = `Hint (${advice.source}): ${from} -> ${to} - ${advice.hint.explanation}`;
            document.querySelector(`[data-move="${from}-${to}"]`)?.classList.add('suggested');
            document.querySelector(`.peg[data-peg="${to}"]`)?.classList.add('suggested');
        }
        else {
            box.textContent = `Hint (${advice.source}): none - no permitted move`;
        }
    }
    catch (error) {
        box.hidden = true;
        showError(asShown(error));
    }
    finally {
        setBusy(false);
    }
});
/** Page start: load the board, then reload the saved session (if any) from the server with a GET. */
async function start() {
    // Small screens start with How to play collapsed so the board is visible straight away.
    if (window.matchMedia('(max-width: 600px)').matches)
        $('.about').open = false;
    try {
        board = await getBoard();
    }
    catch (error) {
        showError(asShown(error));
        return;
    }
    buildBoard(board);
    render();
    const saved = savedSessionId();
    if (!saved)
        return;
    await perform(() => loadSession(saved), (error) => {
        if (error.code !== 'NOT_FOUND')
            return error; // e.g. server down: keep the ID and let the user retry
        forgetSavedSession();
        return { ...error, message: `Saved session ${saved} was not found on the server. Start a New game.` };
    });
}
void start();
