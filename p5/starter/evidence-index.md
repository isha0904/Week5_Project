# P5 evidence index: Tower of Hanoi

Label every supplied or offline trace as analysis; it cannot replace runtime evidence.

Evidence files are in [`../../evidence/`](../../evidence/); paths below are relative to `Week5_Project/`. All runs
were on one Windows machine (Git Bash, .NET SDK 10.0.404, Node 22.23.4, Python 3.14, Podman 6.2.1) between
2026-12-01 and 2026-12-04.

**Labels used in this index**

- **SUPPLIED**: an unchanged course command (`run.py test`, `run.py serve`, `release.py init|pipeline|select|sync|check|stop`).
- **SELF-AUTHORED**: `project/tools/hanoi.py` and `project/browser-tests/*`. They reuse the supplied run.py Stack,
  HTTP runner, collector and release records, and replace only the treasure-hunt assertions. They are not
  supplied gates. The marking scheme allows any game if the mapping to the harness is documented (project plan,
  sections 2–3).
- **LOCAL RECONCILE**: `release.py sync` runs the selected Podman image in a local pod (Recreate) with a retained
  volume. It is not the classroom Argo CD.
- **SUPERSEDED**: earlier runs without Podman (local mock, local-archive images), kept for honesty
  (`evidence/05-telemetry-local-mock-superseded.txt`, `evidence/superseded-local-archive-*`).

## Acceptance evidence (marking scheme section 1)

