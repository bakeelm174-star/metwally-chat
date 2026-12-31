namespace MetwallyChat.Server.Models;

/// <summary>
/// A temporary user. The id is the SignalR connection id: it exists only
/// while the browser tab / app is connected and is never persisted.
/// </summary>
public sealed record UserPresence(
    string Id,
    string Name,
    string Status,
    DateTimeOffset ConnectedAt);

/// <summary>One chat message (text, image, file or voice note).</summary>
public sealed record ChatMessage(
    string Id,
    string SenderId,
    string SenderName,
    string RecipientId,          // "all" = general room, otherwise a user id
    string Kind,                 // text | image | file | voice
    string? Text,
    string? FileId,
    string? FileUrl,
    string? FileName,
    string? ContentType,
    long Size,
    DateTimeOffset SentAt);

/// <summary>
/// Bytes of an uploaded image/file/voice note, held in RAM only until
/// <see cref="ExpiresAt"/>. Nothing is ever written to disk.
/// </summary>
public sealed record StoredFile(
    Guid Id,
    string FileName,
    string ContentType,
    byte[] Bytes,
    DateTimeOffset ExpiresAt);
