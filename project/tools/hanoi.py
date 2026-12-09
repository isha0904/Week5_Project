#!/usr/bin/env python3
"""SELF-AUTHORED Tower of Hanoi checks for P5 (not supplied gates).

The supplied run.py rehearse/telemetry and release.py check assert treasure-hunt results (East, x=1,
five moves, hint direction east). This tool keeps every supplied mechanism -- the run.py Stack (copy,
dotnet build, explicit --migrate, hint server, API), the supplied HTTP runner, the collector bridge,
Loki/Grafana or the labelled local mock, and the release workspace's deployment records -- and replaces
only the game-specific assertions with Hanoi ones. Every record it writes is labelled as self-authored.

    export W5_PACKAGE=".../integrated-release"
    python tools/hanoi.py rehearse      --workspace NEW [--source DIR] --hint-mode success|validation|timeout
    python tools/hanoi.py browser-test  --workspace NEW [--source DIR] browser-tests/completed-game.mjs [...]
    python tools/hanoi.py telemetry     --workspace NEW [--source DIR] [--no-containers] [--no-wait]
    python tools/hanoi.py release-check --workspace RELEASE_WS

rehearse      supplied HTTP tests + Hanoi hint checks + Hanoi browser rehearsal + retained restart
browser-test  starts a fresh stack like run.py test, runs the named browser tests against it, stops it
              (the same tests also run against `run.py serve`: node browser-tests/X.mjs http://127.0.0.1:5055)
telemetry     one accepted move and one injected SAVE_FAILED move; follow its requestId to the data source
release-check after `release.py sync` (whose built-in treasure check fails for Hanoi): the same steps
              as release.py check -- prior retained session first, then create, A->C, GET, hint, GET
"""
import argparse
import json
import os
import subprocess
import sys
import time

sys.dont_write_bytecode = True
for _stream in (sys.stdout, sys.stderr):  # Windows consoles may not encode ★ and similar: replace, never crash
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(errors="replace")
PROJECT =os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACKAGE = os.environ.get("W5_PACKAGE")
if not PACKAGE or not os.path.isfile(os.path.join(PACKAGE, "run.py")):
    print("FAIL set W5_PACKAGE to the integrated-release folder (it must contain run.py and release.py).")
    sys.exit(2)
sys.path.insert(0, PACKAGE)
import w5lib as w  # noqa: E402  (supplied helpers)
import run as supplied_run  # noqa: E402  (supplied Stack, HTTP runner, observability)
import release as supplied_release  # noqa: E402  (supplied deployment records and numbering)

LABEL = "SELF-AUTHORED Hanoi check (replaces a supplied treasure-hunt check; not a supplied gate)"
START = {"A": [3, 2, 1], "B": [], "C": []}
AFTER_AC = {"A": [3, 2], "B": [], "C": [1]}


def move(base, sid, src, dst, headers=None):
    return w.http("POST", f"{base}/api/sessions/{sid}/actions", {"type": "move", "from": src, "to": dst},
                  headers=headers)


def hint_action(hint):
    return ((hint or {}).get("hint") or {}).get("action") or {} if isinstance(hint, dict) else {}


def report(prefix, checks):
    for name, ok in checks.items():
        w.say(f"  {'ok  ' if ok else 'FAIL'} {prefix}{name}")
    return all(checks.values())


# --------------------------------------------------------------------------- rehearse
def hint_checks(stack):
    """Server-authoritative hint: forged client state ignored, permitted advice, no state change."""
    mode = stack.args.hint_mode
    _, _, created = w.http("POST", stack.base + "/api/sessions", {"boardId": "reference"})
    sid = created["sessionId"]
    _, _, first = move(stack.base, sid, "A", "C")
    # A forged start layout would make the model answer A->C; the server must use the stored A[3,2] C[1].
    forged = {"state": {"pegs": START, "movesRemaining": 10, "score": 99, "status": "playing"}}
    status, _, hint = w.http("POST", f"{stack.base}/api/sessions/{sid}/hint", forged)
    _, _, after = w.http("GET", f"{stack.base}/api/sessions/{sid}")
    action = hint_action(hint)
    explanation = ((hint or {}).get("hint") or {}).get("explanation") or "" if isinstance(hint, dict) else ""
    expected_source = "model" if mode == "success" else "fallback"
    checks = {
        "hint returns 200": status == 200,
        f"source is {expected_source} (mode {mode})": isinstance(hint, dict) and hint.get("source") == expected_source,
        "move is permitted from stored A[3,2] C[1]: A->B (forged start would give A->C)":
            action.get("from") == "A" and action.get("to") == "B",
        "requestId present": isinstance(hint, dict) and bool(hint.get("requestId")),
        "W3.07 envelope: hint.action is a move, explanation 1-160 units":
            action.get("type") == "move" and 0 < len(explanation) <= 160,
        "hint did not change stored state (GET equals A->C envelope)": after == first,
    }
    passed = report("hint: ", checks)
    return passed, {"sessionId": sid, "hint": hint, "stateAfterHint": (after or {}).get("state")}


