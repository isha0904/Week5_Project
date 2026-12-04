using System.Net.Http.Json;
using System.Text;
using System.Text.Json.Nodes;
using static FixtureSupport;

// HTTP integration tests: routing, JSON parsing, dependency injection, the real rule library and the
// SQLite store, through a real local Kestrel process. Run with run.py (it supplies BASE_URL).

var client = CreateClient();

// --- Accepted flow ------------------------------------------------------------------------------
var created = await client.PostAsJsonAsync("/api/sessions", new { boardId = "reference" });
Check((int)created.StatusCode == 201, "create returns 201");
var session = await ReadJsonAsync(created);
var id = session["sessionId"]!.GetValue<string>();
Check(JsonNode.DeepEquals(session["state"], FixtureState("F01")), "created state equals F01");

var first = await MoveAsync(client, id, "A", "C");
Check((int)first.StatusCode == 200, "legal A->C returns 200");
var confirmed = await ReadJsonAsync(first);
Check(JsonNode.DeepEquals(confirmed["state"], FixtureState("F02")), "A->C state equals F02");
Check(Peg(confirmed, "C").SequenceEqual([1]), "A->C puts disc 1 on C");
Check(confirmed["state"]!["movesRemaining"]!.GetValue<int>() == 9, "A->C leaves nine moves");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "subsequent GET equals the confirmed envelope");

// --- Rejected flow ------------------------------------------------------------------------------
// A->C again would put disc 2 on disc 1: 409 ILLEGAL_ACTION and nothing stored changes.
var larger = await MoveAsync(client, id, "A", "C");
Check((int)larger.StatusCode == 409, "disc 2 onto disc 1 returns 409");
CheckError(await ReadJsonAsync(larger), "ILLEGAL_ACTION", "disc 2 onto disc 1");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after the larger-on-smaller move equals the confirmed envelope");

// B is empty after A->C: moving from it is a rule rejection, not an input error.
var empty = await MoveAsync(client, id, "B", "A");
Check((int)empty.StatusCode == 409, "move from empty peg B returns 409");
CheckError(await ReadJsonAsync(empty), "ILLEGAL_ACTION", "move from empty peg B");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after the empty-peg move equals the confirmed envelope");

// Raw "{" cannot be produced by serialising an object, so StringContent is used.
var malformed = await client.PostAsync($"/api/sessions/{id}/actions",
    new StringContent("{", Encoding.UTF8, "application/json"));
Check((int)malformed.StatusCode == 400, "malformed JSON returns 400");
CheckError(await ReadJsonAsync(malformed), "INVALID_REQUEST", "malformed JSON");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after malformed JSON equals the confirmed envelope");

// A well-formed body with an unknown peg is input, not a rule: 400.
var unknown = await MoveAsync(client, id, "A", "D");
Check((int)unknown.StatusCode == 400, "unknown peg 'D' returns 400");
CheckError(await ReadJsonAsync(unknown), "INVALID_REQUEST", "unknown peg");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after the unknown peg is unchanged");

// The old treasure-hunt action shape is no longer accepted.
var oldShape = await client.PostAsJsonAsync($"/api/sessions/{id}/actions", new { type = "move", direction = "east" });
Check((int)oldShape.StatusCode == 400, "treasure-hunt direction body returns 400");
CheckError(await ReadJsonAsync(oldShape), "INVALID_REQUEST", "treasure-hunt direction body");
Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after the direction body is unchanged");

// --- Supplied atomic save check (only when the host runs with TRAINING_FAILURES=1) ---------------
if (Environment.GetEnvironmentVariable("TRAINING_FAILURES") == "1")
{
    var request = new HttpRequestMessage(HttpMethod.Post, $"/api/sessions/{id}/actions")
    {
        Content = JsonContent.Create(new { type = "move", from = "A", to = "B" }),
    };
    request.Headers.Add("X-Training-Failure", "after-write");
    var failed = await client.SendAsync(request);
    Check((int)failed.StatusCode == 500, "after-write failure returns 500");
    CheckError(await ReadJsonAsync(failed), "SAVE_FAILED", "after-write failure");
    Check(JsonNode.DeepEquals(confirmed, await GetSessionAsync(client, id)), "GET after SAVE_FAILED keeps every confirmed field");
}

