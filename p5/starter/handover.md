# Handover: academy game (Week 5 release): Tower of Hanoi

Source: `Week5_Project/project/` (branch `p5-isha`). All commands are run from `Week5_Project/` in Git Bash
unless stated otherwise.

## 1. Purpose and controls

A single-player Tower of Hanoi game. Move the tower from peg **A** to peg **C**. Only the top disc moves, and a
larger disc never goes on a smaller one. There are three levels:

| Level (`boardId`) | Discs | Moves | Shortest | Score (+ bonus for the shortest) |
|---|---|---|---|---|
| Classic (`reference`) | 3 | 10 | 7 | 10 (+5) |
| Tricky (`tower-4`) | 4 | 20 | 15 | 20 (+10) |
| Expert (`tower-5`) | 5 | 40 | 31 | 30 (+15) |

`reference` is the board the fixtures, the supplied scripts and the self-authored checks use.

| Control | What it does |
|---|---|
| **Your name** | Optional label (1–20 letters, digits, spaces or `. _ ' -`), remembered in `localStorage` key `hanoi.playerName`. New games are linked to it and count on the leaderboard; empty = guest game |
| **Level** | Picks the tower. Choosing it starts that level, unless a game is in progress (then press New game) |
| **New game** | Creates a **new** session (a new ID) on the chosen level. Earlier sessions stay stored |
| **Sound on/off**, **Music off/on** | Synthesised sound effects (on by default) and an ambient soundtrack (off by default). Nothing is stored |
| **Game ID** (read-only) + **Copy** | The current session's ID, so you can copy it and come back later |
| **Resume a saved game** | Paste a game ID and press **Load** (or Enter) to load any stored session |
| **Drag the top disc** onto another peg | Requests that move |
| **Click a peg, then another peg** | Requests that move. Clicking the same peg again cancels |
| **A → B … C → B** (2 rows × 3, one column per source peg) | Requests that move (keyboard-friendly) |
| **Hint** | Advice for the stored state. Highlights the suggested button and target peg, and never moves a disc |
| **Developer tools** (collapsed) | Shows the stored pegs and the **Fail next save** training hook (the next move returns 500 `SAVE_FAILED`, for request-ID tracing; needs `TRAINING_FAILURES=1`, which `run.py` sets) |
| Page reload | Reloads the last session from the server (only its ID is kept in `localStorage` key `hanoi.sessionId`) |
| **Leaderboard** (sidebar; below the game on narrow screens) | Top 10 named players by total score, then gold stars, then wins; level filter; your row highlighted. **Gold ★** = won in the shortest moves, **blue ★** = won within the move budget. Refreshes after each finished game and every 15 s |
| **My games** (under the leaderboard) | The current name's games, newest first, each with **Resume** (loads it by game ID) |

Every control only **requests** a move. The disc slides in an arc to its new peg after the server confirms it.
A rejected move shakes (or, if dragged, slides back) and the reason is shown. Move and Hint buttons are disabled
once the game is won or lost, and the animation is skipped when the OS asks for reduced motion.

The Classic winning line is A→C, A→B, C→B, A→C, B→A, B→C, A→C.

**Sounds** (all synthesised in the browser with Web Audio, no files): a tick when a disc is picked up; a tone when a
move lands (larger discs are lower); a buzz for a rejected move; a chime for a hint; a rising arpeggio for a win
(brighter for the shortest solution); a falling phrase when out of moves.

## 2. Architecture

```
browser (Api/wwwroot, compiled from web/src/*.ts)
   │  HTTP: only { type, from, to }, never state
   ▼
ASP.NET Core API (Api/) ──► C# rules (Rules/Rules.cs, pure; 13 shared fixtures)
   │        │
   │        └──► SQLite (STORE=sqlite, GAME_DB=<workspace>/data/game.db; retained /data in releases)
   │             one row per session: StateJson = whole GameState
   └──► hint server (hint-server/server.mjs + hanoi-rules.mjs; simulated model; gets the STORED state only)
```

