using System.Collections.Concurrent;
using MetwallyChat.Server.Models;

namespace MetwallyChat.Server.Services;

/// <summary>
/// The entire "database" of Metwally Chat: two concurrent dictionaries in RAM.
///
/// - Users disappear the moment they disconnect.
/// - Files/images/voice notes expire after a short TTL (default 30 minutes).
/// - Restarting the server wipes everything, by design.
///
/// Because state lives in one process, the app must run as a single instance
/// (which is exactly what the free Render plan gives us).
/// </summary>
public sealed class InMemoryStore
{
    public const long MaxFileBytes = 10 * 1024 * 1024; // 10 MB per file

    private readonly ConcurrentDictionary<string, UserPresence> _users = new();
    private readonly ConcurrentDictionary<Guid, StoredFile> _files = new();
    private readonly TimeSpan _fileTtl;

    public InMemoryStore(IConfiguration configuration)
    {
        var minutes = configuration.GetValue("FILE_TTL_MINUTES", 30);
        _fileTtl = TimeSpan.FromMinutes(Math.Clamp(minutes, 1, 24 * 60));
    }

    // ---- Presence -------------------------------------------------------

    public void AddOrUpdateUser(UserPresence user) => _users[user.Id] = user;

    public bool TryGetUser(string id, out UserPresence user) =>
        _users.TryGetValue(id, out user!);

    public bool RemoveUser(string id) => _users.TryRemove(id, out _);

    public IReadOnlyList<UserPresence> GetUsers() =>
        _users.Values.OrderBy(u => u.ConnectedAt).ToList();

    public int OnlineCount => _users.Count;

    // ---- Files (RAM only) ----------------------------------------------

    public StoredFile AddFile(string fileName, string contentType, byte[] bytes)
    {
        var file = new StoredFile(
            Guid.NewGuid(), fileName, contentType, bytes,
            DateTimeOffset.UtcNow.Add(_fileTtl));
        _files[file.Id] = file;
        return file;
    }

    public bool TryGetFile(Guid id, out StoredFile file)
    {
        if (_files.TryGetValue(id, out file!) && file.ExpiresAt > DateTimeOffset.UtcNow)
            return true;

        _files.TryRemove(id, out _); // expired: drop it from RAM immediately
        file = null!;
        return false;
    }

    public int FilesInMemory => _files.Count;

    /// <summary>Removes every expired file. Called periodically in the background.</summary>
    public int CleanupExpiredFiles()
    {
        var now = DateTimeOffset.UtcNow;
        var removed = 0;
        foreach (var (id, file) in _files)
        {
            if (file.ExpiresAt <= now && _files.TryRemove(id, out _))
                removed++;
        }
        return removed;
    }
}

/// <summary>Background janitor: frees expired files from RAM every minute.</summary>
public sealed class ExpiredFileCleanupService(
    InMemoryStore store,
    ILogger<ExpiredFileCleanupService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            var removed = store.CleanupExpiredFiles();
            if (removed > 0)
                logger.LogInformation("Removed {Count} expired file(s) from RAM.", removed);
        }
    }
}
