# P5 project plan: Tower of Hanoi

Team (synthetic IDs, e.g. `p5-team-a`, `learner-01`): learner-01
Starting source revision (the Hanoi adapter commit): `e704482` (release source `ed8f45e`)   Known-good image (from a passing result.json built on the adapter commit): `local-archive/academy-w5-api:known-good-ed8f45e59074` (`sha256:e1973eb5…`)
Alternative-game adapter available from the facilitator? [ ] yes [x] no: self-built adapter, which the marking scheme allows (below)

**Scope decision.** The P5 marking scheme (Week 5 / 04. Projects / *P5 marking scheme.docx*) is
game-agnostic: *"Learners may design and build any game … If a supplied integration harness or adapter
expects specific contract conventions, document how your game maps to them."* This project therefore uses
**section 3 option 2**. Hanoi maps onto the supplied contract (sections 2–3), and only the treasure-hunt
assertions are replaced by self-authored, labelled checks in `project/tools/hanoi.py`.
- [ ] Facilitator acknowledgement (optional, recommended): confirmed Tower of Hanoi is acceptable (date: 05/12/2026)

---

## 1. The game

Three pegs (A, B, C) and three discs (3 = largest). Move the whole tower from A to C using no more than
10 moves (the shortest solution is 7).

```
 Start                      Goal
   |      |      |            |      |      |
  [1]     |      |            |      |     [1]
 [ 2 ]    |      |            |      |    [ 2 ]
[  3  ]   |      |            |      |   [  3  ]
───A──────B──────C───      ───A──────B──────C───
```

**Rules**, in order:

1. If the game is not `playing`, reject with `GAME_COMPLETE`.
2. If the action is not `{ "type": "move", "from": "A|B|C", "to": "A|B|C" }`, reject with `INVALID_ACTION`.
3. Reject with `ILLEGAL_ACTION` (409) when `from` equals `to` (`SAME_PEG`), when `from` is empty
   (`EMPTY_PEG`), or when a larger disc would go on a smaller one (`LARGER_ON_SMALLER`).
4. Otherwise move the top disc and use up one move.
5. If all discs are on C, the status is `won` and the score is 10, or 15 when solved in the shortest
   7 moves. This is checked before the loss, so a solve on the last move still counts.
6. If no moves are left, the status is `lost`.

**Winning line (7):** A→C, A→B, C→B, A→C, B→A, B→C, A→C.

**Good rejection cases for the demo:**
- A→C, then A→C again: disc 2 would go on disc 1 (`LARGER_ON_SMALLER`).
- B→A at the start: peg B is empty (`EMPTY_PEG`).
- A→A: same peg (`SAME_PEG`).

## 2. Data shapes

```jsonc
// GET /api/boards/reference
{ "id": "reference", "name": "Tower of Hanoi", "pegs": ["A", "B", "C"], "discs": 3,
  "initialMoves": 10, "optimalMoves": 7 }

// session.state
{ "pegs": { "A": [3, 2, 1], "B": [], "C": [] }, "movesRemaining": 10,
  "score": 0, "status": "playing" }

// POST /api/sessions/{id}/actions
{ "type": "move", "from": "A", "to": "C" }

// POST /api/sessions/{id}/hint (keeps the W3.07 "action plus explanation" shape; the action is a Hanoi move)
{ "hint": { "action": { "type": "move", "from": "A", "to": "C" },
            "explanation": "Move disc 1 to C: this keeps the 7-move solution." },
  "source": "model", "requestId": "..." }
```

- Each stack is listed bottom first, so the top disc is the last item.
- The board id stays `"reference"`, and so do the routes. Only the body check in `Routes.Act` changes,
  from `direction` to `from`/`to`.
- Storage needs **no new migration**. The `Sessions` table keeps the whole state as JSON in `StateJson`,
  so only the contents of the JSON change. `InitialSessions` stays the only migration.