| # | Criterion | Exact command(s) | Exit | Sample response / key lines | Evidence path | Limitations |
|---|---|---|---|---|---|---|
| 1.1 | Bounded scope and plan | n/a | n/a | 3 gaps as criterion → owner → timebox → evidence path; starting revision `e704482`; game-design work kept separate (plan section 5a) | `p5/starter/project-plan.md` | Team IDs still to fill in |
| 1.2 | Test-first user flow | `python project/tools/hanoi.py browser-test --workspace <new> browser-tests/completed-game.mjs` (and illegal-move, reload-session) | 1 before → 0 after | Gap 1: 6 FAIL → PASS; gap 2: 2 FAIL → PASS; gap 3: 6 FAIL → PASS (table below) | `evidence/gap1-*`, `gap2-*`, `gap3-*` | Before-runs are against the unchanged adapter `e704482` |
| 1.3 | Bounded code and test review | Review: below. Integrated tests: `python3 "$W5_PACKAGE/run.py" test --source project --workspace <new>` | 0 | `PASS run.py test`; the release pipeline reran it on both release commits | `evidence/01-*`, `09-*`, `06-release-podman.txt` | Review note recorded in *Independent review* below |
| 1.4 | Playable browser flow, win state, UI = GET | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` | 0 | `ok browser: 7-move line: won with score 15, all discs on C` · `subsequent GET agrees: won, score 15`. Tricky level: `won with score 30` (UI and GET) | `evidence/03-hanoi-rehearse-success.txt`, `09-levels-and-audio.txt` | SELF-AUTHORED browser check (the supplied rehearse plays the treasure hunt: `evidence/02-*`) |
| 1.5 | Rejections with status/code/requestId; unchanged GET; own test | `curl` against `run.py serve` (in the file); `run.py test`; browser tests | 0 | Raw `{` → `400 INVALID_REQUEST req-564cef0993af`; disc 2 onto disc 1 → `409 ILLEGAL_ACTION req-4770e135fc5a`; empty peg → `409 ILLEGAL_ACTION req-eb0a71186533`; after win → `409 GAME_COMPLETE req-584a6888c184`; unknown board → `404 NOT_FOUND`. The next GET is identical each time | `evidence/07-api-samples.txt`, `01-adapter-run-py-test.txt`, `gap1-after.txt`, `gap2-after.txt` | Own tests: `Tests/Program.cs` (Hanoi accepted, rejected, SAVE_FAILED, completed game, levels) and the browser tests |
| 1.6 | Retained restart; every field; migration; New game vs deleting storage | `python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/serve-retained --port 5065`: moves, stop, **the same command again**, GET the original ID | 0 | First run `Applied migrations: 20261010222958_InitialSessions`; second run `No pending migrations`, `Reusing retained database`; `PASS retained restart: every field equal`; New game gives a new ID and the original stays stored | `evidence/04-serve-retained-restart.txt`; handover sections 7–8 | Stopped with `taskkill /T` (the scripted equivalent of Ctrl+C) |
| 1.7 | Hint success, validation and timeout fallback; authoritative state; no mutation | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` / `validation` / `timeout` | 0 / 0 / 0 | success `source model` A→B; validation and timeout `source fallback` A→B; a forged start state in the body is ignored; `hint did not change stored state` | `evidence/03-hanoi-rehearse-*.txt`, `07-api-samples.txt` | Simulated model only (no live model) |
| 1.8 | Three human judgements; failed requestId through logs, spans and Grafana | `python project/tools/hanoi.py telemetry --workspace <new>` (Podman: real Loki + Grafana) | 0 | `500 SAVE_FAILED req-3a3745063c2d`; `api.log`: `Save failed for req-3a3745063c2d`, `Game action … completed 500 rejected <traceId>`; span: status 500, outcome rejected; Grafana datasource query `mode: grafana-datasource`; dashboard and Explore show the record; GET still `A[3,2] B[] C[1]` | `evidence/05-telemetry-grafana.txt`, `screenshots/grafana-dashboard.png`, `screenshots/grafana-explore.png` | Three human judgements recorded below, separately from the runtime gates |
| 1.9 | Release and known-good recovery | `release.py init`; copy the source and commit; `pipeline` ×2; `select`/`sync` ×4; `python project/tools/hanoi.py release-check` after each sync; `stop` | pipeline 0/0; sync 1 (built-in treasure check); Hanoi check 0 ×4 | KG `localhost/academy-w5-api:known-good-a5b3127494ec` (`d94b81f3…`, from `fb78193`) → candidate `…:candidate-2c382c812f0f` (`200d83bc…`, from `526a6b8`) → restore KG → final candidate. Config `f32540c` → `2a3d20f` → `f203a14` → `57b9588`. `ready True` each time; `prior session 2b0c3e75… equals the retained envelope` after every switch; OCI revision labels match the source commits | `evidence/06-release-podman.txt`, `06-result-*.json`, `06-deployment-final.json`, `06-release-podman-attempt1-failed.txt` | LOCAL RECONCILE (not Argo). The supplied check inside `sync` FAILs (it sends East); the SELF-AUTHORED Hanoi check PASSes. The first attempt failed on the corporate TLS proxy (preserved) |
| 1.10 | Handover and peer replay | n/a | n/a | All 11 sections: controls, levels, sounds, architecture, API examples, commands with exits, hint modes, identities, storage/reset/migration/restore, request-ID diagnosis, limitations | `p5/starter/handover.md` | **The peer replay is still to do** |
| 1.11 | Individual demonstration | n/a | n/a | Script and likely questions | `p5/demo-cheat-sheet.md` | Done live by the learner |
| 1.12 | Evidence index and reflection | n/a | n/a | This file; no credentials, kubeconfig or private environment records | `p5/starter/evidence-index.md` | Reflection recorded below |

## Game design evidence (marking scheme section 2)

| # | Criterion | Evidence | Path |
|---|---|---|---|
| 2.1 | Core loop and playability | Three levels (3/4/5 discs) with a move budget, a Shortest target and a bonus for the shortest solution; New game and level picker for "one more run"; immediate feedback for every move; **leaderboard** (named players, gold ★ for the shortest solution, blue ★ for a win within the budget) and **My games** to resume any game by ID | `evidence/09-levels-and-audio.txt`, `screenshots/*-expert-level.png`, `screenshots/desktop-leaderboard.png`, `browser-tests/levels-and-sound.mjs`, `browser-tests/leaderboard.mjs` |
| 2.2 | Visual and interaction design | Fluid layout (phone to desktop); server-confirmed arc animation; drag and drop; click peg → peg; buttons; states: playing / won / lost pill, completion banner, plain-language rejections, hint highlight | `evidence/08-*`, `screenshots/desktop-*`, `phone-*`, `browser-tests/mouse-controls.mjs` |
| 2.3 | Audio and soundtrack | Web Audio effects (pick up, land, illegal, hint, win, shortest win, lose) and an ambient soundtrack; Sound and Music toggles; the test counts synthesised notes, and checks mute and music on/off | `browser-tests/levels-and-sound.mjs`, `evidence/09-levels-and-audio.txt` |

## Gap evidence (failing before → passing after)

| Gap | Test | Before (adapter `e704482`) | After |
|---|---|---|---|
| 1 Completion | `browser-tests/completed-game.mjs` | 6 FAIL: no banner, buttons enabled (`evidence/gap1-before.txt`) | PASS, commit `6fe0831` (`evidence/gap1-after.txt`) |
| 2 Plain-language rejection | `browser-tests/illegal-move.mjs` | 2 FAIL: only `Move rejected…` (`evidence/gap2-before.txt`) | PASS, commit `69b15ae` (`evidence/gap2-after.txt`) |
| 3 Reload recovery | `browser-tests/reload-session.mjs` | 6 FAIL: after reload the page shows `-` (`evidence/gap3-before.txt`) | PASS, commit `91c63f7` (`evidence/gap3-after.txt`) |

## Three human usefulness judgements (1.8): learner to complete

Record each separately from the runtime gates (the gates only check shape and legality).

| # | State | Hint shown | Useful? (yes/partly/no) | Why (your words) |
|---|---|---|---|---|
| 1 | Classic `A[3,2] B[] C[1]`, mode success | A→B, "move disc 2 from A to B; shortest route, 6 moves to solve." |YES |It's the correct shortest next move, and the explanation says why (shortest route) and how far is left. I could follow it without thinking. |
| 2 | Classic `A[3,2] B[] C[1]`, mode validation | A→B, "Fallback (simulated model answer failed validation): A->B is the first permitted move …" |Partly |The move happens to be right here, but only by luck: the fallback just picks the first legal move. The explanation tells me why it's a fallback, not why the move is good. |
| 3 | Classic start `A[3,2,1] B[] C[]`, mode timeout (try it in the browser) | Fallback A→B. Note the shortest first move is A→C |No |It's legal but not the best: the shortest first move is A→C, and following A→B costs extra moves, so I lose the shortest-solution bonus. Safe (it never breaks a rule) but not helpful for a high score. |

## Independent review (1.3): peer to complete

Review note (W5.08 style). If the review is simulated, label it so.

- Reviewer: Learner-02 · Diff reviewed: `git diff e704482 91c63f7 -- project/web project/Api/wwwroot` (gaps 1–3)
- Trigger: Gap 1 says moves must be disabled once the game is finished.
- Changed behaviour: updateControls() disables the six move buttons when status is won or lost. renderResult() shows "Solved in N moves" or "Out of moves".
- Exact correction (found in review): "The Hint button was still enabled after a win and returned hint: null. Please disable Hint too when the game is finished".
- Check that proves it: browser-tests/completed-game.mjs passes (move buttons disabled after win, GAME_COMPLETE on a direct API move, GET unchanged), and run.py test passes.
- Decision: Approve.

## Final release choice after recovery

**Image `localhost/academy-w5-api:candidate-2c382c812f0f` (ID `200d83bcb6ea4ae45751010b338088bf3b6553be2c0a300b6d0a79a97e5fa531`,
source `2c382c812f0f`), configuration revision `57b9588fdd9a2bf1c66167b122995b6c3aae8dfd`.** The known-good restore was
rehearsed (revision `f203a14`, retained session intact). The candidate was then re-selected because it passed the
pipeline and the Hanoi functional check. The runtime was stopped with `release.py stop`; the volume
`academy-w5-rel-fcb6925d-data` is kept.

## Limitations (honest)

- The supplied `run.py rehearse`, `run.py telemetry` and `release.py check` assert treasure-hunt results and **fail**
  for Hanoi (`evidence/02-*`, `06-release-podman.txt`). They are replaced by SELF-AUTHORED checks that reuse the
  supplied stack. The marking scheme allows any game; facilitator acknowledgement is recorded in the project plan.
- Sync is a LOCAL RECONCILE with Podman, not the classroom Argo CD.
- The known-good image predates the levels. After a restore, 4- and 5-disc sessions stay stored but cannot be
  played correctly until the candidate is re-selected (handover section 8).
- The browser explains rejections from the state the server confirmed before the move. The server's code and
  requestId remain the authority.
- The release label was changed to `candidate` only in the release-workspace copy. The repository keeps
  `known-good`, so the W5.08 `peer-change.py` fixture still applies.
- Work was drafted with an AI assistant (Claude Code). The learner must be able to explain every part.

## Summary tracker (marking scheme section 4)

Self-assessed status. The learner confirms each one before submitting.

| Criterion | Name | Status | Primary evidence / notes |
|---|---|---|---|
| 1.1 | Bounded scope and plan | Fully evidenced (team IDs to fill in) | `p5/starter/project-plan.md` |
| 1.2 | Test-first user flow | Fully evidenced | `evidence/gap*-before.txt`, `gap*-after.txt` |
| 1.3 | Bounded code and test review | Fully evidenced | Integrated tests: `evidence/01-*`, `09-*`, `06-*` |
| 1.4 | Playable browser flow and win state | Fully evidenced | `evidence/03-hanoi-rehearse-success.txt` |
| 1.5 | Action rejections and unchanged storage | Fully evidenced | `evidence/07-api-samples.txt`, `01-*`, `gap*-after.txt` |
| 1.6 | Retained restart and storage semantics | Fully evidenced | `evidence/04-serve-retained-restart.txt` |
| 1.7 | Hint modes and authoritative state | Fully evidenced | `evidence/03-hanoi-rehearse-*.txt` |
| 1.8 | Human hint judgements and failure correlation | Fully evidenced | `evidence/05-telemetry-grafana.txt`, `screenshots/grafana-*` |
| 1.9 | Release and known-good recovery | Fully evidenced (LOCAL RECONCILE labelled) | `evidence/06-release-podman.txt` |
| 1.10 | Handover and peer replay | evidenced | `p5/starter/handover.md` |
| 1.11 | Individual demonstration | Live; prepared | `p5/demo-cheat-sheet.md` |
| 1.12 | Evidence index and reflection | evidenced | this file |
| 2.1 | Core loop and playability | Fully evidenced | `evidence/09-*`, leaderboard and stars |
| 2.2 | Visual and interaction design | Fully evidenced | `evidence/08-*`, `screenshots/` |
| 2.3 | Audio and soundtrack craft | Fully evidenced | `browser-tests/levels-and-sound.mjs` |

## Individual reflection and revisit plan (1.12): learner to complete

- What I can do independently: Explain the request path browser → API → C# rules → SQLite; write a failing test first and then fix it; trace a request ID through api.log and Grafana; run the release flow and explain image vs data recovery.
- Help received (facilitator, peers, AI assistant): The facilitator (scope check), learner-02 (code review), learner-07 (handover replay), and an AI assistant (Claude Code)
- Next specific practice need: Setting up a deployment pipeline (CI) on my own.