def browser_checks(stack):
    script = os.path.join(PROJECT, "browser-tests", "hanoi-rehearse.mjs")
    result = subprocess.run(["node", script, stack.base, stack.args.hint_mode], cwd=PROJECT,
                            capture_output=True, text=True, encoding="utf-8", errors="replace")
    with open(os.path.join(stack.ws, "browser.log"), "w", encoding="utf-8") as fh:
        fh.write(result.stdout + result.stderr)
    print(result.stdout.rstrip())
    if result.returncode == 2:
        w.say("  SKIP browser: " + result.stderr.strip())
        return None
    return result.returncode == 0


def cmd_rehearse(args):
    ws = w.new_workspace(args.workspace)
    summary = {"label": LABEL, "workspace": ws, "hintMode": args.hint_mode, "liveModel": False}
    with w.Processes() as procs:
        stack = supplied_run.Stack(args, ws, procs)
        stack.prepare()
        stack.start_hint()
        stack.start_api()
        summary["httpTestsExit"] = supplied_run.run_http_tests(stack)
        summary["hintPassed"], summary["hintEvidence"] = hint_checks(stack)
        summary["browserPassed"] = browser_checks(stack)
        sid = summary["hintEvidence"]["sessionId"]
        # A named game (player + leaderboard) must survive the restart too.
        _, _, named = w.http("POST", stack.base + "/api/sessions", {"boardId": "reference", "playerName": "Rehearsal"})
        named_id = named["sessionId"]
        for src, dst in OPTIMAL_3:
            move(stack.base, named_id, src, dst)
        _, _, before = w.http("GET", f"{stack.base}/api/sessions/{sid}")
        _, _, named_before = w.http("GET", f"{stack.base}/api/sessions/{named_id}")
        _, _, board_before = w.http("GET", f"{stack.base}/api/leaderboard")
        stack.restart_api()
        _, _, reloaded = w.http("GET", f"{stack.base}/api/sessions/{sid}")
        _, _, named_after = w.http("GET", f"{stack.base}/api/sessions/{named_id}")
        _, _, board_after = w.http("GET", f"{stack.base}/api/leaderboard")
        named_ok = named_after == named_before and (named_after or {}).get("playerName") == "Rehearsal"
        board_ok = board_after == board_before and any(
            e.get("player") == "Rehearsal" and e.get("goldStars") == 1 for e in (board_after or {}).get("entries", []))
        summary["retainedAfterRestart"] = reloaded == before and named_ok and board_ok
        summary["restart"] = {"before": before, "after": reloaded, "namedBefore": named_before, "namedAfter": named_after,
                              "leaderboardBefore": board_before, "leaderboardAfter": board_after}
        w.say(f"  {'ok  ' if reloaded == before else 'FAIL'} restart: GET {sid} equals the last confirmed state")
        w.say(f"  {'ok  ' if named_ok else 'FAIL'} restart: named game {named_id} (player Rehearsal, won) is unchanged")
        w.say(f"  {'ok  ' if board_ok else 'FAIL'} restart: leaderboard is unchanged (Rehearsal, 1 gold star)")
    w.write_json(os.path.join(ws, "rehearsal.json"), summary)
    passed = (summary["httpTestsExit"] == 0 and summary["hintPassed"] and summary["retainedAfterRestart"]
              and summary["browserPassed"] is not False)
    note = "" if summary["browserPassed"] is not None else " (browser checks SKIPPED)"
    w.say(f"{'PASS' if passed else 'FAIL'} Hanoi rehearsal, hint mode {args.hint_mode}{note}; summary {ws}/rehearsal.json")
    w.say(f"({LABEL})")
    return 0 if passed else 1


