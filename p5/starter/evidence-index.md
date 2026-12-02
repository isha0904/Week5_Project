# P5 evidence index: Tower of Hanoi

Label every supplied or offline trace as analysis; it cannot replace runtime evidence.

Evidence files are in [`../../evidence/`](../../evidence/). All runs were on 2026-12-01 on one Windows machine
(Git Bash, .NET SDK 10.0.404, Node 22.23.4, Python 3.14). Paths below are relative to `Week5_Project/`.

**Labels used in this index**

- **SUPPLIED**: an unchanged course command (`run.py test`, `run.py serve`, `release.py init|pipeline|select|sync|check|stop`).
- **SELF-AUTHORED**: `project/tools/hanoi.py` and `project/browser-tests/*`. They reuse the supplied run.py Stack,
  HTTP runner, collector and release records, and replace only the treasure-hunt assertions. They are not
  supplied gates.
- **LOCAL**: Podman is not installed, so release images are `local-archive` tars (labelled by `release.py`, not
  container images), sync is `LOCAL RECONCILE (not Argo CD)`, and the telemetry data source is the
  **local mock, not Grafana**.

| # | Acceptance criterion | Exact command(s) | Exit | Sample response / key lines | Evidence path | Limitations |
|---|---|---|---|---|---|---|
| 1 | Playable browser flow: the 7-move line wins with score 15; UI and GET agree | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` (runs `browser-tests/hanoi-rehearse.mjs` in Chromium) | 0 | `ok browser: 7-move line: won with score 15, all discs on C` · `ok browser: subsequent GET agrees: won, score 15` · `ok browser: Load session shows the same confirmed state` | `evidence/03-hanoi-rehearse-success.txt` | SELF-AUTHORED browser check. The supplied rehearse plays the treasure hunt and FAILs for Hanoi (`evidence/02-supplied-rehearse-fails-for-hanoi.txt`) |
| 2 | Malformed, illegal and after-completion actions rejected; status/code/requestId; unchanged GET; own test | `bash`/`curl` against `run.py serve` (commands in the file); `python3 "$W5_PACKAGE/run.py" test --source project --workspace <new>`; `python project/tools/hanoi.py browser-test --workspace <new> browser-tests/completed-game.mjs browser-tests/illegal-move.mjs` | 0 / 0 / 0 | Raw `{` → `400 INVALID_REQUEST req-564cef0993af` · A→C onto disc 1 → `409 ILLEGAL_ACTION req-4770e135fc5a` · B→A empty → `409 ILLEGAL_ACTION req-eb0a71186533` · after win → `409 GAME_COMPLETE req-584a6888c184`. The next GET is identical each time | `evidence/07-api-samples.txt`, `01-adapter-run-py-test.txt`, `gap1-after.txt`, `gap2-after.txt` | Own tests: the `Tests/Program.cs` Hanoi assertions (accepted, rejected, SAVE_FAILED, completed-game) and the three gap browser tests |
| 3 | Stop/restart with retained database; original ID; every field; explicit migration; New game vs deleting storage | `python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/serve-retained --hint-mode success --port 5065`: 3 moves, stop the process tree, **the same command again**, GET the original ID | 0 | First run `Applied migrations: 20261010222958_InitialSessions`; second run `No pending migrations` · `Reusing retained database` · `PASS retained restart: every field equal` (sessionId, boardId, id, pegs `A[3] B[2,1] C[]`, movesRemaining 7, score 0, status playing). New game → new ID; original still stored | `evidence/04-serve-retained-restart.txt` | Stopped with `taskkill /T` on the serve process tree (the scripted equivalent of Ctrl+C). Also shown inside every rehearse (`restart: GET … equals the last confirmed state`) |
| 4 | Hint success + validation + timeout fallback; authoritative state; no mutation; three human judgements | `python project/tools/hanoi.py rehearse --workspace <new> --hint-mode success` / `validation` / `timeout` (new workspace each) | 0 / 0 / 0 | success: `source model`, A→B, *"Simulated model: move disc 2 from A to B; shortest route, 6 moves to solve."* · validation and timeout: `source fallback`, A→B, *"Fallback (…): A->B is the first permitted move …"*. A forged start state in the body is ignored (`A->B (forged start would give A->C)`). `hint did not change stored state` | `evidence/03-hanoi-rehearse-*.txt`, `07-api-samples.txt` | Simulated model only (no live model). Three human usefulness judgements: **to be recorded by the learner, see below**. A hint after completion returns `hint: null, source: fallback` (no permitted move) |
| 5 | Failed action requestId through the .NET log and data source; response and stored state | `python project/tools/hanoi.py telemetry --workspace <new> --no-wait` | 0 | A→B with `X-Training-Failure: after-write` → `500 SAVE_FAILED`, `requestId req-847eacca7dcf`. `api.log`: `Save failed for req-847eacca7dcf …` and `Game action req-847eacca7dcf completed 500 rejected ab58a1f8…`. Span record: status 500, outcome rejected, traceId. GET still `A[3,2] B[] C[1]`, 9 moves | `evidence/05-telemetry-request-id.txt` | **LOCAL MOCK data source, NOT Grafana/Loki evidence** (Podman not installed). On a machine with Podman, the same command queries the provisioned Grafana datasource |
| 6 | Review, source commit, pipeline/image identity, configuration revision, ready Service action; restore known-good | `release.py init`, then copy the source and commit; `release.py pipeline` ×2; `release.py select` / `sync` ×4; `python project/tools/hanoi.py release-check --workspace .tmp/release` after each sync; `release.py stop` | pipeline 0 / 0; sync 1 (built-in treasure check); hanoi release-check 0 ×4 | Known-good: source `ed8f45e` → `local-archive/academy-w5-api:known-good-ed8f45e59074`, `sha256:e1973eb5…`. Candidate: source `2fc5cb0` → `…:candidate-2fc5cb04e587`, `sha256:772b23c5…`. Config revisions `c9121d8` (KG) → `9dc636c` (cand) → `bb0003e` (restore KG) → `31b66b0` (final cand). `ready True` each time; `prior session 95ea45a5… equals the retained envelope` after every switch | `evidence/06-release-pipeline-sync-restore.txt`, `06-result-known-good.json`, `06-result-candidate.json`, `06-deployment-final.json` | LOCAL RECONCILE, local-archive images. The supplied functional check inside `sync` FAILs (it sends East); the SELF-AUTHORED Hanoi check PASSes. **Independent review: to be done by a peer, see below** |
| 7 | This index, limitations and revisit plan | n/a | n/a | This file | `p5/starter/evidence-index.md` | Revisit plan below must be written by the learner |

## Gap evidence (failing before → passing after)

| Gap | Test | Before (adapter `e704482`) | After |
|---|---|---|---|
| 1 Completion | `browser-tests/completed-game.mjs` | 6 FAIL: no banner, buttons enabled (`evidence/gap1-before.txt`) | PASS, commit `6fe0831` (`evidence/gap1-after.txt`) |
| 2 Plain-language rejection | `browser-tests/illegal-move.mjs` | 2 FAIL: only `Move rejected…` (`evidence/gap2-before.txt`) | PASS, commit `69b15ae` (`evidence/gap2-after.txt`) |
| 3 Reload recovery | `browser-tests/reload-session.mjs` | 6 FAIL: after reload the page shows `-` (`evidence/gap3-before.txt`) | PASS, commit `91c63f7` (`evidence/gap3-after.txt`) |

## Three human usefulness judgements (criterion 4): learner to complete

Record each separately from the runtime gates (the gates only check shape and legality). Use the hint texts above.

| # | State | Hint shown | Useful? (yes/partly/no) | Why (your words) |
|---|---|---|---|---|
| 1 | `A[3,2] B[] C[1]`, mode success | A→B, "move disc 2 from A to B; shortest route, 6 moves to solve." | | |
| 2 | `A[3,2] B[] C[1]`, mode validation | A→B, "Fallback (simulated model answer failed validation): A->B is the first permitted move …" | | |
| 3 | `A[3,2,1] B[] C[]`, mode timeout (try it in the browser) | Fallback A→B. Note the shortest first move is A→C | | |

## Independent review (criterion 6): peer to complete

Review note (W5.08 style). If the review is simulated, label it so.

- Reviewer: ______ · Diff reviewed: `git diff e704482 91c63f7 -- project/web project/Api/wwwroot` (gaps 1–3)
- Trigger / changed behaviour / exact correction / check that proves it / decision: ______

## Final release choice after recovery

**Image `local-archive/academy-w5-api:candidate-2fc5cb04e587` (imageId `sha256:772b23c5a9dd178ca5e6f9a2f9880ddc277a2d65c5745f71b9c5d200fb45f332`),
configuration revision `31b66b048b867de346e38ae674c818689de6b673`.** The known-good restore was rehearsed (revision
`bb0003e`). The candidate was then re-selected because it passed the pipeline and the Hanoi functional check with
the retained session intact. The local runtime was then stopped with `release.py stop`; storage is kept in
`.tmp/release/retained-data`.

## Limitations (honest)

- Using Hanoi instead of the reference game still needs **facilitator approval** (see the project plan). Until
  then, the brief says not to claim the game was integrated through the supplied gates.
- The supplied `run.py rehearse`, `run.py telemetry` and `release.py check` assert treasure-hunt results and **fail**
  for Hanoi. They are replaced by SELF-AUTHORED checks that reuse the supplied stack.
- No Podman: local-archive images, LOCAL RECONCILE, and a local mock instead of Grafana.
- The release label was changed to `candidate` in the release workspace copy only. The repository keeps
  `known-good` so the W5.08 `peer-change.py` fixture still applies.
- The browser explains rejections using the state the server confirmed before the move. The server's code and
  requestId remain the authority.
- Work was drafted with an AI assistant (Claude Code). The learner must be able to explain every part.

## Individual revisit plan: learner to complete

______
