using System.Text.Json;
using System.Text.Json.Nodes;
using Academy.Rules;

namespace Academy.Api;

/// <summary>HTTP handlers. Routes parse bodies and choose responses; rules and storage are injected.</summary>
public static class Routes
{
    public static void Map(WebApplication app)
    {
        app.MapGet("/api/boards", ListBoards);
        app.MapGet("/api/boards/{id}", GetBoard);
        app.MapPost("/api/sessions", Create);
        app.MapGet("/api/sessions/{id}", Get);
        app.MapPost("/api/sessions/{id}/actions", Act);
        app.MapPost("/api/sessions/{id}/hint", Hint);
        app.MapGet("/api/leaderboard", GetLeaderboard);
        app.MapGet("/api/players/{name}/games", GetPlayerGames);
    }

    /// <summary>GET /api/leaderboard[?boardId=reference|tower-4|tower-5] -> top named players by total score.</summary>
    public static async Task<IResult> GetLeaderboard(HttpContext context, ISessionStore store, string? boardId = null)
    {
        if (boardId is not null && Boards.Find(boardId) is null) return Error(context, 404, "NOT_FOUND", "Board not found");
        return Results.Json(Leaderboard.Build(await store.ListAsync(), boardId), SessionMapping.Json);
    }

    /// <summary>GET /api/players/{name}/games -> that player's games, newest first (to resume by game ID).</summary>
    public static async Task<IResult> GetPlayerGames(string name, HttpContext context, ISessionStore store)
    {
        if (!Leaderboard.TryNormaliseName(name, out var player) || player is null)
            return Error(context, 400, "INVALID_REQUEST", NameRule);
        return Results.Json(Leaderboard.GamesOf(await store.ListAsync(), player), SessionMapping.Json);
    }

    private const string NameRule = "playerName must be up to 20 letters, digits, spaces or . _ ' -";

    /// <summary>GET /api/boards -> the difficulty levels, easiest first.</summary>
    public static IResult ListBoards() => Results.Json(Boards.All, SessionMapping.Json);

    public static IResult GetBoard(string id, HttpContext context) =>
        Boards.Find(id) is { } board
            ? Results.Json(board, SessionMapping.Json)
            : Error(context, 404, "NOT_FOUND", "Board not found");