- The API is the only authority. The browser renders confirmed state only. The hint server receives the board
  and the **stored** state from the API, and any state in the hint request body is ignored.
- `hint-server/hanoi-rules.mjs` is a JavaScript twin of `Rules/Rules.cs`. Both are tested against the same
  `fixtures/F*.json`, which come from an independent Python model (`tools/make_fixtures.py`).

## 3. API examples (from `evidence/07-api-samples.txt`)

```
POST /api/sessions {"boardId":"reference"}
201 {"sessionId":"12528a…","boardId":"reference","state":{"pegs":{"A":[3,2,1],"B":[],"C":[]},"movesRemaining":10,"score":0,"status":"playing"},"id":"12528a…"}

POST /api/sessions/{id}/actions {"type":"move","from":"A","to":"C"}
200 {…,"state":{"pegs":{"A":[3,2],"B":[],"C":[1]},"movesRemaining":9,"score":0,"status":"playing"},…}

GET /api/sessions/{id}
200 (same envelope as the last confirmed action)

POST /api/sessions/{id}/hint {}
200 {"hint":{"action":{"type":"move","from":"A","to":"B"},"explanation":"Simulated model: move disc 2 from A to B; shortest route, 6 moves to solve."},"source":"model","requestId":"req-…"}
```

| Request | Status | Code |
|---|---|---|
| Body is not JSON (`{`), wrong `type`, unknown peg, or the old `direction` body | 400 | `INVALID_REQUEST` |
| Same peg, empty source peg, or larger disc on a smaller one | 409 | `ILLEGAL_ACTION` |
| Any move after `won`/`lost` | 409 | `GAME_COMPLETE` |
| Unknown session ID or `boardId` | 404 | `NOT_FOUND` |

Levels: `GET /api/boards` returns the three boards, and `POST /api/sessions {"boardId":"tower-4"}` starts a 4-disc
game. Moves and hints always use the board stored with the session.

Players and leaderboard:

```
POST /api/sessions {"boardId":"reference","playerName":"Ada"}
201 {"sessionId":"…","boardId":"reference","state":{…},"id":"…","playerName":"Ada","createdAt":"2026-12-09T12:34:56.789Z"}

GET /api/leaderboard            (optional ?boardId=reference|tower-4|tower-5; unknown level = 404)
200 {"boardId":"all","entries":[{"rank":1,"player":"Ada","wins":1,"goldStars":1,"blueStars":0,"totalScore":15,"bestScore":15,"games":1}, …]}

GET /api/players/Ada/games      (any letter case)
200 [{"sessionId":"…","boardId":"reference","status":"won","movesRemaining":3,"score":15,"star":"gold","createdAt":"…"}]
```

A missing or blank `playerName` starts a guest game (no `playerName` field, not on the leaderboard). A name that is
too long, uses other characters or isn't a string returns `400 INVALID_REQUEST`. Names are never logged or sent to
telemetry (spans only carry `named: true/false`).
| Injected after-write failure | 500 | `SAVE_FAILED` |
| Hint server down | 503 | `HINT_UNAVAILABLE` |

Every error body is `{ code, message, requestId }`, and the same ID is in the `X-Request-Id` header. A
rejected action never changes the stored state.

## 4. Startup and tests

One-time setup per terminal:

```bash
export W5_PACKAGE="<course folder>/Week 5/Assests/integrated-release"   # note: "Assests"
python3() { python "$@"; }        # only if python3 is the Microsoft Store stub (exit 49)
# .NET SDK 10 and Podman must be on PATH. If they were installed per-user:
export PATH="$USERPROFILE/.dotnet:$LOCALAPPDATA/Programs/Podman:$PATH" DOTNET_ROOT="$USERPROFILE/.dotnet"
(cd project && npm install && npx playwright install chromium)   # TypeScript + browser tests
podman machine start                                              # for telemetry (Loki/Grafana) and release images
```

