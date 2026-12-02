namespace Academy.Rules;

// Records give value semantics and `with` copies. External JSON uses camelCase
// (movesRemaining); the C# properties stay PascalCase (MovesRemaining). Peg names (A, B, C) are
// dictionary keys, so they keep their case in JSON.

/// <summary>The fixed Tower of Hanoi setup: peg names, disc count, move budget and scoring.</summary>
public sealed record Board(
    string Id,
    string Name,
    IReadOnlyList<string> Pegs,
    int Discs,
    string StartPeg,
    string GoalPeg,
    int InitialMoves,
    int OptimalMoves,
    int SolveScore,
    int OptimalBonus);

/// <summary>
/// Game state. Each peg lists its discs bottom first, so the top disc is the last item
/// (start: A = [3, 2, 1]). Disc 1 is the smallest.
/// </summary>
public sealed record GameState(
    IReadOnlyDictionary<string, IReadOnlyList<int>> Pegs,
    int MovesRemaining,
    int Score,
    string Status);

/// <summary>An action as received: every field may be missing or wrong.</summary>
public sealed record MoveAction(string? Type, string? From, string? To);

/// <summary>Result of evaluating one action. A rejection carries a reason and an unchanged copy.</summary>
public sealed record MoveResult(bool Accepted, string? Reason, GameState State);