# --------------------------------------------------------------------------- browser-test
def cmd_browser_test(args):
    """Fresh stack (same as run.py test), run named browser tests against it, always stop it."""
    ws = w.new_workspace(args.workspace)
    codes = {}
    with w.Processes() as procs:
        stack = supplied_run.Stack(args, ws, procs)
        stack.prepare()
        stack.start_hint()
        stack.start_api()
        for script in args.scripts:
            path = os.path.abspath(script if os.path.isabs(script) else os.path.join(PROJECT, script))
            w.say(f"$ node {os.path.relpath(path, PROJECT)} {stack.base}")
            result = subprocess.run(["node", path, stack.base], cwd=PROJECT, capture_output=True, text=True,
                                    encoding="utf-8", errors="replace")
            log = os.path.join(ws, os.path.splitext(os.path.basename(path))[0] + ".log")
            with open(log, "w", encoding="utf-8") as fh:
                fh.write(result.stdout + result.stderr + f"\nexit {result.returncode}\n")
            print((result.stdout + result.stderr).rstrip())
            w.say(f"exit {result.returncode}")
            codes[script] = result.returncode
    passed = all(code == 0 for code in codes.values())
    w.say(f"{'PASS' if passed else 'FAIL'} browser tests {codes} (workspace {ws})")
    return 0 if passed else 1


# --------------------------------------------------------------------------- telemetry
def start_observability(ws, procs):
    """The supplied Loki + Grafana pod (run.py start_observability, unchanged), provisioned from this project's
    grafana/ folder instead of the course package: the supplied datasource and 'Hint request evidence' dashboard
    (copied unchanged) plus the 'Tower of Hanoi · Game overview' dashboard (tools/make_dashboard.py)."""
    original = w.PACKAGE
    w.PACKAGE = PROJECT  # start_observability mounts <PACKAGE>/grafana/provisioning and /dashboards read-only
    try:
        return supplied_run.start_observability(ws, procs)
    finally:
        w.PACKAGE = original


OPTIMAL_3 = [("A", "C"), ("A", "B"), ("C", "B"), ("A", "C"), ("B", "A"), ("B", "C"), ("A", "C")]


def optimal(n, src="A", dst="C", via="B"):
    return [] if n == 0 else optimal(n - 1, src, via, dst) + [(src, dst)] + optimal(n - 1, via, dst, src)


def sample_traffic(base):
    """A few realistic games through the real API, so the dashboard has something to show."""
    def start(board):
        return w.http("POST", base + "/api/sessions", {"boardId": board})[2]["sessionId"]

    def hint(sid):
        return w.http("POST", f"{base}/api/sessions/{sid}/hint", {})

    # Classic: a hint, an illegal move, a failed save then a retry of the same move, then the shortest win.
    sid = start("reference")
    hint(sid)
    move(base, sid, "A", "C")
    move(base, sid, "A", "C")                                              # 409 ILLEGAL_ACTION (disc 2 onto 1)
    move(base, sid, "A", "B", headers={"X-Training-Failure": "after-write"})  # 500 SAVE_FAILED
    move(base, sid, "A", "B", headers={"X-Retry": "1"})                    # the player retries: accepted
    for src, dst in OPTIMAL_3[2:]:
        move(base, sid, src, dst)
    move(base, sid, "C", "A")                                              # 409 GAME_COMPLETE
    # Classic: out of moves (a loss), with a malformed request on the way.
    sid = start("reference")
    w.http("POST", f"{base}/api/sessions/{sid}/actions", raw="{")          # 400 INVALID_REQUEST
    for _ in range(5):
        move(base, sid, "A", "B")
        move(base, sid, "B", "A")
    # Tricky: the 15-move shortest solution with two hints.
    sid = start("tower-4")
    hint(sid)
    for i, (src, dst) in enumerate(optimal(4)):
        if i == 7:
            hint(sid)
        move(base, sid, src, dst)
    # Expert: started, a few moves and an empty-peg mistake, left in progress.
    sid = start("tower-5")
    for src, dst in optimal(5)[:6]:
        move(base, sid, src, dst)
    move(base, sid, "B", "B")                                              # 409 ILLEGAL_ACTION (same peg)
    hint(sid)
    w.http("POST", base + "/api/sessions", {"boardId": "tower-9"})         # 404 NOT_FOUND (unknown level)
    w.say("sample traffic: 4 games (Classic win, Classic loss, Tricky win, Expert in progress), hints, "
          "illegal/malformed/after-completion moves, a failed save and a retry")


