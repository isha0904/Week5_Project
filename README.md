# Week 5 Project (P5): Tower of Hanoi, integrated and deployed

The Week 5 integrated release (browser → ASP.NET Core API → C# rules → SQLite, plus a simulated-model hint
server and telemetry), adapted from the reference treasure hunt to **Tower of Hanoi**. It closes three gaps,
each with a test written first, and goes through the release, restore and handover steps.

| Folder | What is in it |
|---|---|
| [`project/`](project/) | The source: `Rules/` (C# rules), `Api/` (API, storage, `wwwroot` compiled from `web/src/*.ts`), `hint-server/`, `fixtures/`, `Tests/`, `Rules.Tests/`, `browser-tests/`, `tools/` |
| [`p5/`](p5/) | The brief, the learner manual and the filled-in templates: [project plan](p5/starter/project-plan.md), [evidence index](p5/starter/evidence-index.md), [handover](p5/starter/handover.md) |
| [`evidence/`](evidence/) | Command output for every acceptance criterion (before and after runs, release records) |

Quick start (details in the [handover](p5/starter/handover.md)):

```bash
export W5_PACKAGE="<course folder>/Week 5/Assests/integrated-release"
python3 "$W5_PACKAGE/run.py" serve --source project --workspace .tmp/serve --hint-mode success
# open http://127.0.0.1:5055/
```

Commit history: the supplied checkpoint (unchanged) → the Hanoi adapter → self-written checks and failing gap
tests → gaps 1, 2 and 3.