- The browser has six buttons (`data-move="A-B"`, `"A-C"`, `"B-A"`, `"B-C"`, `"C-A"`, `"C-B"`). Buttons
  make tests repeatable.
- **Hint simulated model:** a breadth-first search over the 27 possible states. It suggests the first
  step of the shortest solution.
- **Hint fallback:** the first legal move in a fixed order (A→B, A→C, B→A, B→C, C→A, C→B), or `null`
  when there is no legal move.
- **Hint validation gate:** the suggested `from`/`to` must be a permitted move, and the explanation must
  be 1–160 characters.

## 3. Blocker: the supplied checks assume the treasure hunt

You can't edit these, and each one sends `{"type":"move","direction":"east"}` and expects treasure-hunt
results:

| Script | What fails for Hanoi | Evidence it blocks |
|---|---|---|
| `release.py check` (runs inside `sync`) | `East 200, x=1, five moves` and hint direction `east`/`west` | **6**: release, ready Service, restore known-good |
| `run.py rehearse` → `browser/rehearse.mjs` | Clicks `[data-direction=east]`, expects `(1,0)`, plays E/S/S to win | **1**, **4**: browser flow, hint modes |
| `run.py rehearse` hint checks | Expects the hint direction `east` from stored (1,0) | **4** |
| `run.py telemetry` | Sends East and checks the stored position is (1,0) after the failed save | **5**: requestId correlation |
| `run.py test` | Only runs your `Tests/Program.cs`, so it **works** | |

**Options (the facilitator decides; record it at the top):**

1. **The facilitator supplies a Hanoi adapter**, with versions of `release.py` and `run.py` checks that
   know about Hanoi. This is the only route where evidence item 6 counts as a real deployment.
2. **You write your own checks** (`tools/hanoi-rehearse.mjs`, `tools/hanoi-check.py`) and label every
   result "self-authored check, not the supplied gate". `release.py sync` will still report its built-in
   check as FAIL. The brief says a failed setup doesn't count as a deployment, so item 6 would be unmet.
   Only take this route with the facilitator's written agreement.
