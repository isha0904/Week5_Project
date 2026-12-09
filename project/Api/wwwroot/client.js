// HTTP client for the session API. All paths are relative and same-origin.
/** A non-success response: { code, message, requestId } from the API, plus the HTTP status. */
export class ApiError extends Error {
    status;
    code;
    requestId;
    constructor(message, status, code, requestId) {
        super(message);
        this.status = status;
        this.code = code;
        this.requestId = requestId;
    }
}
/**
 * Supplied request helper: sends fetch, awaits the response, reads JSON and throws on a
 * non-success status. A fulfilled fetch promise is not HTTP success: a 409 still resolves fetch.
 */
export async function request(path, body, fail = false, retry = false) {
    const headers = { Accept: 'application/json' };
    const init = { method: body === undefined ? 'GET' : 'POST', headers };
    if (body !== undefined) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(body);
    }
    if (fail)
        headers['X-Training-Failure'] = 'after-write';
    if (retry)
        headers['X-Retry'] = '1'; // telemetry only: the player re-sent a move that just failed
    const response = await fetch(path, init);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
        const err = (data ?? {});
        throw new ApiError(err.message ?? `HTTP ${response.status}`, response.status, err.code ?? 'HTTP_ERROR', err.requestId ?? response.headers.get('X-Request-Id'));
    }
    return data;
}
/** The difficulty levels, easiest first ("reference" = 3 discs). */
export async function listBoards() {
    return await request('/api/boards');
}
export async function getBoard(id = 'reference') {
    return await request(`/api/boards/${encodeURIComponent(id)}`);
}
/** Starts a game; with a player name it is linked to that name and counts on the leaderboard. */
export async function createSession(boardId = 'reference', playerName = '') {
    const body = { boardId };
    if (playerName.trim())
        body.playerName = playerName.trim();
    return await request('/api/sessions', body);
}
/** Top named players (by total score), optionally for one level. */
export async function getLeaderboard(boardId = '') {
    return await request(`/api/leaderboard${boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''}`);
}
/** A player's games, newest first, so any of them can be resumed by its game ID. */
export async function getPlayerGames(name) {
    return await request(`/api/players/${encodeURIComponent(name)}/games`);
}
export async function loadSession(sessionId) {
    return await request(`/api/sessions/${encodeURIComponent(sessionId)}`);
}
/** Sends only the move; the server loads the authoritative state and decides the outcome. */
export async function sendMove(sessionId, from, to, fail = false, retry = false) {
    const move = { type: 'move', from, to };
    return await request(`/api/sessions/${encodeURIComponent(sessionId)}/actions`, move, fail, retry);
}
/** Asks for advice about the stored session. The server ignores any client state; advice never moves. */
export async function requestHint(sessionId) {
    return await request(`/api/sessions/${encodeURIComponent(sessionId)}/hint`, {});
}
