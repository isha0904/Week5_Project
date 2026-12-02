# Handover: academy game (Week 5 release): Tower of Hanoi

Source: `Week5_Project/project/` (branch `p5-isha`). All commands are run from `Week5_Project/` in Git Bash
unless stated otherwise.

## 1. Purpose and controls

A single-player Tower of Hanoi game. Move the tower of three discs from peg **A** to peg **C** in at most
**10 moves**. Only the top disc moves, and a larger disc never goes on a smaller one. Solving scores 10, or 15
when solved in the shortest 7 moves.

| Control | What it does |
|---|---|
| **New game** | Creates a **new** session (a new ID). Earlier sessions stay stored |
| **Game ID** (read-only) + **Copy** | The current session's ID, so you can copy it and come back later |
| **Resume a saved game** | Paste a game ID and press **Load** (or Enter) to load any stored session |
| **Drag the top disc** onto another peg | Requests that move |
| **Click a peg, then another peg** | Requests that move. Clicking the same peg again cancels |
| **A → B … C → B** (2 rows × 3, one column per source peg) | Requests that move (keyboard-friendly) |
| **Hint** | Advice for the stored state. Highlights the suggested button and target peg, and never moves a disc |
| **Developer tools** (collapsed) | Shows the stored pegs and the **Fail next save** training hook (the next move returns 500 `SAVE_FAILED`, for request-ID tracing; needs `TRAINING_FAILURES=1`, which `run.py` sets) |
| Page reload | Reloads the last session from the server (only its ID is kept in `localStorage` key `hanoi.sessionId`) |

Every control only **requests** a move. The disc slides in an arc to its new peg after the server confirms it.
A rejected move shakes (or, if dragged, slides back) and the reason is shown. Move and Hint buttons are disabled
once the game is won or lost, and the animation is skipped when the OS asks for reduced motion.

The winning line is A→C, A→B, C→B, A→C, B→A, B→C, A→C.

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
| Unknown session ID | 404 | `NOT_FOUND` |
| Injected after-write failure | 500 | `SAVE_FAILED` |
| Hint server down | 503 | `HINT_UNAVAILABLE` |

Every error body is `{ code, message, requestId }`, and the same ID is in the `X-Request-Id` header. A
rejected action never changes the stored state.

## 4. Startup and tests

One-time setup per terminal:

```bash
export W5_PACKAGE="<course folder>/Week 5/Assests/integrated-release"   # note: "Assests"
python3() { python "$@"; }        # only if python3 is the Microsoft Store stub (exit 49)
# .NET SDK 10 must be on PATH. If it was installed per-user:
export PATH="$USERPROFILE/.dotnet:$PATH" DOTNET_ROOT="$USERPROFILE/.dotnet"
(cd project && npm install && npx playwright install chromium)   # TypeScript + browser tests
```