    /// <summary>
    /// POST /api/sessions { "boardId": "reference" | "tower-4" | "tower-5", "playerName"?: "Ada" } -> 201 + envelope.
    /// Without a playerName (or with an empty one) the game is a guest game and is not on the leaderboard.
    /// </summary>
    public static async Task<IResult> Create(HttpContext context, IGameRules rules, ISessionStore store)
    {
        // Supplied board validation.
        var body = await RequestParser.ReadObjectAsync(context);
        if (body is null) return Error(context, 400, "INVALID_REQUEST", "Body must be a JSON object.");
        if (!RequestParser.TryGetString(body.Value, "boardId", out var boardId))
            return Error(context, 400, "INVALID_REQUEST", "boardId must be a string.");
        if (Boards.Find(boardId) is not { } board) return Error(context, 404, "NOT_FOUND", "Board not found");
        Telemetry.Tag("boardId", board.Id);

        string? rawName = null;
        if (body.Value.TryGetProperty("playerName", out var nameProp) && nameProp.ValueKind != JsonValueKind.Null)
        {
            if (nameProp.ValueKind != JsonValueKind.String) return Error(context, 400, "INVALID_REQUEST", NameRule);
            rawName = nameProp.GetString();
        }
        if (!Leaderboard.TryNormaliseName(rawName, out var playerName))
            return Error(context, 400, "INVALID_REQUEST", NameRule);
        Telemetry.Tag("named", playerName is not null); // whether the game is on the leaderboard; never the name

        var session = new Session(Guid.NewGuid().ToString("N"), boardId, rules.Start(board), playerName,
            DateTimeOffset.UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"));

        await store.SaveAsync(session);
        return Results.Created($"/api/sessions/{session.SessionId}", session);
    }

    /// <summary>GET /api/sessions/{id} -> 200 envelope or 404 NOT_FOUND.</summary>
    public static async Task<IResult> Get(string id, HttpContext context, ISessionStore store)
    {
        var session = await store.LoadAsync(id);
        return session is null
            ? Error(context, 404, "NOT_FOUND", "Session not found")
            : Results.Ok(session);
    }

    /// <summary>POST /api/sessions/{id}/actions { "type": "move", "from": "A", "to": "C" }.</summary>
    public static async Task<IResult> Act(
        string id, HttpContext context, IGameRules rules, ISessionStore store, TrainingFailures failures)
    {
        // Input-shape validation: string type "move" and two known peg names (every board uses A, B, C).
        var pegs = ReferenceBoard.Value.Pegs;
        var body = await RequestParser.ReadObjectAsync(context);
        if (body is null
            || !RequestParser.TryGetString(body.Value, "type", out var type) || type != "move"
            || !RequestParser.TryGetString(body.Value, "from", out var from) || !pegs.Contains(from)
            || !RequestParser.TryGetString(body.Value, "to", out var to) || !pegs.Contains(to))
        {
            return Error(context, 400, "INVALID_REQUEST", "Expected { \"type\": \"move\", \"from\": \"A|B|C\", \"to\": \"A|B|C\" }.");
        }

        // Supplied load of the authoritative session.
        var session = await store.LoadAsync(id);
        if (session is null) return Error(context, 404, "NOT_FOUND", "Session not found");

        // Supplied training-failure flag (TRAINING_FAILURES=1 and X-Training-Failure: after-write).
        var failAfterWrite = failures.Requested(context);

        var board = Boards.Find(session.BoardId) ?? ReferenceBoard.Value;
        Telemetry.Tag("boardId", board.Id);
        Telemetry.Tag("move", $"{from}-{to}");
        var result = rules.Apply(board, session.State, new MoveAction(type, from, to));

        if (!result.Accepted) return Error(context, 409, result.Reason!, "Move rejected; confirmed state is unchanged.");

        var updated = session with { State = result.State };
        await store.SaveAsync(updated, failAfterWrite);
        // Tagged only after the save committed, so a failed save never reports a win.
        Telemetry.Tag("gameStatus", updated.State.Status);
        Telemetry.Tag("movesRemaining", updated.State.MovesRemaining);
        Telemetry.Tag("score", updated.State.Score);
        return Results.Ok(updated);
    }

    /// <summary>
    /// POST /api/sessions/{id}/hint: loads the authoritative session and forwards only that board and
    /// state to the Hanoi hint server. Any client-supplied state in the body is ignored. Advice never
    /// applies an action, so nothing is saved here.
    /// </summary>
    public static async Task<IResult> Hint(string id, HttpContext context, ISessionStore store, HintClient hints)
    {
        var session = await store.LoadAsync(id);
        if (session is null) return Error(context, 404, "NOT_FOUND", "Session not found");

        var board = Boards.Find(session.BoardId) ?? ReferenceBoard.Value;
        Telemetry.Tag("boardId", board.Id);
        var stateVersion = board.InitialMoves - session.State.MovesRemaining;
        var reply = await hints.AskAsync(board, session.State, stateVersion, context.TraceIdentifier);
        if (reply is null)
            return Error(context, 503, "HINT_UNAVAILABLE", "The hint service is unavailable; game state is unchanged.");

        Telemetry.Tag("hintSource", reply["source"] is JsonValue source && source.TryGetValue<string>(out var s) ? s : "unknown"); // model | fallback
        reply["requestId"] = context.TraceIdentifier;
        return Results.Json(reply);
    }

    /// <summary>Every error carries code, message and the request's correlation ID.</summary>
    public static IResult Error(HttpContext context, int status, string code, string message)
    {
        Telemetry.Tag("code", code); // ILLEGAL_ACTION, INVALID_REQUEST, GAME_COMPLETE, NOT_FOUND, SAVE_FAILED, …
        return Results.Json(new ErrorBody(code, message, context.TraceIdentifier), SessionMapping.Json, statusCode: status);
    }
}

/// <summary>Supplied parser: reads a JSON object body and checks field kinds.</summary>
public static class RequestParser
{
    public static async Task<JsonElement?> ReadObjectAsync(HttpContext context)
    {
        try
        {
            using var doc = await JsonDocument.ParseAsync(context.Request.Body);
            return doc.RootElement.ValueKind == JsonValueKind.Object ? doc.RootElement.Clone() : null;
        }
        catch (JsonException)
        {
            return null; // broken JSON (for example a lone "{") is a 400, not a 500
        }
    }

    public static bool TryGetString(JsonElement body, string name, out string value)
    {
        value = "";
        if (!body.TryGetProperty(name, out var prop) || prop.ValueKind != JsonValueKind.String) return false;
        value = prop.GetString()!;
        return true;
    }
}
