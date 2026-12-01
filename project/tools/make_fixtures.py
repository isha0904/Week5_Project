#!/usr/bin/env python3
"""Generate the 13 Tower of Hanoi fixtures (fixtures/F*.json) and fixtures/board-reference.json.

    python tools/make_fixtures.py

The expected results come from this small, separate Python model of the rules, so the C# rules
(Rules/Rules.cs) and the JavaScript copy (hint-server/hanoi-rules.mjs) are both checked against an
independent source rather than against themselves. Re-running it rewrites the same files.
"""
import copy
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIXTURES = os.path.join(ROOT, "fixtures")

BOARD = {
    "id": "reference",
    "name": "Tower of Hanoi",
    "pegs": ["A", "B", "C"],
    "discs": 3,
    "startPeg": "A",
    "goalPeg": "C",
    "initialMoves": 10,
    "optimalMoves": 7,
    "solveScore": 10,
    "optimalBonus": 5,
}


def state(a, b, c, moves, score=0, status="playing"):
    return {"pegs": {"A": a, "B": b, "C": c}, "movesRemaining": moves, "score": score, "status": status}


def initial():
    return state([3, 2, 1], [], [], BOARD["initialMoves"])


def evaluate(s, action):
    """Reference model of the rules, in the same order as Rules.EvaluateMove."""
    def reject(reason):
        return {"accepted": False, "reason": reason, "state": copy.deepcopy(s)}

    if s["status"] != "playing":
        return reject("GAME_COMPLETE")
    pegs = BOARD["pegs"]
    if (not isinstance(action, dict) or action.get("type") != "move"
            or action.get("from") not in pegs or action.get("to") not in pegs):
        return reject("INVALID_ACTION")
    src, dst = action["from"], action["to"]
    if src == dst:
        return reject("SAME_PEG")
    if not s["pegs"][src]:
        return reject("EMPTY_PEG")
    disc = s["pegs"][src][-1]
    if s["pegs"][dst] and s["pegs"][dst][-1] < disc:
        return reject("LARGER_ON_SMALLER")
    n = copy.deepcopy(s)
    n["pegs"][src] = n["pegs"][src][:-1]
    n["pegs"][dst] = n["pegs"][dst] + [disc]
    n["movesRemaining"] -= 1
    solved = len(n["pegs"][BOARD["goalPeg"]]) == BOARD["discs"]
    used = BOARD["initialMoves"] - n["movesRemaining"]
    if solved:
        n["score"] += BOARD["solveScore"] + (BOARD["optimalBonus"] if used == BOARD["optimalMoves"] else 0)
        n["status"] = "won"
    elif n["movesRemaining"] == 0:
        n["status"] = "lost"
    return {"accepted": True, "reason": None, "state": n}


def move(src, dst):
    return {"type": "move", "from": src, "to": dst}


# The optimal 7-move line, used to derive F11's input state.
LINE = [("A", "C"), ("A", "B"), ("C", "B"), ("A", "C"), ("B", "A"), ("B", "C"), ("A", "C")]


def before_last_optimal():
    s = initial()
    for src, dst in LINE[:-1]:
        s = evaluate(s, move(src, dst))["state"]
    return s


WON = state([], [], [3, 2, 1], 3, 15, "won")
LOST = state([3], [2], [1], 0, 0, "lost")

CASES = [
    ("F01", "Start: initial state from the reference board", None, None),
    ("F02", "A to C from the start moves disc 1 and costs one move", initial(), move("A", "C")),
    ("F03", "A to B from the start moves disc 1 and costs one move", initial(), move("A", "B")),
    ("F04", "Moving from an empty peg is rejected; state unchanged", initial(), move("B", "A")),
    ("F05", "Moving to the same peg is rejected; state unchanged", initial(), move("A", "A")),
    ("F06", "A larger disc cannot go on a smaller one; state unchanged",
     state([3, 2], [], [1], 9), move("A", "C")),
    ("F07", "Final-move win: winning is checked before the zero-budget loss (not optimal: score 10)",
     state([1], [], [3, 2], 1), move("A", "C")),
    ("F08", "Using the last move without solving loses",
     state([3, 2], [], [1], 1), move("A", "B")),
    ("F09A", "No action is accepted after a win", WON, move("A", "B")),
    ("F09B", "No action is accepted after a loss", LOST, move("A", "B")),
    ("F10A", "An unknown peg is an invalid action", initial(), move("A", "D")),
    ("F10B", "A missing 'to' is an invalid action", initial(), {"type": "move", "from": "A"}),
    ("F11", "The last move of the 7-move line wins with the optimal bonus: score 15",
     before_last_optimal(), move("A", "C")),
]


def main():
    os.makedirs(FIXTURES, exist_ok=True)
    with open(os.path.join(FIXTURES, "board-reference.json"), "w", encoding="utf-8", newline="\n") as fh:
        json.dump(BOARD, fh, indent=2)
        fh.write("\n")
    for fid, description, s, action in CASES:
        if action is None:
            expected = {"accepted": None, "reason": None, "state": initial()}
        else:
            expected = evaluate(s, action)
        fixture = {"id": fid, "description": description, "board": "reference",
                   "state": s, "action": action, "expected": expected}
        with open(os.path.join(FIXTURES, f"{fid}.json"), "w", encoding="utf-8", newline="\n") as fh:
            json.dump(fixture, fh, indent=2)
            fh.write("\n")
        print(f"{fid}: {expected['reason'] or ('accepted' if expected['accepted'] else 'initial')}"
              f" -> {json.dumps(expected['state'])}")


if __name__ == "__main__":
    main()