def cmd_telemetry(args):
    ws = w.new_workspace(args.workspace)
    spans = os.path.join(ws, "action-spans.jsonl")
    with w.Processes() as procs:
        obs = None if args.no_containers else (
            start_observability(ws, procs) if supplied_run.podman_ok() else None)
        if obs is None:
            w.say("  NOTE: Loki/Grafana unavailable: using the LOCAL MOCK query. This is NOT Grafana evidence.")
        try:
            collector_port = w.free_port()
            cmd = [sys.executable, os.path.join(PACKAGE, "collector", "collector.py"), "--port", str(collector_port),
                   "--out", spans] + (["--loki", obs["loki"]] if obs else [])
            proc = procs.start("collector", cmd, cwd=ws, env=dict(os.environ), log_path=os.path.join(ws, "collector.log"))
            if not w.wait_ready(f"http://127.0.0.1:{collector_port}/healthz", 20, proc):
                w.fail("collector bridge did not start")
            stack = supplied_run.Stack(args, ws, procs, port=args.port,
                                       extra_env={"COLLECTOR_URL": f"http://127.0.0.1:{collector_port}/v1/action-spans"})
            stack.prepare()
            stack.start_hint()
            stack.start_api()

            # One accepted move and one injected after-write failure.
            _, _, created = w.http("POST", stack.base + "/api/sessions", {"boardId": "reference"})
            sid = created["sessionId"]
            status_ok, _, accepted = move(stack.base, sid, "A", "C")
            status_fail, _, failed = move(stack.base, sid, "A", "B", headers={"X-Training-Failure": "after-write"})
            request_id = failed.get("requestId") if isinstance(failed, dict) else None
            _, _, after = w.http("GET", f"{stack.base}/api/sessions/{sid}")
            w.say(f"accepted move A->C: {status_ok}; injected failure A->B: {status_fail} "
                  f"{failed.get('code') if isinstance(failed, dict) else failed}")
            w.say(f"requestId of the failed action: {request_id}")
            w.say(f"GET after failure: {json.dumps((after or {}).get('state'))}")

            found, query = [], None
            for _ in range(30):  # Loki needs a moment to make pushed lines queryable
                if obs:
                    query = supplied_run.grafana_query(obs, request_id)
                else:
                    _, _, mock = w.http("GET", f"http://127.0.0.1:{collector_port}/mock/query?requestId={request_id}")
                    query = {"mode": "local-mock (NOT Grafana/Loki evidence)", "records": mock.get("records", [])}
                found = [r for r in query["records"] if r.get("requestId") == request_id]
                if found:
                    break
                time.sleep(1)
            query["requestId"] = request_id
            query["label"] = LABEL
            w.write_json(os.path.join(ws, "grafana-query.json"), query)
            record = found[0] if found else {}
            api_log = open(os.path.join(ws, "api.log"), encoding="utf-8", errors="replace").read()
            checks = {
                "record with this requestId reached the data source": bool(found),
                "status 500": record.get("status") == 500,
                "outcome rejected": record.get("outcome") == "rejected",
                "traceId present": bool(record.get("traceId")),
                "api.log has the requestId": bool(request_id) and request_id in api_log,
                "stored state unchanged: pegs still A[3,2] B[] C[1], nine moves":
                    (after or {}).get("state") == (accepted or {}).get("state")
                    and (after or {}).get("state", {}).get("pegs") == AFTER_AC,
            }
            passed = report("", checks)
            w.say(f"evidence: {ws}/api.log, {spans}, {ws}/grafana-query.json ({query['mode']})")
            w.say(f"{'PASS' if passed else 'FAIL'} request-filtered data-source check ({LABEL})")
            if args.sample_traffic:
                sample_traffic(stack.base)
            if obs:
                w.say(f"Grafana: {obs['grafana']}/d/academy-w5-hints?var-request_id={request_id}&from=now-15m&to=now")
                w.say(f"Game overview dashboard: {obs['grafana']}/d/academy-hanoi-overview?from=now-30m&to=now&refresh=10s")
                if args.capture:
                    time.sleep(8)  # let Loki make the latest records queryable
                    out = os.path.abspath(args.capture)
                    os.makedirs(out, exist_ok=True)
                    shot = subprocess.run(["node", os.path.join(PROJECT, "tools", "capture-grafana.mjs"), obs["grafana"],
                                           request_id, out], cwd=PROJECT, capture_output=True, text=True,
                                          encoding="utf-8", errors="replace")
                    print((shot.stdout + shot.stderr).rstrip())
                    w.say(f"screenshots: {out} (exit {shot.returncode})")
            elif args.capture:
                w.say("  SKIP capture: Grafana is not running (no Podman), so there is nothing to screenshot")
            w.say(f"Browser: {stack.base}/ (New game, A->C, tick Fail next save, A->B; correlate that request ID)")
            if not args.no_wait:
                w.wait_forever("Running. Record the view, then stop with Ctrl+C.")
            return 0 if passed else 1
        finally:
            if obs:
                subprocess.run(["podman", "pod", "rm", "-f", obs["pod"]], capture_output=True)
                w.say(f"removed own containers (pod {obs['pod']})")


