# Tower of Hanoi: one container for Render (or any Docker host).
#
# Runs both parts of the game in one container:
#   - the ASP.NET Core API + browser app (project/Api), listening on $PORT (Render sets it; 8080 otherwise)
#   - the hint server (project/hint-server, Node 22), on 127.0.0.1:5056 inside the container only
# Games and the leaderboard are stored in SQLite at $GAME_DB (default /data/game.db). On Render, attach a
# persistent disk at /data to keep them across restarts and deploys; without a disk they reset on restart.
#
#   docker build -t hanoi .
#   docker run -p 8080:8080 -v hanoi-data:/data hanoi      # then open http://localhost:8080/

# ---- build: compile and publish the .NET API (rules, storage, wwwroot) ----
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Restore first (cached until a project file changes), then publish.
COPY project/global.json ./
COPY project/Rules/Rules.csproj Rules/
COPY project/Api/Api.csproj Api/
RUN dotnet restore Api/Api.csproj
COPY project/Rules/ Rules/
COPY project/Api/ Api/
RUN dotnet publish Api/Api.csproj -c Release --no-restore -o /out

# ---- runtime: ASP.NET Core + Node 22 for the hint server ----
FROM mcr.microsoft.com/dotnet/aspnet:10.0
COPY --from=node:22-bookworm-slim /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=build /out ./
COPY project/hint-server/server.mjs project/hint-server/hanoi-rules.mjs ./hint-server/

ENV STORE=sqlite \
    GAME_DB=/data/game.db \
    HINT_MODE=success \
    HINT_PORT=5056 \
    HINT_URL=http://127.0.0.1:5056 \
    LAB_ENV=render
EXPOSE 8080

# Runs as root so it can write to a mounted persistent disk (/data) whatever its ownership.
# Start: explicit migration on the database, the hint server in the background, then the API in the
# foreground (exec, so it receives the platform's stop signal and shuts down cleanly).
CMD ["sh", "-c", "set -e; mkdir -p \"$(dirname \"$GAME_DB\")\"; dotnet Api.dll --migrate; node hint-server/server.mjs & exec dotnet Api.dll --urls \"http://0.0.0.0:${PORT:-8080}\""]
