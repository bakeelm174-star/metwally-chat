# syntax=docker/dockerfile:1
# ---- Build stage -------------------------------------------------------
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src

# Restore first (better layer caching): only the project file changes rarely.
COPY src/MetwallyChat.Server/MetwallyChat.Server.csproj src/MetwallyChat.Server/
RUN dotnet restore src/MetwallyChat.Server/MetwallyChat.Server.csproj

COPY src/ src/
RUN dotnet publish src/MetwallyChat.Server/MetwallyChat.Server.csproj \
      -c Release -o /app --no-restore

# ---- Runtime stage -----------------------------------------------------
FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app

COPY --from=build /app .

# Run as the non-root user that ships with the ASP.NET Core image.
USER $APP_UID

# Render injects PORT at runtime; Program.cs binds to 0.0.0.0:$PORT.
# The default below only matters for plain `docker run`.
ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "MetwallyChat.Server.dll"]
