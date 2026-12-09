using System.Text.Json.Serialization;
using Academy.Rules;

namespace Academy.Api;

/// <summary>
/// The session envelope returned by the API: a generated session ID, the board it uses and the
/// authoritative state. JSON output is camelCase: { "sessionId", "boardId", "state", "id" }, plus
/// "playerName" and "createdAt" when the game has them (games from before the leaderboard have neither,
/// so their envelopes are unchanged). Both are stored with the state in StateJson: no schema change.
/// </summary>
public sealed record Session(
    string SessionId,
    string BoardId,
    GameState State,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? PlayerName = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? CreatedAt = null)
{
    /// <summary>Alias required by API-CONTRACT.md (`id`); always equal to SessionId.</summary>
    [JsonPropertyName("id")]
    public string Id => SessionId;
}

/// <summary>Error body: { "code", "message", "requestId" }. Never contains a stack trace.</summary>
public sealed record ErrorBody(string Code, string Message, string RequestId);

/// <summary>
/// The one board this release supports (same values as fixtures/board-reference.json). The id stays
/// "reference" so the existing create route and request shape are unchanged.
/// </summary>
public static class ReferenceBoard
{
    public const string Id = "reference";

    public static readonly Board Value = new(
        Id: Id,
        Name: "Tower of Hanoi",
        Pegs: ["A", "B", "C"],
        Discs: 3,
        StartPeg: "A",
        GoalPeg: "C",
        InitialMoves: 10,
        OptimalMoves: 7,
        SolveScore: 10,
        OptimalBonus: 5);
}

/// <summary>
/// Difficulty levels. "reference" (3 discs) is unchanged and remains the default used by the fixtures,
/// the supplied scripts and the self-authored checks; the larger towers reuse the same rules.
/// Move budgets leave room for mistakes; the shortest solution for n discs is 2^n - 1 moves.
/// </summary>
public static class Boards
{
    public static readonly IReadOnlyList<Board> All =
    [
        ReferenceBoard.Value,
        new(Id: "tower-4", Name: "Tricky (4 discs)", Pegs: ["A", "B", "C"], Discs: 4, StartPeg: "A", GoalPeg: "C",
            InitialMoves: 20, OptimalMoves: 15, SolveScore: 20, OptimalBonus: 10),
        new(Id: "tower-5", Name: "Expert (5 discs)", Pegs: ["A", "B", "C"], Discs: 5, StartPeg: "A", GoalPeg: "C",
            InitialMoves: 40, OptimalMoves: 31, SolveScore: 30, OptimalBonus: 15),
    ];

    public static Board? Find(string id) => All.FirstOrDefault(b => b.Id == id);
}

/// <summary>Rule adapter contract used by the routes. It knows nothing about HTTP or storage.</summary>
public interface IGameRules
{
    GameState Start(Board board);
    MoveResult Apply(Board board, GameState state, MoveAction action);
}

/// <summary>Delegates to the Hanoi rule library and translates rule reasons to API codes.</summary>
public sealed class GameRules : IGameRules
{
    public GameState Start(Board board) => Academy.Rules.Rules.InitialState(board);

    public MoveResult Apply(Board board, GameState state, MoveAction action)
    {
        var result = Academy.Rules.Rules.EvaluateMove(board, state, action);
        // SAME_PEG, EMPTY_PEG and LARGER_ON_SMALLER are all "a well-shaped action that is not allowed here".
        var reason = result.Reason switch
        {
            null => null,
            "SAME_PEG" or "EMPTY_PEG" or "LARGER_ON_SMALLER" => "ILLEGAL_ACTION",
            "GAME_COMPLETE" => "GAME_COMPLETE",
            _ => "INVALID_REQUEST",
        };
        return result with { Reason = reason };
    }
}

/// <summary>Storage contract. Routes depend on this interface, never on a concrete store.</summary>
public interface ISessionStore
{
    Task<Session?> LoadAsync(string id);
    Task SaveAsync(Session session, bool failAfterWrite = false);
    /// <summary>Every stored session (read-only), for the leaderboard and a player's game list.</summary>
    Task<IReadOnlyList<Session>> ListAsync();
}

/// <summary>A controlled storage failure; the error middleware maps it to 500 SAVE_FAILED.</summary>
public sealed class SaveFailure(string message) : Exception(message)
{
    public SaveFailure() : this("Training failure injected after the write and before commit.") { }
}
