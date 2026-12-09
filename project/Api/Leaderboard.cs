using System.Text.RegularExpressions;
using Academy.Rules;

namespace Academy.Api;

/// <summary>One leaderboard row: a player's results across their won games.</summary>
public sealed record LeaderboardEntry(
    int Rank, string Player, int Wins, int GoldStars, int BlueStars, int TotalScore, int BestScore, int Games);

/// <summary>GET /api/leaderboard response.</summary>
public sealed record LeaderboardView(string BoardId, IReadOnlyList<LeaderboardEntry> Entries);

/// <summary>One of a player's games, for "My games" (resume by game ID).</summary>
public sealed record PlayerGame(string SessionId, string BoardId, string Status, int MovesRemaining, int Score,
    string? Star, string? CreatedAt);

/// <summary>
/// Player names and the leaderboard. There are no accounts: a name is a label chosen by the player, so it is
/// validated (length and characters) but never treated as identity or authorisation. Names are not logged.
/// Stars, per won game: gold when solved in the shortest number of moves, otherwise blue (won within the budget).
/// </summary>
public static partial class Leaderboard
{
    public const int MaxNameLength = 20;
    public const int MaxEntries = 10;

    [GeneratedRegex(@"^[\p{L}\p{N} ._'-]+$")]
    private static partial Regex AllowedName();

    /// <summary>
    /// Normalises a requested name: trims and collapses spaces. Returns null for "no name" (guest) and
    /// false for a name that is too long or uses characters other than letters, digits, space . _ ' -.
    /// </summary>
    public static bool TryNormaliseName(string? raw, out string? name)
    {
        name = null;
        if (raw is null) return true;
        var trimmed = Regex.Replace(raw.Trim(), @"\s+", " ");
        if (trimmed.Length == 0) return true;
        if (trimmed.Length > MaxNameLength || !AllowedName().IsMatch(trimmed)) return false;
        name = trimmed;
        return true;
    }

    /// <summary>"gold", "blue" or null (not won) for one game.</summary>
    public static string? StarFor(Session session, Board board)
    {
        if (session.State.Status != "won") return null;
        var used = board.InitialMoves - session.State.MovesRemaining;
        return used == board.OptimalMoves ? "gold" : "blue";
    }

    /// <summary>
    /// Ranks named players by total score of their wins, then gold stars, then wins, then name.
    /// Guest games (no name) are not included. Names compare case-insensitively.
    /// </summary>
    public static LeaderboardView Build(IEnumerable<Session> sessions, string? boardId)
    {
        var rows = sessions
            .Where(s => s.PlayerName is not null && (boardId is null || s.BoardId == boardId))
            .Select(s => (Session: s, Board: Boards.Find(s.BoardId)))
            .Where(x => x.Board is not null)
            .GroupBy(x => x.Session.PlayerName!, StringComparer.OrdinalIgnoreCase)
            .Select(g =>
            {
                var wins = g.Where(x => x.Session.State.Status == "won").ToList();
                var stars = wins.Select(x => StarFor(x.Session, x.Board!)).ToList();
                return new
                {
                    Player = g.First().Session.PlayerName!,
                    Games = g.Count(),
                    Wins = wins.Count,
                    Gold = stars.Count(s => s == "gold"),
                    Blue = stars.Count(s => s == "blue"),
                    Total = wins.Sum(x => x.Session.State.Score),
                    Best = wins.Count == 0 ? 0 : wins.Max(x => x.Session.State.Score),
                };
            })
            .Where(p => p.Wins > 0)
            .OrderByDescending(p => p.Total).ThenByDescending(p => p.Gold).ThenByDescending(p => p.Wins)
            .ThenBy(p => p.Player, StringComparer.OrdinalIgnoreCase)
            .Take(MaxEntries)
            .Select((p, i) => new LeaderboardEntry(i + 1, p.Player, p.Wins, p.Gold, p.Blue, p.Total, p.Best, p.Games))
            .ToList();
        return new LeaderboardView(boardId ?? "all", rows);
    }

    /// <summary>A player's games, newest first (games without a creation time last).</summary>
    public static IReadOnlyList<PlayerGame> GamesOf(IEnumerable<Session> sessions, string player, int limit = 10) =>
        sessions
            .Where(s => string.Equals(s.PlayerName, player, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(s => s.CreatedAt ?? "")
            .Take(limit)
            .Select(s => new PlayerGame(s.SessionId, s.BoardId, s.State.Status, s.State.MovesRemaining, s.State.Score,
                Boards.Find(s.BoardId) is { } b ? StarFor(s, b) : null, s.CreatedAt))
            .ToList();
}
