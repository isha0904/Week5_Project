// HTTP client for the session API. All paths are relative and same-origin.

export type PegName = string;

export interface Board {
  id: string;
  name: string;
  pegs: PegName[];
  discs: number;
  startPeg: PegName;
  goalPeg: PegName;
  initialMoves: number;
  optimalMoves: number;
  solveScore: number;
  optimalBonus: number;
}

export type Status = 'playing' | 'won' | 'lost';

export interface GameState {
  /** Discs on each peg, bottom first (the top disc is the last item). */
  pegs: Record<PegName, number[]>;
  movesRemaining: number;
  score: number;
  status: Status;
}

export interface Session {
  sessionId: string;
  boardId: string;
  state: GameState;
  id: string;
  /** Present for named games (on the leaderboard); absent for guest games and older games. */
  playerName?: string;
  createdAt?: string;
}

export type Star = 'gold' | 'blue';

export interface LeaderboardEntry {
  rank: number;
  player: string;
  wins: number;
  goldStars: number;
  blueStars: number;
  totalScore: number;
  bestScore: number;
  games: number;
}

export interface Leaderboard {
  boardId: string;
  entries: LeaderboardEntry[];
}

export interface PlayerGame {
  sessionId: string;
  boardId: string;
  status: Status;
  movesRemaining: number;
  score: number;
  star: Star | null;
  createdAt: string | null;
}

export interface Move {
  type: 'move';
  from: PegName;
  to: PegName;
}

export interface HintReply {
  hint: { action: Move; explanation: string } | null;
  source: 'model' | 'fallback';
  requestId: string;
}

/** A non-success response: { code, message, requestId } from the API, plus the HTTP status. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly requestId: string | null,
  ) {
    super(message);
  }
}

/**
 * Supplied request helper: sends fetch, awaits the response, reads JSON and throws on a
 * non-success status. A fulfilled fetch promise is not HTTP success: a 409 still resolves fetch.
 */
export async function request<T>(path: string, body?: unknown, fail = false, retry = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method: body === undefined ? 'GET' : 'POST', headers };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  if (fail) headers['X-Training-Failure'] = 'after-write';
  if (retry) headers['X-Retry'] = '1'; // telemetry only: the player re-sent a move that just failed

  const response = await fetch(path, init);
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const err = (data ?? {}) as { code?: string; message?: string; requestId?: string };
    throw new ApiError(err.message ?? `HTTP ${response.status}`, response.status, err.code ?? 'HTTP_ERROR',
      err.requestId ?? response.headers.get('X-Request-Id'));
  }
  return data as T;
}

/** The difficulty levels, easiest first ("reference" = 3 discs). */
export async function listBoards(): Promise<Board[]> {
  return await request<Board[]>('/api/boards');
}

export async function getBoard(id = 'reference'): Promise<Board> {
  return await request<Board>(`/api/boards/${encodeURIComponent(id)}`);
}

/** Starts a game; with a player name it is linked to that name and counts on the leaderboard. */
export async function createSession(boardId = 'reference', playerName = ''): Promise<Session> {
  const body: { boardId: string; playerName?: string } = { boardId };
  if (playerName.trim()) body.playerName = playerName.trim();
  return await request<Session>('/api/sessions', body);
}

/** Top named players (by total score), optionally for one level. */
export async function getLeaderboard(boardId = ''): Promise<Leaderboard> {
  return await request<Leaderboard>(`/api/leaderboard${boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''}`);
}

/** A player's games, newest first, so any of them can be resumed by its game ID. */
export async function getPlayerGames(name: string): Promise<PlayerGame[]> {
  return await request<PlayerGame[]>(`/api/players/${encodeURIComponent(name)}/games`);
}

export async function loadSession(sessionId: string): Promise<Session> {
  return await request<Session>(`/api/sessions/${encodeURIComponent(sessionId)}`);
}

/** Sends only the move; the server loads the authoritative state and decides the outcome. */
export async function sendMove(sessionId: string, from: PegName, to: PegName, fail = false, retry = false): Promise<Session> {
  const move: Move = { type: 'move', from, to };
  return await request<Session>(`/api/sessions/${encodeURIComponent(sessionId)}/actions`, move, fail, retry);
}

/** Asks for advice about the stored session. The server ignores any client state; advice never moves. */
export async function requestHint(sessionId: string): Promise<HintReply> {
  return await request<HintReply>(`/api/sessions/${encodeURIComponent(sessionId)}/hint`, {});
}
