#!/usr/bin/env python3
"""Generate the Grafana dashboard grafana/dashboards/hanoi-overview.json ("Tower of Hanoi · Game overview").

    python tools/make_dashboard.py

Every panel is a LogQL query over the game spans the API exports (collector -> Loki, job academy-w5-actions):
game.start (new session), game.action (move) and game.hint (advice), with bounded tags only:
kind, boardId, move, status, outcome, code, gameStatus, movesRemaining, score, hintSource, retry, durationMs,
requestId, traceId. No request bodies or game state contents are logged.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "grafana", "dashboards", "hanoi-overview.json")
DS = {"type": "loki", "uid": "academy-loki"}
SEL = '{job="academy-w5-actions"} | json'
LEVEL = '| boardId=~"$level"'

GREEN, ORANGE, RED, BLUE, PURPLE, TEAL, GREY = "#2e9e44", "#e08a1e", "#d64545", "#3b82c4", "#8e5cc7", "#1f9a9a", "#7a8580"
_next_id = 0


def pid():
    global _next_id
    _next_id += 1
    return _next_id


def count(filters, window="$__range", by=None):
    """count_over_time of span records matching `filters`, summed (optionally by a label)."""
    inner = f"count_over_time({SEL} {filters} {LEVEL} [{window}])"
    return f"sum by ({by}) ({inner})" if by else f"sum({inner})"


def target(expr, legend="", instant=True, ref="A"):
    return {"refId": ref, "datasource": DS, "expr": expr, "legendFormat": legend,
            "queryType": "instant" if instant else "range"}


def stat(title, expr, color, x, y, w=4, h=4, unit="none", description="", thresholds=None, decimals=0):
    steps = thresholds or [{"color": color, "value": None}]
    return {
        "id": pid(), "type": "stat", "title": title, "description": description,
        "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS, "targets": [target(expr)],
        "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                    "colorMode": "background", "graphMode": "none", "justifyMode": "center",
                    "textMode": "value", "orientation": "auto", "wideLayout": True},
        "fieldConfig": {"defaults": {"unit": unit, "decimals": decimals, "noValue": "0",
                                     "color": {"mode": "thresholds"},
                                     "thresholds": {"mode": "absolute", "steps": steps}}, "overrides": []},
    }


def series_color(name, color):
    return {"matcher": {"id": "byName", "options": name},
            "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": color}}]}


def timeseries(title, targets, x, y, w=12, h=8, bars=False, colors=None, description=""):
    return {
        "id": pid(), "type": "timeseries", "title": title, "description": description,
        "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS, "targets": targets,
        "options": {"legend": {"displayMode": "list", "placement": "bottom", "showLegend": True},
                    "tooltip": {"mode": "multi", "sort": "desc"}},
        "fieldConfig": {"defaults": {"custom": {"drawStyle": "bars" if bars else "line", "lineWidth": 2,
                                                "fillOpacity": 70 if bars else 18, "gradientMode": "opacity",
                                                "barAlignment": 0, "stacking": {"mode": "normal" if bars else "none"},
                                                "showPoints": "never", "spanNulls": True},
                                     "unit": "short", "decimals": 0, "min": 0},
                        "overrides": [series_color(n, c) for n, c in (colors or {}).items()]},
    }


def pie(title, expr, legend, x, y, w=8, h=8, colors=None, mappings=None, description=""):
    return {
        "id": pid(), "type": "piechart", "title": title, "description": description,
        "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS, "targets": [target(expr, legend, instant=False)],
        "options": {"pieType": "donut", "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
                    "legend": {"displayMode": "table", "placement": "right", "values": ["value", "percent"],
                               "showLegend": True},
                    "displayLabels": ["percent"], "tooltip": {"mode": "single"}},
        "fieldConfig": {"defaults": {"unit": "short", "decimals": 0, "noValue": "No data yet",
                                     "mappings": mappings or []},
                        "overrides": [series_color(n, c) for n, c in (colors or {}).items()]},
    }


def bars(title, expr, legend, x, y, w=8, h=8, colors=None, description=""):
    return {
        "id": pid(), "type": "bargauge", "title": title, "description": description,
        "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS, "targets": [target(expr, legend, instant=False)],
        "options": {"orientation": "horizontal", "displayMode": "gradient", "showUnfilled": True,
                    "valueMode": "color", "namePlacement": "left", "sizing": "auto",
                    "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}},
        "fieldConfig": {"defaults": {"unit": "short", "decimals": 0, "min": 0, "noValue": "None so far",
                                     "color": {"mode": "fixed", "fixedColor": ORANGE}},
                        "overrides": [series_color(n, c) for n, c in (colors or {}).items()]},
    }


def logs(title, expr, x, y, w=12, h=9, description=""):
    return {
        "id": pid(), "type": "logs", "title": title, "description": description,
        "gridPos": {"x": x, "y": y, "w": w, "h": h}, "datasource": DS,
        "targets": [target(expr, instant=False)],
        "options": {"showTime": True, "wrapLogMessage": True, "sortOrder": "Descending",
                    "enableLogDetails": True, "dedupStrategy": "none", "prettifyLogMessage": False},
    }


def row(title, y):
    return {"id": pid(), "type": "row", "title": title, "collapsed": False, "gridPos": {"x": 0, "y": y, "w": 24, "h": 1},
            "panels": []}


WON = '| name="game.action" | gameStatus="won"'
LOST = '| name="game.action" | gameStatus="lost"'
STARTED = '| name="game.start" | status="201"'
MOVE = '| name="game.action"'
HINT = '| name="game.hint" | status="200"'
LEVEL_NAMES = [{"type": "value", "options": {
    "reference": {"text": "Classic · 3 discs", "index": 0},
    "tower-4": {"text": "Tricky · 4 discs", "index": 1},
    "tower-5": {"text": "Expert · 5 discs", "index": 2}}}]

panels = []
y = 0
panels.append(row("Games", y)); y += 1
panels += [
    stat("Games started", count(STARTED), BLUE, 0, y, description="New sessions (New game or choosing a level)."),
    stat("Wins", count(WON), GREEN, 4, y, description="Moves that completed the tower."),
    stat("Losses", count(LOST), ORANGE, 8, y, description="Moves that used the last move without solving."),
    stat("Win rate", f"100 * (({count(WON)}) or vector(0)) / ((({count(WON)}) or vector(0)) + (({count(LOST)}) or vector(0)))",
         GREEN, 12, y, unit="percent", description="Wins / (wins + losses) for finished games.",
         thresholds=[{"color": RED, "value": None}, {"color": ORANGE, "value": 40}, {"color": GREEN, "value": 70}]),
    stat("Best score", f'max(max_over_time({{job="academy-w5-actions"}} | json name, score, gameStatus, boardId '
                       f'| name="game.action" | gameStatus="won" {LEVEL} | unwrap score [$__range]) by (job))',
         PURPLE, 16, y, description="Highest winning score (bonus for the shortest solution)."),
    stat("Hints asked", count(HINT), TEAL, 20, y, description="Advice requests answered (model or fallback)."),
]
y += 4
panels.append(row("Moves and errors", y)); y += 1
panels += [
    stat("Moves accepted", count(MOVE + ' | outcome="accepted"'), GREEN, 0, y),
    stat("Moves rejected", count(MOVE + ' | status=~"4.."'), ORANGE, 4, y,
         description="Illegal, malformed or after-completion moves (4xx). Stored state is unchanged."),
    stat("Server errors", count('| status=~"5.."'), RED, 8, y,
         description="5xx responses, e.g. SAVE_FAILED. Stored state is unchanged.",
         thresholds=[{"color": GREEN, "value": None}, {"color": RED, "value": 1}]),
    stat("Retries", count('| retry="true"'), PURPLE, 12, y,
         description="The player re-sent the same move straight after it failed (X-Retry)."),
    stat("Move time (p95)", f'max(quantile_over_time(0.95, {{job="academy-w5-actions"}} | json name, durationMs, boardId '
                            f'| name="game.action" {LEVEL} | unwrap durationMs [$__range]) by (job))',
         BLUE, 16, y, unit="ms", description="95th percentile server time per move.",
         thresholds=[{"color": GREEN, "value": None}, {"color": ORANGE, "value": 250}, {"color": RED, "value": 1000}]),
    stat("Hint fallback rate", f"100 * (({count(HINT + ' | hintSource=\"fallback\"')}) or vector(0)) / ({count(HINT)})",
         TEAL, 20, y, unit="percent", description="Share of hints answered by the deterministic fallback.",
         thresholds=[{"color": GREEN, "value": None}, {"color": ORANGE, "value": 50}]),
]
y += 4
panels.append(row("Over time", y)); y += 1
panels += [
    timeseries("Moves over time", [
        target(count(MOVE + ' | outcome="accepted"', "$__auto"), "accepted", instant=False, ref="A"),
        target(count(MOVE + ' | status=~"4.."', "$__auto"), "rejected (4xx)", instant=False, ref="B"),
        target(count('| status=~"5.."', "$__auto"), "server error (5xx)", instant=False, ref="C"),
        target(count('| retry="true"', "$__auto"), "retry", instant=False, ref="D"),
    ], 0, y, colors={"accepted": GREEN, "rejected (4xx)": ORANGE, "server error (5xx)": RED, "retry": PURPLE}),
    timeseries("Games over time", [
        target(count(STARTED, "$__auto"), "started", instant=False, ref="A"),
        target(count(WON, "$__auto"), "won", instant=False, ref="B"),
        target(count(LOST, "$__auto"), "lost", instant=False, ref="C"),
    ], 12, y, bars=True, colors={"started": BLUE, "won": GREEN, "lost": ORANGE}),
]
y += 8
panels.append(row("Breakdown", y)); y += 1
panels += [
    bars("Rejections and errors by code", count('| code!=""', by="code"), "{{code}}", 0, y,
         colors={"ILLEGAL_ACTION": ORANGE, "INVALID_REQUEST": "#c9a227", "GAME_COMPLETE": GREY,
                 "NOT_FOUND": BLUE, "SAVE_FAILED": RED, "HINT_UNAVAILABLE": PURPLE},
         description="Every error response carries a code and a requestId."),
    pie("Games by level", count(STARTED, by="boardId"), "{{boardId}}", 8, y, mappings=LEVEL_NAMES,
        colors={"reference": GREEN, "tower-4": BLUE, "tower-5": PURPLE}),
    pie("Hints by source", count(HINT, by="hintSource"), "{{hintSource}}", 16, y,
        colors={"model": TEAL, "fallback": ORANGE}, description="model = validated simulated model; fallback = first permitted move."),
]
y += 8
panels.append(row("Diagnose", y)); y += 1
panels += [
    logs("Recent problems (4xx / 5xx)",
         f'{SEL} | status=~"[45].." {LEVEL} | line_format "{{{{.status}}}} {{{{.code}}}}  {{{{.kind}}}} {{{{.move}}}}  '
         f'level={{{{.boardId}}}}  {{{{.requestId}}}}  trace={{{{.traceId}}}}"', 0, y,
         description="Copy a requestId into the Request ID box (top) to follow it."),
    logs("Request ID drill-down", '{job="academy-w5-actions"} |= "$request_id"', 12, y,
         description="All span records containing the Request ID typed at the top (all records when empty)."),
]

dashboard = {
    "uid": "academy-hanoi-overview",
    "title": "Tower of Hanoi · Game overview",
    "description": "Games, wins, losses, moves, errors, retries and hints from the API's game spans (Loki).",
    "tags": ["academy", "hanoi", "p5"],
    "timezone": "browser", "editable": True, "graphTooltip": 1, "schemaVersion": 39, "version": 1,
    "refresh": "10s", "time": {"from": "now-30m", "to": "now"},
    "timepicker": {"refresh_intervals": ["5s", "10s", "30s", "1m", "5m"]},
    "templating": {"list": [
        {"name": "level", "label": "Level", "type": "custom", "includeAll": True, "allValue": ".*", "multi": False,
         "query": "reference,tower-4,tower-5",
         "options": [{"text": "All", "value": "$__all", "selected": True},
                     {"text": "reference", "value": "reference", "selected": False},
                     {"text": "tower-4", "value": "tower-4", "selected": False},
                     {"text": "tower-5", "value": "tower-5", "selected": False}],
         "current": {"text": "All", "value": "$__all"}},
        {"name": "request_id", "label": "Request ID", "type": "textbox", "query": "",
         "current": {"text": "", "value": ""}},
    ]},
    "links": [{"title": "Hint request evidence", "type": "link", "url": "/d/academy-w5-hints", "icon": "doc"}],
    "panels": panels,
}

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8", newline="\n") as fh:
    json.dump(dashboard, fh, indent=2)
    fh.write("\n")
print(f"wrote {OUT}: {len([p for p in panels if p['type'] != 'row'])} panels")
