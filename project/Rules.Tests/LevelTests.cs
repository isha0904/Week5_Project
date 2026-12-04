using Academy.Rules;
using Xunit;

namespace Academy.Rules.Tests;

/// <summary>The same rules on larger towers (difficulty levels): start layout, shortest win, bonus, budget.</summary>
public class LevelTests
{
    private static Board Tower(int discs, int moves, int solve, int bonus) =>
        new($"tower-{discs}", $"{discs} discs", ["A", "B", "C"], discs, "A", "C", moves, (1 << discs) - 1, solve, bonus);

    /// <summary>The classic recursive solution: 2^n - 1 moves.</summary>
    private static IEnumerable<(string From, string To)> Optimal(int n, string from, string to, string via)
    {
        if (n == 0) yield break;
        foreach (var m in Optimal(n - 1, from, via, to)) yield return m;
        yield return (from, to);
        foreach (var m in Optimal(n - 1, via, to, from)) yield return m;
    }

    [Theory]
    [InlineData(4, 20, 20, 10)]
    [InlineData(5, 40, 30, 15)]
    public void StartsWithTheWholeTowerOnA(int discs, int moves, int solve, int bonus)
    {
        var state = Rules.InitialState(Tower(discs, moves, solve, bonus));
        Assert.Equal(Enumerable.Range(1, discs).Reverse(), state.Pegs["A"]);
        Assert.Empty(state.Pegs["B"]);
        Assert.Empty(state.Pegs["C"]);
        Assert.Equal(moves, state.MovesRemaining);
    }

    [Theory]
    [InlineData(4, 20, 20, 10)]
    [InlineData(5, 40, 30, 15)]
    public void ShortestSolutionWinsWithTheBonus(int discs, int moves, int solve, int bonus)
    {
        var board = Tower(discs, moves, solve, bonus);
        var state = Rules.InitialState(board);
        foreach (var (from, to) in Optimal(discs, "A", "C", "B"))
        {
            var result = Rules.EvaluateMove(board, state, new MoveAction("move", from, to));
            Assert.True(result.Accepted, $"{from}->{to} was rejected: {result.Reason}");
            state = result.State;
        }
        Assert.Equal("won", state.Status);
        Assert.Equal(solve + bonus, state.Score);
        Assert.Equal(moves - board.OptimalMoves, state.MovesRemaining);
        Assert.Equal(Enumerable.Range(1, discs).Reverse(), state.Pegs["C"]);
    }

    [Fact]
    public void RunningOutOfMovesOnALargerTowerLoses()
    {
        var board = Tower(4, 2, 20, 10);
        var state = Rules.InitialState(board);
        state = Rules.EvaluateMove(board, state, new MoveAction("move", "A", "B")).State;
        state = Rules.EvaluateMove(board, state, new MoveAction("move", "B", "A")).State;
        Assert.Equal("lost", state.Status);
        Assert.Equal("GAME_COMPLETE", Rules.EvaluateMove(board, state, new MoveAction("move", "A", "B")).Reason);
    }
}
