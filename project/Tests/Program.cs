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

Console.WriteLine($"PASS HTTP integration tests (session {id})");
return 0;