// --- Completed game -----------------------------------------------------------------------------
// The rest of the 7-move line wins with the optimal bonus; after that, no action changes storage.
foreach (var (from, to) in new[] { ("A", "B"), ("C", "B"), ("A", "C"), ("B", "A"), ("B", "C"), ("A", "C") })
{
    var step = await MoveAsync(client, id, from, to);
    Check((int)step.StatusCode == 200, $"{from}->{to} returns 200");
}
var won = await GetSessionAsync(client, id);
Check(won["state"]!["status"]!.GetValue<string>() == "won", "7-move line: status won");
Check(won["state"]!["score"]!.GetValue<int>() == 15, "7-move line: score 15 (optimal bonus)");
Check(Peg(won, "C").SequenceEqual([3, 2, 1]), "7-move line: all discs on C");

var afterWin = await MoveAsync(client, id, "C", "A");
Check((int)afterWin.StatusCode == 409, "move after the win returns 409");
CheckError(await ReadJsonAsync(afterWin), "GAME_COMPLETE", "move after the win");
Check(JsonNode.DeepEquals(won, await GetSessionAsync(client, id)), "GET after the completed-game move is unchanged");

// --- Difficulty levels ----------------------------------------------------------------------------
var boards = await ReadJsonAsync(await client.GetAsync("/api/boards"));
Check(boards.AsArray().Select(b => b!["id"]!.GetValue<string>()).SequenceEqual(["reference", "tower-4", "tower-5"]),
    "GET /api/boards lists reference, tower-4, tower-5");
var unknownBoard = await client.PostAsJsonAsync("/api/sessions", new { boardId = "tower-9" });
Check((int)unknownBoard.StatusCode == 404, "unknown board returns 404");
CheckError(await ReadJsonAsync(unknownBoard), "NOT_FOUND", "unknown board");

var four = await client.PostAsJsonAsync("/api/sessions", new { boardId = "tower-4" });
Check((int)four.StatusCode == 201, "create tower-4 returns 201");
var fourSession = await ReadJsonAsync(four);
var fourId = fourSession["sessionId"]!.GetValue<string>();
Check(Peg(fourSession, "A").SequenceEqual([4, 3, 2, 1]) && fourSession["state"]!["movesRemaining"]!.GetValue<int>() == 20,
    "tower-4 starts with A[4,3,2,1] and 20 moves");

static IEnumerable<(string, string)> Optimal(int n, string from, string to, string via) =>
    n == 0 ? [] : Optimal(n - 1, from, via, to).Append((from, to)).Concat(Optimal(n - 1, via, to, from));

var fourMoves = 0;
foreach (var (from, to) in Optimal(4, "A", "C", "B"))
{
    var step = await MoveAsync(client, fourId, from, to);
    if ((int)step.StatusCode == 200) fourMoves++;
}
var fourWon = await GetSessionAsync(client, fourId);
Check(fourMoves == 15, "tower-4: all 15 shortest-solution moves accepted");
Check(fourWon["state"]!["status"]!.GetValue<string>() == "won" && fourWon["state"]!["score"]!.GetValue<int>() == 30,
    "tower-4: won with score 30 (20 + 10 bonus)");
var fourHint = await client.PostAsJsonAsync($"/api/sessions/{fourId}/hint", new { });
Check((int)fourHint.StatusCode == 200, "tower-4: hint after the win returns 200");
Check(JsonNode.DeepEquals(fourWon, await GetSessionAsync(client, fourId)), "tower-4: hint did not change stored state");

Console.WriteLine($"PASS HTTP integration tests (session {id})");
return 0;