# --------------------------------------------------------------------------- release-check
def cmd_release_check(args):
    ws = os.path.abspath(args.workspace)
    supplied_release.load_state(ws)
    base = supplied_release.service_url(ws)
    checks, evidence = {}, {"label": LABEL, "serviceUrl": base, "time": supplied_release.now()}
    retained_path = os.path.join(ws, "hanoi-retained-session.json")
    _, headers, _ = w.http("GET", base + "/health")
    evidence["healthRelease"] = headers.get("X-Lab-Release")
    if os.path.isfile(retained_path):
        retained = w.read_json(retained_path)
        status, _, current = w.http("GET", f"{base}/api/sessions/{retained['sessionId']}")
        checks[f"prior session {retained['sessionId']} equals the retained envelope"] = status == 200 and current == retained
        evidence["priorSession"] = {"status": status, "body": current}
    status, _, created = w.http("POST", base + "/api/sessions", {"boardId": "reference"})
    checks["create 201"] = status == 201
    sid = created["sessionId"] if isinstance(created, dict) else None
    status, _, first = move(base, sid, "A", "C")
    st = (first or {}).get("state", {}) if isinstance(first, dict) else {}
    checks["A->C 200, C[1], nine moves"] = status == 200 and st.get("pegs") == AFTER_AC and st.get("movesRemaining") == 9
    _, _, got = w.http("GET", f"{base}/api/sessions/{sid}")
    checks["GET agrees with A->C"] = got == first
    status, _, hint = w.http("POST", f"{base}/api/sessions/{sid}/hint", {})
    action = hint_action(hint)
    legal = {("A", "B"), ("C", "A"), ("C", "B")}  # every move the rules permit from A[3,2] B[] C[1]
    checks[f"hint 200, legal move ({action.get('from')}->{action.get('to')}, source "
           f"{(hint or {}).get('source') if isinstance(hint, dict) else None})"] = \
        status == 200 and (action.get("from"), action.get("to")) in legal
    _, _, after_hint = w.http("GET", f"{base}/api/sessions/{sid}")
    checks["hint did not change state"] = after_hint == first
    if not os.path.isfile(retained_path) and checks["GET agrees with A->C"]:
        w.write_json(retained_path, first)
        evidence["retainedForLaterChecks"] = sid
    evidence.update(checks={k: bool(v) for k, v in checks.items()}, newSession=sid, hint=hint)
    index = supplied_release.next_index(os.path.join(ws, "checks"), "hanoi-check")
    path = os.path.join(ws, "checks", f"hanoi-check-{index:03d}.json")
    w.write_json(path, evidence)
    w.say(f"health release: {evidence['healthRelease']}")
    passed = report("", checks)
    w.say(f"{'PASS' if passed else 'FAIL'} Hanoi functional check through {base} (record {path})")
    w.say(f"({LABEL})")
    return 0 if passed else 1


def main():
    w.install_sigterm()
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["rehearse", "browser-test", "telemetry", "release-check"])
    parser.add_argument("scripts", nargs="*", help="browser-test: browser test files (e.g. browser-tests/completed-game.mjs)")
    parser.add_argument("--workspace", required=True)
    parser.add_argument("--source", default=PROJECT, help="prepared source copy (default: this project)")
    parser.add_argument("--hint-mode", default="success", choices=supplied_run.MODES)
    parser.add_argument("--port", type=int, help="API port")
    parser.add_argument("--no-containers", action="store_true", help="telemetry: skip Loki/Grafana (local mock)")
    parser.add_argument("--no-wait", action="store_true", help="telemetry: exit after the checks")
    parser.add_argument("--sample-traffic", action="store_true",
                        help="telemetry: after the check, play a few sample games so the game-overview dashboard has data")
    parser.add_argument("--capture", metavar="DIR",
                        help="telemetry: save screenshots of the Grafana views into DIR (needs Podman), "
                             "then continue (use with --no-wait to exit afterwards)")
    args = parser.parse_args()
    if args.command != "release-check":
        w.which_or_fail("dotnet", "Install the .NET SDK 10.")
    try:
        return {"rehearse": cmd_rehearse, "browser-test": cmd_browser_test, "telemetry": cmd_telemetry,
                "release-check": cmd_release_check}[args.command](args)
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