3. **Neither is agreed:** use the treasure hunt for P5 and keep Hanoi as a separate C#/TS library with
   its fixtures (the brief's fallback). Don't claim it was integrated.

Two lines must stay **exactly as they are** whichever option you pick, because `peer-change.py`
(the W5.08 review fixture) looks for them:
- `Api/Routes.cs`: `if (!result.Accepted) return Error(context, 409, result.Reason!, "Move rejected; confirmed state is unchanged.");`
- `Api/Program.cs`: `const string Release = "known-good";`

## 4. Adapter work (before the 3 gaps)

| File | Change |
|---|---|
| `Rules/Models.cs` | `Board` with `Pegs`, `Discs`, `InitialMoves`, `OptimalMoves`; `GameState` with `Pegs` (A/B/C stacks), `MovesRemaining`, `Score`, `Status`; `MoveAction(Type, From, To)` |
| `Rules/Rules.cs` | `InitialState` and `EvaluateMove` following the rules above. Inputs are never changed, and stacks are copied. No HTTP code |
| `Api/Contracts.cs` | `ReferenceBoard` with Hanoi values. `GameRules` maps `EMPTY_PEG`, `LARGER_ON_SMALLER` and `SAME_PEG` to `ILLEGAL_ACTION` |
| `Api/Routes.cs` | The body check in `Act` (`from`/`to` must be A, B or C), and the error message. `stateVersion` = `InitialMoves - MovesRemaining` |
| `fixtures/F01…F11.json` + `board-reference.json` | 13 Hanoi fixtures (below). `FixtureParityTests` checks there are exactly 13 |
| `Rules.Tests/FixtureParityTests.cs` | Read `MoveAction` with `from`/`to` |
| `hint-server/treasure-rules.mjs` → `hanoi-rules.mjs` | A JS copy of the C# rules. It must agree with the same 13 fixtures |
| `hint-server/server.mjs` | Keep the file name, because the scripts start this file. Breadth-first-search model, `from`/`to` validation gate, Hanoi fallback order. The `success`, `validation` and `timeout` modes stay |
| `web/src/app.ts`, `web/src/client.ts` → `Api/wwwroot/*.js` | Draw the pegs, six move buttons, state panel, and hint text as `from → to`. Keep the busy/error/confirmed-state structure |
| `Api/wwwroot/index.html`, `styles.css` | Title, peg layout, move buttons |
| `Tests/Program.cs` | Hanoi create (equals F01), accepted move, and rejection assertions. Keep the `TRAINING_FAILURES` `SAVE_FAILED` block, but have it send a Hanoi move |
| `tools/*` | Only for option 2: your own replacements for the blocked checks |

**TypeScript:** the supplied browser code is plain JS. Write it in `web/src/*.ts` with `"strict": true`
and ES2022 modules, and compile with `npx tsc -p web` into `Api/wwwroot/`. **Commit the compiled
`.js`**, because the release pipeline only runs `dotnet publish` and never runs `tsc`. Keep
`hint-server/server.mjs` as JS so `node server.mjs` still works locally and in the container.

**Fixture set (13):**

| Id | Case | Expected |
|---|---|---|
| F01 | Initial state | `A:[3,2,1]`, 10 moves, score 0, `playing` |
| F02 | A→C from start | accepted, `A:[3,2] C:[1]`, 9 moves |
| F03 | A→B from start | accepted, `A:[3,2] B:[1]`, 9 moves |
| F04 | B→A from start | rejected `EMPTY_PEG`, state unchanged |
| F05 | A→A | rejected `SAME_PEG`, state unchanged |
| F06 | A→C when C has disc 1 and A's top is disc 2 | rejected `LARGER_ON_SMALLER`, state unchanged |
| F07 | Solving move with 1 move left | accepted, `won`, 0 moves (win checked before loss) |
| F08 | Last move without solving | accepted, `lost`, 0 moves |
| F09A | Any move after `won` | rejected `GAME_COMPLETE` |
| F09B | Any move after `lost` | rejected `GAME_COMPLETE` |
| F10A | Peg `D` | rejected `INVALID_ACTION` |
| F10B | Missing `to` | rejected `INVALID_ACTION` |
| F11 | Last move of the 7-move line (B→A, B→C done; A→C) | accepted, `won`, score 15, 3 moves left |

**Starting revision and known-good image:** commit the adapter, then run `release.py pipeline` on it.
That image is the known-good one. Don't use the unchanged treasure-hunt image as known-good. Its
sessions have a different state shape, so restoring it over a database of Hanoi sessions would fail the
"prior session equals retained" check. Use a fresh release workspace that has only ever held Hanoi
sessions.

---

## 5. Agreed gaps (at most three)

| # | Criterion (observable) | Owner | Timebox | Evidence path | Failing/incomplete observation BEFORE (command + output) |
|---|---|---|---|---|---|
| 1 | **Completion:** after the 7-move line the page shows "Solved in 7 moves (shortest!): score 15". All six move buttons are disabled. A direct API move after that returns `409 GAME_COMPLETE`, and the next GET is unchanged | learner-01 | 90 min (Thu 30–120) | `browser-tests/completed-game.mjs`, `evidence/gap1-before.txt`, `evidence/gap1-after.txt` | `FAIL browser: completion banner visible`, `FAIL browser: move buttons disabled after win`, exit 1 |
| 2 | **Plain-language rejection:** an illegal move shows "Disc 2 can't go on disc 1" or "Peg B is empty", plus the code and requestId. The pegs on screen and the next GET are unchanged | learner-01 | 60 min (Fri 0–60) | `browser-tests/illegal-move.mjs`, `evidence/gap2-*.txt` | `FAIL browser: error explains which disc`. The page shows only `ILLEGAL_ACTION: Move rejected…` |
| 3 | **Reload recovery:** after a page reload, the session ID saved in `localStorage` (the ID only, never the state) is loaded again with a GET, and every field matches the stored state | learner-01 | 30 min (Fri 60–90) | `browser-tests/reload-session.mjs`, `evidence/gap3-*.txt` | `FAIL browser: after reload, pegs match stored state` (the page shows `-`) |

At least one gap is a user-visible completion/error/reload improvement with a meaningful automated
acceptance test. Exact command of that test and its expected failure before implementation:

```
# terminal 1
python3 "$W5_PACKAGE/run.py" serve --source "$W5_ATTEMPT/project" --workspace "$W5_ATTEMPT/project-retained" --hint-mode success
# terminal 2 (from the project folder)
W5_BROWSER_DIR="$W5_PACKAGE/browser" node browser-tests/completed-game.mjs http://127.0.0.1:5055
# expected BEFORE: FAIL browser: completion banner visible
#                  FAIL browser: move buttons disabled after win
#                  exit 1
```

## 5a. Game design work (marking scheme section 2, separate from the three gaps)

These are not engineering gaps. They are player-experience work assessed under marking criteria 2.1–2.3,
kept inside the same architecture (no new database, provider or platform).

| Item | Criterion | What | Evidence |
|---|---|---|---|
| Responsive UI, smooth server-confirmed disc animation, drag and drop, click peg → peg | 2.2 | Fluid layout from phone to desktop; a rejected move shakes or slides back with a plain-language reason | `evidence/08-*`, `screenshots/desktop-*`, `phone-*`; `browser-tests/mouse-controls.mjs` |
| Difficulty levels: Classic 3, Tricky 4, Expert 5 discs | 2.1 | `GET /api/boards`; sessions use their own board; Shortest target and bonus for replay motivation | `evidence/09-levels-and-audio.txt`; `Rules.Tests/LevelTests.cs`; `browser-tests/levels-and-sound.mjs` |
| Synthesised sound effects and an optional soundtrack | 2.3 | Web Audio: pick up, land, illegal, hint, win, lose; ambient pentatonic loop; Sound and Music toggles | `browser-tests/levels-and-sound.mjs` (counts synthesised notes) |
| Player names, leaderboard with gold/blue stars, My games | 2.1, 2.2 | Optional name per game (a label, not an account: no authentication, still single-player); leaderboard ranked by total score; gold ★ = shortest solution, blue ★ = within the budget; resume any game by ID. Stored inside `StateJson`, so no schema change | `browser-tests/leaderboard.mjs`, HTTP checks in `Tests/Program.cs`, rehearse restart check, `screenshots/desktop-leaderboard.png` |

## 6. Acceptance evidence for Hanoi

How each of the 7 evidence items is shown with this game:

| # | Evidence | Hanoi version |
|---|---|---|
| 1 | Playable browser flow; UI and GET agree | 7-move line → `won`, score 15, `C:[3,2,1]`; independent GET agrees |
| 2 | Malformed, illegal and after-completion rejections; your own test | Raw `{` → 400 `INVALID_REQUEST`; A→C, A→C → 409 `ILLEGAL_ACTION`; move after win → 409 `GAME_COMPLETE`; each with requestId and an unchanged GET; gaps 1–2 tests |
| 3 | Restart with database kept | Make 3 moves, stop and restart `serve`, load the same ID: every field matches; migration line `No pending migrations`; New game ≠ deleting storage |
| 4 | Hint success, validation and timeout fallback | From `A:[3,2] C:[1]` the model says A→B (shortest); `validation` and `timeout` give the fallback (first legal move in the fixed order); GET unchanged after each; 3 human usefulness judgements recorded separately |
| 5 | Failed action requestId correlation | Tick "Fail next save" and send A→C → 500 `SAVE_FAILED`; follow the requestId through `api.log`, spans and Grafana; GET shows the move was not saved |
| 6 | Release and restore | Depends on the section 3 option. Known-good (adapter) → candidate (gaps) → sync → restore known-good → check; database kept |
| 7 | Evidence index | `starter/evidence-index.md`, with self-written checks labelled if option 2 is used |

## 7. Individual contributions

| Learner | Owned code/test/review contribution | Supplied code it builds on | Help received |
|---|---|---|---|
| learner-01 | Hanoi adapter (rules, fixtures, hint rules, TS browser); gaps 1–3 and their tests; self-authored checks `tools/hanoi.py`; review decision: ______ | Supplied routes, storage, migration, hint server structure, run/release scripts | Plan, adapter, checks, gaps and documents drafted with Claude Code (AI assistant), so be ready to explain every part; facilitator: ______ |

## 8. Milestone log (540 minutes)

| Milestone | Planned end | What it means for Hanoi | Actual | Output path | Renegotiated? |
|---|---|---|---|---|---|
| Adapter green and facilitator decision recorded | Before Thu | `run.py test` passes on the Hanoi source; option 1/2/3 recorded at the top. Estimate 5–6 h (7–8 h with your own checks) | Adapter green 2026-12-01 (`e704482`); option 2 checks built (`tools/hanoi.py`). **Facilitator decision still to record** | `evidence/01-*`, `02-*` | |
| Scope from rehearsal | Thu 30 | Section 5 agreed, starting revision recorded | Done | this file | |
| Complete one user flow | Thu 120 | Gap 1: failing run, implement, passing run | Done (`6fe0831`) | `evidence/gap1-*` | |
| Integrate and review | Thu 180 | Swap diffs with a peer or run a labelled simulated review; `run.py test` in a new workspace | Tests done; **peer review still to do** | `evidence/06-*` (pipeline runs `run.py test`) | |
| Close remaining agreed gaps | Fri 90 | Gaps 2 and 3; rejection evidence; hint modes using the facilitator's or your own Hanoi rehearse | Done (`69b15ae`, `91c63f7`); hint modes PASS | `evidence/gap2-*`, `gap3-*`, `03-*`, `07-*` | |
| Diagnose and rehearse recovery | Fri 150 | "Fail next save" requestId through the logs and Grafana; retained restart | Done: `req-3a3745063c2d` through **real Loki + Grafana** (Podman; dashboard and Explore screenshots); serve restart PASS | `evidence/04-*`, `05-telemetry-grafana.txt`, `screenshots/grafana-*` | The first run used the local mock (kept as superseded) |
| Release through prepared workflow | Fri 210 | Known-good → candidate → restore | Done on **Podman images** (LOCAL RECONCILE, not Argo): KG `fb78193` → candidate `526a6b8` → restore KG → final candidate. The first Podman attempt failed (corporate TLS proxy) and is preserved | `evidence/06-*` | Supplied check → Hanoi check |
| Handover and peer replay | Fri 270 | `handover.md` with the Hanoi API examples; a peer replays it | Handover written; **peer replay still to do** | `p5/starter/handover.md` | |
| Demonstrate individually | Fri 330 | Play part of the 7-move line, show a rejection, trace it to unchanged storage | | | |
| Repair blockers and reflect | Fri 360 | Evidence index, limitations, revisit plan | | | |

## 9. Risks

| Risk | Mitigation |
|---|---|
| Release evidence (item 6) can't be shown with the supplied checks | Get facilitator agreement in writing before starting. Otherwise use option 3 |
| Bigger adapter: new action shape all the way through routes, hint gate and UI | Timebox it. If it's not green by Thu 0–30, use the treasure hunt |
| JS and C# rules drift apart | Both run the same 13 fixtures. Add a `node --test` check that runs them against `hanoi-rules.mjs` |
| Compiled JS is out of date when the image is built | Run `npx tsc -p web` and `git diff --exit-code Api/wwwroot` before every release commit |
| A change to the two `peer-change.py` lines breaks the W5.08 review fixture | Leave those lines exactly as they are (section 3) |
