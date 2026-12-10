# Tower of Hanoi

A browser puzzle game with a **TypeScript** front end and a **C# / ASP.NET Core** back end. Every move is checked
and saved by the server. It has three difficulty levels, a **leaderboard with gold and blue stars**, drag and drop,
hints, sound, saved games you can resume by game ID, and a Grafana dashboard of live game activity.

Built as **Project 5** of the BP Early Careers Software Engineering programme (Week 5: .NET application
development), starting from the course's integrated release and adapted from its reference game to Tower of Hanoi.

![Tower of Hanoi game](image.png)


## Game UI feature details:-

<img width="1024" height="1536" alt="Designer (1)" src="https://github.com/user-attachments/assets/64b854f6-9a02-495c-a6e1-f00c0519809b" />


## **Live demo:** 

https://github.com/user-attachments/assets/f62f928c-878e-4134-bade-162e648c5938


---

## The game

Tower of Hanoi is a classic puzzle: three pegs and a tower of discs stacked from largest to smallest.

- **Goal:** move the whole tower from peg **A** to peg **C**.
- **Rules:** move one disc at a time, only from the top of a peg, and never put a larger disc on a smaller one.
- **Moves:** each level has a move budget. Run out before the tower is on C and you lose.
- **Score:** points for solving it, plus a bonus for matching the shortest possible solution.

| Level | Discs | Moves allowed | Shortest solution | Score (+ bonus) |
|---|---|---|---|---|
| Classic | 3 | 10 | 7 | 10 (+5) |
| Tricky | 4 | 20 | 15 | 20 (+10) |
| Expert | 5 | 40 | 31 | 30 (+15) |

**Stars:** every win by a named player earns a star on the leaderboard.

| Star | When |
|---|---|
| ★ **Gold** | Solved in the **shortest** possible number of moves |
| ★ **Blue** | Solved **within the move budget**, but not in the shortest number |

## How to play

1. Type **your name** (it's remembered next time), pick a **Level** and press **New game**. Without a name you
   play as a guest: the game works the same, but it doesn't appear on the leaderboard.
2. Move discs in any of three ways:
   - **drag** the top disc onto another peg,
   - **click** a peg, then click the peg it should go to (click the same peg again to cancel),
   - use the **move buttons** under the pegs (A → B, A → C, …).
3. Stuck? Press **Hint** for a suggested move. It never moves a disc for you.
4. Solve it within the move budget. Match the **Shortest** number shown for the bonus and a gold star.
5. Check the **Leaderboard** beside the board: players are ranked by total score, then gold stars, then wins.
   Filter it by level.

Illegal moves are rejected with a plain-language reason (for example *"Disc 2 can't go on disc 1"*), and nothing
changes. Your game is saved on the server: reload the page and it comes back. **My games** (under the leaderboard)
lists your saved games with a **Resume** button, and any game can also be reopened by pasting its **Game ID** into
**Resume a saved game**. **Sound** and **Music** can be switched on or off.

## Leaderboard

![Leaderboard with gold and blue stars](evidence/screenshots/desktop-leaderboard.png)

- **Your name links your games to you.** New games are saved under the name in the *Your name* box. There are
  no accounts or passwords: a name is just a label (1–20 letters, digits, spaces or `. _ ' -`).
- **Ranking:** total score of your wins, then gold stars, then number of wins. The top 10 are shown, with gold,
  silver and bronze badges, and your own row highlighted.
- **Always visible:** a sidebar beside the game on wide screens, below the game on phones. It refreshes after
  every finished game and every 15 seconds, so other players' wins appear too.
- **Saved for good:** names, games and results live in the same SQLite database as the games, so they survive
  page reloads and server restarts. Start the server with the same workspace folder each time.

## Features

- **Server-authoritative rules:** the browser only *requests* a move; the API applies the C# rules and saves the
  result. A disc slides to its new peg only after the server confirms the move.
- **Smooth, responsive UI:** dark theme, animated moves, drag and drop, and a layout that works from phone to desktop.
- **Hints:** a simulated model suggests the shortest next move, with a safe fallback when it fails or times out.
  It always uses the stored game, never what the browser sends.
- **Leaderboard and stars:** named players ranked by score, with gold stars for shortest solutions and blue
  stars for wins within the move budget; guest games are not listed.
- **Saved games:** SQLite storage survives server restarts; New game never deletes old games; **My games**
  resumes any of your games by its game ID.
- **Audio:** sound effects and an optional soundtrack, synthesised in the browser (no audio files).
- **Observability:** every start, move and hint is traced with a request ID; a Grafana dashboard shows games,
  wins, losses, errors, retries, hints and more.

## How it works

```
browser (TypeScript, web/src → Api/wwwroot)
   │  sends only { type, from, to }
   ▼
ASP.NET Core API (Api/) ──► C# rules (Rules/) ──► SQLite (one row per game, incl. player name)
   │   └──► leaderboard + My games (read from the same table)
   │
   ├──► hint server (Node, hint-server/): simulated model + fallback, reads the stored game only
   └──► game spans ──► collector ──► Loki ──► Grafana dashboards
```

| Part | Technology |
|---|---|
| Front end | TypeScript (strict), HTML, CSS, Web Animations, Web Audio |
| API | C#, ASP.NET Core (.NET 10), Entity Framework Core, SQLite |
| Rules | C# library, plus a JavaScript copy for the hint server; both checked against the same test fixtures |
| Hints | Node.js 22 (simulated model, no live AI or keys) |
| Telemetry | OpenTelemetry spans, Loki, Grafana (via Podman) |
| Tests | xUnit, HTTP integration tests, Playwright browser tests, `node --test` |

## Run it locally

**You need:** .NET SDK 10, Node.js 22, Python 3, and the course's `integrated-release` package (it provides the
run scripts). Podman is optional, and only needed for the Grafana dashboard.

