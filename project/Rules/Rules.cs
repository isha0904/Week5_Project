namespace Academy.Rules;

/// <summary>
/// Tower of Hanoi rules. These functions never mutate their inputs and agree with fixtures F01-F11
/// (and the JavaScript copy in hint-server/hanoi-rules.mjs). The API calls them through an adapter;
/// nothing here knows about HTTP.
/// </summary>
public static class Rules
{
    public static GameState InitialState(Board board)
    {
        var pegs = new Dictionary<string, IReadOnlyList<int>>();
        foreach (var peg in board.Pegs)
        {
            pegs[peg] = peg == board.StartPeg
                ? Enumerable.Range(1, board.Discs).Reverse().ToArray()
                : Array.Empty<int>();
        }
        return new GameState(pegs, board.InitialMoves, 0, "playing");
    }

    public static MoveResult EvaluateMove(Board board, GameState state, MoveAction? action)
    {
        // 1. A finished game accepts nothing.
        if (state.Status != "playing") return Reject(state, "GAME_COMPLETE");

        // 2. Shape: { type: "move", from: <peg>, to: <peg> }.
        if (action is null || action.Type != "move"
            || action.From is null || !board.Pegs.Contains(action.From)
            || action.To is null || !board.Pegs.Contains(action.To))
        {
            return Reject(state, "INVALID_ACTION");
        }

        // 3. Well-shaped moves that the puzzle does not allow.
        if (action.From == action.To) return Reject(state, "SAME_PEG");
        var from = state.Pegs[action.From];
        if (from.Count == 0) return Reject(state, "EMPTY_PEG");
        var disc = from[^1];
        var to = state.Pegs[action.To];
        if (to.Count > 0 && to[^1] < disc) return Reject(state, "LARGER_ON_SMALLER");

        // 4. Move the top disc and charge one move.
        var pegs = Copy(state.Pegs);
        pegs[action.From] = from.Take(from.Count - 1).ToArray();
        pegs[action.To] = to.Append(disc).ToArray();
        var moves = state.MovesRemaining - 1;

        // 5. The win is checked before 6. the zero-budget loss (fixture F07).
        var solved = pegs[board.GoalPeg].Count == board.Discs;
        var used = board.InitialMoves - moves;
        var score = solved
            ? state.Score + board.SolveScore + (used == board.OptimalMoves ? board.OptimalBonus : 0)
            : state.Score;
        var status = solved ? "won" : moves == 0 ? "lost" : "playing";

        return new MoveResult(true, null, new GameState(pegs, moves, score, status));
    }

    private static Dictionary<string, IReadOnlyList<int>> Copy(IReadOnlyDictionary<string, IReadOnlyList<int>> pegs)
    {
        var copy = new Dictionary<string, IReadOnlyList<int>>();
        foreach (var (peg, discs) in pegs) copy[peg] = discs.ToArray();
        return copy;
    }

    private static MoveResult Reject(GameState state, string reason) =>
        new(false, reason, state with { Pegs = Copy(state.Pegs) });
}