**Podman behind a corporate TLS proxy (one-time).** On the BP network (Zscaler), registry downloads inside the
Podman VM fail with `x509: certificate signed by unknown authority`. Give the VM the company root CA that Windows
already trusts (it's a public certificate, not a secret):

```bash
# export "BP Services Root CA" from the Windows trust store as PEM (PowerShell), then:
podman machine ssh "sudo tee /etc/pki/ca-trust/source/anchors/bp-services-root-ca.pem >/dev/null && sudo update-ca-trust" < bp-services-root-ca.pem
podman pull mcr.microsoft.com/dotnet/aspnet:10.0.2      # should now succeed
```

| What | Command | Expected |
|---|---|---|
| Play | `python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/serve --hint-mode success`, then open http://127.0.0.1:5055/ | `Open http://127.0.0.1:5055/ …` |
| HTTP integration tests (supplied runner) | `python3 "$W5_PACKAGE/run.py" test --source project --workspace <new>` | `PASS run.py test`, exit 0 |
| C# rule parity and level tests (xUnit) | `cd project && dotnet test Rules.Tests/Rules.Tests.csproj -c Release` | `Passed: 19`, exit 0 |
| JS rule parity and solver | `cd project && npm run test:rules` | `pass 17`, exit 0 |
| Full rehearsal (HTTP + hint + browser + restart) | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` | `PASS Hanoi rehearsal`, exit 0 |
| All browser tests on a fresh stack | `python project/tools/hanoi.py browser-test --workspace <new> browser-tests/completed-game.mjs browser-tests/illegal-move.mjs browser-tests/reload-session.mjs browser-tests/mouse-controls.mjs browser-tests/levels-and-sound.mjs browser-tests/leaderboard.mjs` | `PASS browser tests`, exit 0 |
| Telemetry with real Loki and Grafana | `python project/tools/hanoi.py telemetry --workspace <new>` (Podman running; add `--sample-traffic` to pre-play 4 games) | `PASS request-filtered data-source check (… grafana-datasource)`, then the **Game overview dashboard**, Grafana evidence and Browser URLs; Ctrl+C to stop. Add `--capture <dir> --no-wait` to save screenshots of the three Grafana views and exit |
| Windows PowerShell setup | `. .\env.ps1` (from `Week5_Project`) | five `ok` lines: W5_PACKAGE, dotnet, podman, python, node |
| A browser test against a running `serve` | `cd project && W5_BROWSER_DIR="$PWD" node browser-tests/completed-game.mjs http://127.0.0.1:5055` | `PASS completed-game test` |
| Rebuild the browser code after editing `web/src` | `cd project && npm run build:web` | no output, exit 0. **Commit `Api/wwwroot/*.js` too**: the pipeline does not run `tsc` |
| Regenerate fixtures after a rule change | `python project/tools/make_fixtures.py` | prints F01…F11 |

`test`, `rehearse`, `browser-test` and `telemetry` need a **new, empty** workspace path each time. `serve` reuses
its workspace on purpose. Port busy? Add `--port 5075`.

**Why `tools/hanoi.py`?** The supplied `run.py rehearse`, `run.py telemetry` and `release.py check` play the
treasure hunt (they send `East`) and fail for Hanoi. `tools/hanoi.py` imports the supplied `run.py` and `release.py`,
reuses their Stack (build, `--migrate`, hint server, API), HTTP runner, collector and records, and replaces only the
game assertions. Its output is labelled **SELF-AUTHORED**.

## 5. Simulated hint modes and limitations

| `--hint-mode` | Behaviour | `source` |
|---|---|---|
| `success` | First move of the shortest solution (breadth-first search over the 3ⁿ layouts: 27, 81 or 243), validated | `model` |
| `validation` | The model answers the impossible A→D, fails the gate, and the fallback is used | `fallback` |
| `timeout` | The model answers after the 400 ms deadline, and the fallback is used | `fallback` |

- **Fallback:** the first permitted move in the order A-B, A-C, B-A, B-C, C-A, C-B, or `null` if there is none.
- **Gate:** the move must be permitted, and the explanation must be 1–160 characters. Usefulness is a human
  judgement and is not checked.
- **Limitations:** no live model. The fallback is legal but not always the best move (from the start it says
  A→B, while the shortest first move is A→C). After a finished game the hint is `null` with `source: fallback`.
- **Release deployments:** these use the mode in `configuration/apps/academy-w5/deployment.yaml` (`timeout`), so
  their hints are fallbacks.

## 6. Identities (last release, 2026-12-04, Podman)

| Item | Value |
|---|---|
| Repository commits | adapter `e704482`; gaps `6fe0831`, `69b15ae`, `91c63f7`; UI `cbddaec`; PR #1 merge `fb78193`; levels + audio `526a6b8` |
| Release source commit (known-good) | `a5b3127494ecf9562d187549ebda734f08caedfd` (= `fb78193`, label `known-good`) |
| Known-good image / ID | `localhost/academy-w5-api:known-good-a5b3127494ec` / `d94b81f3cb65f674602972d6236721a0ed80682f747f544168467ceed3fd1e19` |
| Release source commit (candidate) | `2c382c812f0f217e0130031f6af1d005e826cdef` (= `526a6b8`, label `candidate`) |
| Candidate image / ID | `localhost/academy-w5-api:candidate-2c382c812f0f` / `200d83bcb6ea4ae45751010b338088bf3b6553be2c0a300b6d0a79a97e5fa531` |
| OCI revision label | each image carries `org.opencontainers.image.revision` = its source commit |
| Hint image | `localhost/academy-w5-hint:known-good` (built once from the known-good source) |
| Final configuration revision | `57b9588fdd9a2bf1c66167b122995b6c3aae8dfd` (selects the candidate) |
| Runtime image ID (final sync) | `200d83bcb6ea…` (`ready True`, health release `candidate`) |
| Retained storage | Podman volume `academy-w5-rel-fcb6925d-data` (`/data/game.db`) |

Sync is a **LOCAL RECONCILE** (a Podman pod on this machine, Recreate), not the classroom Argo CD. Workspace:
`.tmp/release-podman-2`. The earlier no-Podman release (local-archive images) is kept as
`evidence/superseded-local-archive-*`.

## 7. Retained directory and reset semantics

- `serve`: `<workspace>/data/game.db` (plus `-wal`/`-shm`). Repeat the **same** serve command to keep sessions.
  A different workspace path gives a fresh database, which looks like "my session vanished".
- Release: Podman volume `academy-w5-rel-fcb6925d-data`, mounted at `/data` (`/data/game.db`). Kept by every
  `sync` (Recreate) and by `release.py stop`. Without Podman, `release.py` uses `<workspace>/retained-data/game.db`.
- **Reset = New game.** It creates a new session ID, and old sessions remain loadable. **Never delete storage to
  reset**: that destroys every player's sessions and is not a recovery step.

## 8. Migration assumptions

- The schema is unchanged from the supplied release: one `Sessions` table (`SessionId`, `BoardId`, `StateJson`),
  migration `20261010222958_InitialSessions` only. The Hanoi state lives inside `StateJson`, so **no new
  migration** was needed.
- **Player names** are stored the same way: `player` and `createdAt` sit next to the state fields inside
  `StateJson` (no new column or table). Games saved before the leaderboard simply have neither. The leaderboard
  and My games are calculated from the `Sessions` table on each request, which is fine for hundreds of games.
- Migration is explicit: `dotnet Api.dll --migrate` (run by `run.py` and by the release init step). A fresh
  database prints `Applied migrations: …`, and an existing one prints `No pending migrations`.
- An image restore does **not** roll back data. Both release images store the same Hanoi state shape, so the
  known-good image reads candidate sessions. **Do not restore the original treasure-hunt image over a Hanoi
  database**: its state shape is different.
- **Levels and restore:** the known-good image (`fb78193`) predates the levels. After restoring it, Classic
  sessions work, but 4- and 5-disc sessions saved by the candidate are still stored and cannot be played
  correctly (that image only knows the 3-disc board), and `tower-4`/`tower-5` cannot be created (404). Re-selecting
  the candidate makes them playable again with no data change. This is the difference between **image recovery**
  (code) and **data recovery** (which would need a backup of `game.db`).
- **Names and restore:** an image from before the leaderboard reads named games fine but, when it saves a move,
  rewrites `StateJson` without the name. Restoring such an image keeps every game, but names on games played
  meanwhile are lost from the leaderboard.

## 9. Restore commands

```bash
export W5_GOOD='localhost/academy-w5-api:known-good-a5b3127494ec'
python3 "$W5_PACKAGE/release.py" select --workspace .tmp/release-podman-2 --image "$W5_GOOD"
python3 "$W5_PACKAGE/release.py" sync   --workspace .tmp/release-podman-2      # built-in treasure check FAILs: expected
python  project/tools/hanoi.py release-check --workspace .tmp/release-podman-2 # must PASS, incl. "prior session … equals the retained envelope"
python3 "$W5_PACKAGE/release.py" stop   --workspace .tmp/release-podman-2      # when finished; the volume is kept
```

`select` only accepts an image with a passing `result.json` in that workspace. Copy the exact value, and never
hand-write a success record.

## 10. Request-ID diagnosis

1. The browser error shows `CODE: message (request req-…)`. The same ID is in the response header `X-Request-Id`.
2. `grep req-… <workspace>/api.log` shows the structured lines, for example `Save failed for req-…` and
   `Game action req-… completed 500 rejected <traceId>`.
3. Action spans: `grep req-… <workspace>/action-spans.jsonl` gives status, outcome and traceId.
4. Grafana: `python project/tools/hanoi.py telemetry --workspace <new>` (Podman running) starts Loki and Grafana and
   prints the **Hint request evidence** dashboard URL filtered by the request ID. In Grafana → Explore → *Academy Loki*,
   the query is `{job="academy-w5-actions"} |= "req-…"` (see `evidence/screenshots/grafana-*.png`). Without Podman it
   falls back to a labelled local mock, which is **not** Grafana evidence.
5. Always finish with `GET /api/sessions/{id}`. After a 4xx/5xx the stored state must be unchanged.

**Game overview dashboard** (`project/grafana/dashboards/hanoi-overview.json`, generated by
`tools/make_dashboard.py`): games started, wins, losses, win rate, best score, hints, accepted and rejected moves,
server errors, retries, p95 move time and hint fallback rate; trends over time; rejections by code; games by level;
hints by source; recent 4xx/5xx with request IDs; and a request-ID drill-down. It reads the API's game spans
(`game.start`, `game.action`, `game.hint`), which carry bounded tags only (no bodies or state contents).

## 11. Limitations and follow-up owners

| Limitation | Follow-up | Owner |
|---|---|---|
| The supplied gates (`run.py rehearse`/`telemetry`, `release.py check`) are treasure-hunt only; the marking scheme allows any game | Self-authored Hanoi checks in `tools/hanoi.py`, labelled; optional facilitator acknowledgement in the project plan | learner-01 / facilitator |
| Sync is a LOCAL RECONCILE (Podman pod on this machine), not the classroom Argo CD | Rerun `sync` with the facilitator's `W5_GITOPS_REMOTE`/`W5_SERVICE_URL` if a classroom cluster is provided | learner-01 / facilitator |
| The known-good image does not know the 4/5-disc levels (see section 8) | Release levels behind the candidate only; never restore known-good while level sessions must stay playable | learner-01 |
| The rejection explanation is computed in the browser from the last confirmed state | Optionally add a `detail` field to the API error (keep the 409 line that `peer-change.py` expects) | learner-01 |
| A hint after a finished game reports `source: fallback` | Return a distinct source (for example `none`) and test it | learner-01 |
| Player names are labels, not accounts: anyone can use any name, and anyone can list a name's games | Fine for a classroom game; real users would need accounts (out of P5 scope: no authentication) | learner-01 |
| The leaderboard reads every stored game on each request | Add indexed columns (a schema migration) if the game ever holds many thousands of games | learner-01 |
| Images from before the leaderboard drop player names when they save a move (section 8) | Release the leaderboard behind the candidate; avoid restoring older images while names matter | learner-01 |

Excluded on purpose: credentials, kubeconfig and private environment records (none are used).