**Windows PowerShell** (from this folder):

```powershell
. .\env.ps1        # sets up .NET, Node, Podman and the course package path (five "ok" lines)
python "$env:W5_PACKAGE\run.py" serve --source project --workspace .tmp\play --hint-mode success
```

Open **http://127.0.0.1:5055/** and play. Ctrl+C stops the server; run the same command again and your games
are still there.

**With the live Grafana dashboard** (Podman running):

```powershell
python project\tools\hanoi.py telemetry --workspace .tmp\demo-1 --sample-traffic
```

It prints a **Browser** link (the game) and a **Game overview dashboard** link (Grafana). Each run needs a new
workspace folder name.

**API at a glance** (full examples in the [handover](p5/starter/handover.md)):

| Request | What it does |
|---|---|
| `POST /api/sessions` `{"boardId":"reference","playerName":"Ada"}` | Starts a game (the name is optional) |
| `POST /api/sessions/{id}/actions` `{"type":"move","from":"A","to":"C"}` | Requests a move |
| `GET /api/sessions/{id}` | Loads a saved game by its game ID |
| `POST /api/sessions/{id}/hint` | Asks for a hint (never changes the game) |
| `GET /api/leaderboard?boardId=…` | Top players, optionally for one level |
| `GET /api/players/{name}/games` | A player's games, newest first |

**Tests:**

```powershell
python "$env:W5_PACKAGE\run.py" test --source project --workspace .tmp\test-1   # HTTP integration tests
cd project; dotnet test Rules.Tests/Rules.Tests.csproj -c Release; npm run test:rules
```

Full setup, API examples, browser tests, release and recovery steps are in the
[handover](p5/starter/handover.md).

## Project structure

| Folder | What's in it |
|---|---|
| [`project/Rules/`](project/Rules/) | Game rules in C# (moves, wins, losses, scoring) |
| [`project/Api/`](project/Api/) | ASP.NET Core API, SQLite storage, leaderboard (`Leaderboard.cs`), telemetry; `wwwroot/` holds the compiled browser app |
| [`project/web/src/`](project/web/src/) | TypeScript source of the browser app (game, leaderboard, animations, sound) |
| [`project/hint-server/`](project/hint-server/) | Node hint server (simulated model and fallback) |
| [`project/fixtures/`](project/fixtures/) | Shared rule test cases used by both the C# and JavaScript rules |
| [`project/Tests/`](project/Tests/), [`project/Rules.Tests/`](project/Rules.Tests/), [`project/browser-tests/`](project/browser-tests/) | HTTP, unit and browser tests |
| [`project/grafana/`](project/grafana/) | Grafana datasource and dashboards |
| [`project/tools/`](project/tools/) | Helper scripts: checks, telemetry, fixture and dashboard generators |
| [`p5/`](p5/) | The P5 brief, [project plan](p5/starter/project-plan.md), [evidence index](p5/starter/evidence-index.md), [handover](p5/starter/handover.md) and [demo cheat sheet](p5/demo-cheat-sheet.md) |
| [`evidence/`](evidence/) | Test and release output, plus screenshots, for each P5 criterion |

## About this project

The work followed the P5 brief: three agreed improvements, each with a **test written first** that failed before
the fix and passed after:
1. a clear completion message and disabled moves once the game is over,
2. a plain-language reason when a move is rejected,
3. reloading the page recovers the current game.

It was then released through the course's pipeline (known-good image, then candidate, then restore), and handed
over with documentation another engineer can follow. Game-design work followed: difficulty levels, audio, the
dark theme, and the leaderboard with stars.