| What | Command | Expected |
|---|---|---|
| Play | `python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/serve --hint-mode success`, then open http://127.0.0.1:5055/ | `Open http://127.0.0.1:5055/ …` |
| HTTP integration tests (supplied runner) | `python3 "$W5_PACKAGE/run.py" test --source project --workspace <new>` | `PASS run.py test`, exit 0 |
| C# rule parity (xUnit) | `cd project && dotnet test Rules.Tests/Rules.Tests.csproj -c Release` | `Passed: 14`, exit 0 |
| JS rule parity | `cd project && npm run test:rules` | `pass 16`, exit 0 |
| Full rehearsal (HTTP + hint + browser + restart) | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` | `PASS Hanoi rehearsal`, exit 0 |
| Gap and mouse-control browser tests on a fresh stack | `python project/tools/hanoi.py browser-test --workspace <new> browser-tests/completed-game.mjs browser-tests/illegal-move.mjs browser-tests/reload-session.mjs browser-tests/mouse-controls.mjs` | `PASS browser tests`, exit 0 |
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
| `success` | First move of the shortest solution (breadth-first search over the 27 layouts), validated | `model` |
| `validation` | The model answers the impossible A→D, fails the gate, and the fallback is used | `fallback` |
| `timeout` | The model answers after the 400 ms deadline, and the fallback is used | `fallback` |

- **Fallback:** the first permitted move in the order A-B, A-C, B-A, B-C, C-A, C-B, or `null` if there is none.
- **Gate:** the move must be permitted, and the explanation must be 1–160 characters. Usefulness is a human
  judgement and is not checked.
- **Limitations:** no live model. The fallback is legal but not always the best move (from the start it says
  A→B, while the shortest first move is A→C). After a finished game the hint is `null` with `source: fallback`.
- **Release deployments:** these use the mode in `configuration/apps/academy-w5/deployment.yaml` (`timeout`), so
  their hints are fallbacks.

## 6. Identities (last release, 2026-12-01)

| Item | Value |
|---|---|
| Repository commits | adapter `e704482`; gaps `6fe0831`, `69b15ae`, `91c63f7` |
| Release source commit (known-good) | `ed8f45e5907419afad02c15e444870dddc20abcc` (= adapter) |
| Known-good image / ID | `local-archive/academy-w5-api:known-good-ed8f45e59074` / `sha256:e1973eb5edcb9d936feb56a2cd571c998e6380a2edba9d27ca61fe96f3409423` |
| Release source commit (candidate) | `2fc5cb04e587b2bf7548e6e61e54531be6f5818b` (= gaps 1–3; label `candidate`) |
| Candidate image / ID | `local-archive/academy-w5-api:candidate-2fc5cb04e587` / `sha256:772b23c5a9dd178ca5e6f9a2f9880ddc277a2d65c5745f71b9c5d200fb45f332` |
| Final configuration revision | `31b66b048b867de346e38ae674c818689de6b673` (selects the candidate) |
| Runtime image ID (final sync) | `sha256:772b23c5…` (`ready True`, health release `candidate`) |

These are **local-archive** images under a **LOCAL RECONCILE** (no Podman on the build machine). With Podman, the
same commands produce real container images.

## 7. Retained directory and reset semantics

- `serve`: `<workspace>/data/game.db` (plus `-wal`/`-shm`). Repeat the **same** serve command to keep sessions.
  A different workspace path gives a fresh database, which looks like "my session vanished".
- Release: `.tmp/release/retained-data/game.db`. Kept by every `sync` (Recreate) and by `release.py stop`.
- **Reset = New game.** It creates a new session ID, and old sessions remain loadable. **Never delete storage to
  reset**: that destroys every player's sessions and is not a recovery step.

## 8. Migration assumptions

- The schema is unchanged from the supplied release: one `Sessions` table (`SessionId`, `BoardId`, `StateJson`),
  migration `20261010222958_InitialSessions` only. The Hanoi state lives inside `StateJson`, so **no new
  migration** was needed.
- Migration is explicit: `dotnet Api.dll --migrate` (run by `run.py` and by the release init step). A fresh
  database prints `Applied migrations: …`, and an existing one prints `No pending migrations`.
- An image restore does **not** roll back data. Both release images store the same Hanoi state shape, so the
  known-good image reads candidate sessions. **Do not restore the original treasure-hunt image over a Hanoi
  database**: its state shape is different.

## 9. Restore commands

```bash
export W5_GOOD='local-archive/academy-w5-api:known-good-ed8f45e59074'
python3 "$W5_PACKAGE/release.py" select --workspace .tmp/release --image "$W5_GOOD"
python3 "$W5_PACKAGE/release.py" sync   --workspace .tmp/release      # built-in treasure check FAILs: expected
python  project/tools/hanoi.py release-check --workspace .tmp/release # must PASS, incl. "prior session … equals the retained envelope"
python3 "$W5_PACKAGE/release.py" stop   --workspace .tmp/release      # when finished; storage is kept
```

`select` only accepts an image with a passing `result.json` in that workspace. Copy the exact value, and never
hand-write a success record.

## 10. Request-ID diagnosis

1. The browser error shows `CODE: message (request req-…)`. The same ID is in the response header `X-Request-Id`.
2. `grep req-… <workspace>/api.log` shows the structured lines, for example `Save failed for req-…` and
   `Game action req-… completed 500 rejected <traceId>`.
3. Action spans: `grep req-… <workspace>/action-spans.jsonl` gives status, outcome and traceId.
4. Grafana: `python project/tools/hanoi.py telemetry --workspace <new>` prints the dashboard URL filtered by
   request ID when Podman is available. **Without Podman it uses a labelled local mock, not Grafana.**
5. Always finish with `GET /api/sessions/{id}`. After a 4xx/5xx the stored state must be unchanged.

## 11. Limitations and follow-up owners

| Limitation | Follow-up | Owner |
|---|---|---|
| Hanoi instead of the reference game needs facilitator approval; the supplied gates are treasure-hunt only | Get the decision recorded in the project plan; ask whether the facilitator can provide Hanoi gates | learner-01 / facilitator |
| No Podman: local-archive images, LOCAL RECONCILE, mock instead of Grafana | Rerun `pipeline`, `sync` and `telemetry` on a Podman machine and record the real Grafana view | learner-01 |
| The rejection explanation is computed in the browser from the last confirmed state | Optionally add a `detail` field to the API error (keep the 409 line that `peer-change.py` expects) | learner-01 |
| A hint after a finished game reports `source: fallback` | Return a distinct source (for example `none`) and test it | learner-01 |
| Human hint-usefulness judgements and the peer review are not done yet | See the evidence index | learner-01 + peer |

Excluded on purpose: credentials, kubeconfig and private environment records (none are used).
