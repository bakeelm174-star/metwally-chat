using MetwallyChat.Server.Hubs;
using MetwallyChat.Server.Services;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);

// Render (and most PaaS hosts) tell the app which port to listen on.
var port = Environment.GetEnvironmentVariable("PORT");
if (!string.IsNullOrWhiteSpace(port))
    builder.WebHost.UseUrls($"http://0.0.0.0:{port}");

// All state lives in RAM: one singleton store, no database anywhere.
builder.Services.AddSingleton<InMemoryStore>();
builder.Services.AddHostedService<ExpiredFileCleanupService>();

builder.Services.AddSignalR(options =>
{
    // A 10 MB file travels as ~13.4 MB of base64 inside one hub message.
    options.MaximumReceiveMessageSize = 16 * 1024 * 1024;
    options.KeepAliveInterval = TimeSpan.FromSeconds(15);
    options.ClientTimeoutInterval = TimeSpan.FromSeconds(60);
});

var app = builder.Build();

// Behind Render's HTTPS proxy: honour X-Forwarded-* so URLs/schemes are right.
app.UseForwardedHeaders(new ForwardedHeadersOptions
{
    ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto
});

app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = ctx =>
    {
        // The service worker and HTML must never be stuck in an old cache.
        var name = ctx.File.Name;
        if (name is "service-worker.js" or "index.html")
            ctx.Context.Response.Headers.CacheControl = "no-cache";
    }
});

app.MapHub<ChatHub>("/hubs/chat");

// PWA icons are embedded in the app (see Services/AppIcons.cs).
app.MapGet("/icons/icon-192.png", () => Results.File(AppIcons.Icon192, "image/png"));
app.MapGet("/icons/icon-512.png", () => Results.File(AppIcons.Icon512, "image/png"));
app.MapGet("/audio/welcome.mp3", () => Results.File(WelcomeAudio.Mp3, "audio/mpeg"));
app.MapGet("/qr.png", () => Results.File(QrCode.Png, "image/png"));

app.MapGet("/health", (InMemoryStore store) => Results.Ok(new
{
    status = "ok",
    onlineUsers = store.OnlineCount,
    filesInMemory = store.FilesInMemory,
    utc = DateTimeOffset.UtcNow
}));

// ICE servers for WebRTC. STUN is enough on most networks; set TURN_URL /
// TURN_USERNAME / TURN_CREDENTIAL in the environment for strict NATs.
app.MapGet("/api/config", (IConfiguration config) =>
{
    var iceServers = new List<object>
    {
        new { urls = new[] { "stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302" } }
    };

    var turnUrl = config["TURN_URL"];
    if (!string.IsNullOrWhiteSpace(turnUrl))
    {
        iceServers.Add(new
        {
            urls = new[] { turnUrl },
            username = config["TURN_USERNAME"] ?? string.Empty,
            credential = config["TURN_CREDENTIAL"] ?? string.Empty
        });
    }
    else
    {
        // Free public TURN relay (Open Relay Project) as a fallback so calls
        // can connect through strict mobile NATs where STUN alone fails.
        // Override with TURN_URL / TURN_USERNAME / TURN_CREDENTIAL in production.
        iceServers.Add(new
        {
            urls = new[]
            {
                "turn:openrelay.metered.ca:80",
                "turn:openrelay.metered.ca:443",
                "turn:openrelay.metered.ca:443?transport=tcp",
                "turns:openrelay.metered.ca:443?transport=tcp"
            },
            username = "openrelayproject",
            credential = "openrelayproject"
        });
    }

    return Results.Ok(new { iceServers, maxFileBytes = InMemoryStore.MaxFileBytes });
});

// Files are served straight from RAM and vanish when they expire.
app.MapGet("/api/files/{id:guid}", (Guid id, InMemoryStore store) =>
    store.TryGetFile(id, out var file)
        ? Results.File(file.Bytes, file.ContentType, file.FileName)
        : Results.NotFound(new { error = "This file has expired or never existed." }));

app.MapFallbackToFile("index.html");

app.Run();
