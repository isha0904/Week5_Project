# P5 demo cheat sheet (marking 1.11: solo, no partner narrating)

About 10 minutes. Do each step yourself and say what you see. If something breaks, **keep the error on
screen**, name the unmet criterion, and show diagnosis and known-good recovery. That counts; claiming a pass
from code does not.

## 0. Before the demo (5 min)

```bash
cd ~/BP/Projects_SWEA/Week5_Project
export PATH="$USERPROFILE/.dotnet:$LOCALAPPDATA/Programs/Podman:$PATH" DOTNET_ROOT="$USERPROFILE/.dotnet"
export W5_PACKAGE="$HOME/BP/Early Careers Software Engineering (SWE) Programme-2026 - SWE programme - Documents/Week 5/Assests/integrated-release"
podman machine start            # only if you will show Grafana or the release
python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/demo --hint-mode success
```

Open http://127.0.0.1:5055/ and press Ctrl+F5. Have these open in VS Code: `project/Rules/Rules.cs`,
`project/Api/Routes.cs`, `project/web/src/app.ts`, `project/browser-tests/completed-game.mjs`, `evidence/gap1-before.txt`.

## 1. Playthrough (1.4): part of the game yourself

1. Type your name in **Your name**, then **New game** (Classic). Say: *"The browser only sends `{type, from, to}`. The .NET API runs the C# rules and saves to SQLite."*
2. Drag disc 1 to C, then A→B, C→B, A→C, B→A, B→C, A→C.
3. Point at **"Solved in 7 moves (shortest!): score 15. ★ Gold star for <you>!"**, the greyed moves, and Status **won**.
4. Show the **Leaderboard**: your row (highlighted) gained a gold star. Say: *"Gold = shortest solution, blue = won
   within the move budget. The ranking is calculated on the server from the stored games."*
5. Open Developer tools: the stored pegs read `A[] B[] C[3,2,1]`, which matches the server's GET.
6. Reload the page: the game and your name come back. In **My games**, press **Resume** on another game.

## 2. Your owned change and its expected failure (1.2)

- Show `browser-tests/completed-game.mjs`, then `evidence/gap1-before.txt`. *"Before the fix, 6 checks FAILED: no
  completion banner, buttons still enabled. I wrote the test first and ran it against the unchanged adapter."*
- Show the fix in `web/src/app.ts` (`completionText`, `renderResult`, `updateControls`), then `evidence/gap1-after.txt` (PASS).
- The other gaps follow the same pattern: gap 2 `illegal-move.mjs` (2 FAIL → PASS), gap 3 `reload-session.mjs` (6 FAIL → PASS).

## 3. Trace a rejected request to unchanged storage (1.5)

1. **New game**, then A→C, then A→C again. The page says *"ILLEGAL_ACTION: Disc 2 can't go on disc 1 … (request req-…)"*.
2. Say: *"The server answered 409 `ILLEGAL_ACTION` with this requestId. The rule is in `Rules.EvaluateMove`
   (`LARGER_ON_SMALLER`), mapped to the code in `GameRules.Apply`, returned by the 409 line in `Routes.Act`.
   Nothing was saved, because the store is only called after an accepted move."*
3. Prove it with an independent GET (second terminal):
   `curl -s http://127.0.0.1:5055/api/sessions/<Game ID>` shows pegs `A[3,2] C[1]` and movesRemaining 9, unchanged.
4. Optional: tick **Fail next save**, move, and you get 500 `SAVE_FAILED`. Then
   `grep <req-id> .tmp/demo/api.log` shows `Save failed for req-…`. The transaction was not committed, and the GET is unchanged.

## 4. Authoritative hint state (1.7)

- Press **Hint**. *"The browser sends `{}`. `Routes.Hint` loads the **stored** session and sends that board and
  state to the hint server. Anything in the request body is ignored (the rehearse test forges a start state:
  the answer is still A→B for the stored state). The simulated model's answer must pass the gate (a permitted move,
  explanation of 1–160 characters), otherwise it falls back (validation or timeout modes). A hint never saves anything."*

## 5. Image recovery vs database recovery (1.9)

*"An **image** restore (`release.py select` known-good, then `sync`) changes the code that runs. The **database**
lives on a retained volume and is kept, and the check proves the same prior session is still there. Restoring the
image does **not** roll back data. That matters: the known-good image predates the difficulty levels, so a 4- or
5-disc session saved by the candidate would not play correctly on the known-good image. Data recovery would need a
backup of `game.db`. **Never delete storage to reset; New game creates a new session.**"*

Show `evidence/06-*` (the Podman run): known-good → candidate → restore known-good → final candidate, with the
`prior session … equals the retained envelope` line after each sync.

## 6. Your review decision (1.3)

Read your own review note from the evidence index (trigger, changed behaviour, correction, proving check, decision).

## Likely questions

| Question | Short answer |
|---|---|
| Why do the supplied rehearse/check scripts fail? | They assert treasure-hunt results (they send East). The marking scheme allows any game, so I documented how Hanoi maps to the harness and replaced only the game assertions in `tools/hanoi.py`, labelled SELF-AUTHORED. |
| Where is the state stored? | SQLite: `<workspace>/data/game.db` (release: the retained volume). One `Sessions` row per game, with the whole state in `StateJson`. The browser keeps only the ID. |
| What does the migration do? | `Api.dll --migrate` applies `InitialSessions` explicitly. A second run says `No pending migrations`. Hanoi needed no new migration because the state is JSON. |
| How do you know the JS and C# rules agree? | Both run the same 13 fixtures, generated by an independent Python model (`tools/make_fixtures.py`). |
| How is the leaderboard stored? | In the same SQLite `Sessions` table: the player name sits inside each game's `StateJson`, so no schema change was needed. The server reads the stored games, keeps named wins, and ranks by total score, then gold stars, then wins. |
| Isn't a name login? | No. It's a label with no password (P5 forbids authentication); guests can still play. |
| What did AI help with? | Say it honestly (see the reflection in the evidence index). |
