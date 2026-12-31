using MetwallyChat.Server.Models;
using MetwallyChat.Server.Services;
using Microsoft.AspNetCore.SignalR;

namespace MetwallyChat.Server.Hubs;

/// <summary>
/// Real-time hub. One hub carries everything:
///   presence  -> Register / SetStatus / UsersUpdated
///   messaging -> SendText / SendFile / Typing
///   calls     -> StartCall / AnswerCall / SendIceCandidate / RejectCall / EndCall
///                (this is only WebRTC *signalling*; the actual audio/video
///                 flows peer-to-peer between the two browsers and never
///                 touches this server)
/// </summary>
public sealed class ChatHub(InMemoryStore store) : Hub
{
    public const string GeneralRoom = "all";
    private const int MaxNameLength = 30;
    private const int MaxTextLength = 4000;

    // ---- Presence -------------------------------------------------------

    /// <summary>Temporary login: pick a display name, no account, no password.</summary>
    public async Task<UserPresence> Register(string name)
    {
        name = (name ?? string.Empty).Trim();
        if (name.Length is < 2 or > MaxNameLength)
            throw new HubException($"Name must be between 2 and {MaxNameLength} characters.");

        var user = new UserPresence(Context.ConnectionId, name, "online", DateTimeOffset.UtcNow);
        store.AddOrUpdateUser(user);

        await Clients.All.SendAsync("UsersUpdated", store.GetUsers());
        await Clients.Others.SendAsync("UserJoined", user);
        return user;
    }

    public async Task SetStatus(string status)
    {
        var me = RequireUser();
        status = status is "online" or "away" or "busy" ? status : "online";
        store.AddOrUpdateUser(me with { Status = status });
        await Clients.All.SendAsync("UsersUpdated", store.GetUsers());
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        if (store.TryGetUser(Context.ConnectionId, out var user))
        {
            store.RemoveUser(Context.ConnectionId);
            await Clients.All.SendAsync("UsersUpdated", store.GetUsers());
            await Clients.All.SendAsync("UserLeft", user);
        }
        await base.OnDisconnectedAsync(exception);
    }

    // ---- Messaging ------------------------------------------------------

    public async Task SendText(string recipientId, string text)
    {
        var me = RequireUser();
        text = (text ?? string.Empty).Trim();
        if (text.Length == 0) return;
        if (text.Length > MaxTextLength)
            throw new HubException($"Message is too long (max {MaxTextLength} characters).");

        var message = new ChatMessage(
            Guid.NewGuid().ToString("N"), me.Id, me.Name, NormalizeRecipient(recipientId),
            "text", text, null, null, null, null, 0, DateTimeOffset.UtcNow);

        await DeliverAsync(message);
    }

    /// <summary>
    /// Images, files and voice notes arrive as base64, are decoded into RAM,
    /// and are then served from /api/files/{id} until they expire.
    /// </summary>
    public async Task SendFile(
        string recipientId, string fileName, string contentType, string base64Data, string kind)
    {
        var me = RequireUser();

        kind = kind is "image" or "voice" ? kind : "file";
        fileName = SanitizeFileName(fileName);
        contentType = string.IsNullOrWhiteSpace(contentType)
            ? "application/octet-stream"
            : contentType.Trim();

        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(base64Data ?? string.Empty);
        }
        catch (FormatException)
        {
            throw new HubException("The uploaded data is not valid.");
        }

        if (bytes.Length == 0)
            throw new HubException("The file is empty.");
        if (bytes.Length > InMemoryStore.MaxFileBytes)
            throw new HubException($"File is too large (max {InMemoryStore.MaxFileBytes / (1024 * 1024)} MB).");

        var stored = store.AddFile(fileName, contentType, bytes);

        var message = new ChatMessage(
            Guid.NewGuid().ToString("N"), me.Id, me.Name, NormalizeRecipient(recipientId),
            kind, null, stored.Id.ToString(), $"/api/files/{stored.Id}",
            fileName, contentType, bytes.LongLength, DateTimeOffset.UtcNow);

        await DeliverAsync(message);
    }

    public async Task Typing(string recipientId, bool isTyping)
    {
        var me = RequireUser();
        recipientId = NormalizeRecipient(recipientId);
        if (recipientId == GeneralRoom)
            await Clients.Others.SendAsync("Typing", me.Id, me.Name, recipientId, isTyping);
        else
            await Clients.Client(recipientId)
                .SendAsync("Typing", me.Id, me.Name, recipientId, isTyping);
    }

    /// <summary>Read receipt: tell the sender their private message was seen.</summary>
    public async Task MarkRead(string messageId, string senderId)
    {
        var me = RequireUser();
        if (store.TryGetUser(senderId, out _))
            await Clients.Client(senderId).SendAsync("MessageRead", messageId, me.Id);
    }

    /// <summary>Edit one of my own text messages (relayed live, nothing stored).</summary>
    public async Task EditMessage(string messageId, string recipientId, string newText)
    {
        var me = RequireUser();
        newText = (newText ?? string.Empty).Trim();
        if (newText.Length == 0 || newText.Length > MaxTextLength) return;
        recipientId = NormalizeRecipient(recipientId);
        if (recipientId == GeneralRoom)
            await Clients.All.SendAsync("MessageEdited", messageId, me.Id, newText);
        else
        {
            await Clients.Client(recipientId).SendAsync("MessageEdited", messageId, me.Id, newText);
            await Clients.Caller.SendAsync("MessageEdited", messageId, me.Id, newText);
        }
    }

    /// <summary>Delete one of my own messages for everyone in the conversation.</summary>
    public async Task DeleteMessage(string messageId, string recipientId)
    {
        var me = RequireUser();
        recipientId = NormalizeRecipient(recipientId);
        if (recipientId == GeneralRoom)
            await Clients.All.SendAsync("MessageDeleted", messageId, me.Id);
        else
        {
            await Clients.Client(recipientId).SendAsync("MessageDeleted", messageId, me.Id);
            await Clients.Caller.SendAsync("MessageDeleted", messageId, me.Id);
        }
    }

    // ---- WebRTC call signalling -----------------------------------------
    // The server only forwards SDP offers/answers and ICE candidates.
    // Media itself is peer-to-peer (see wwwroot/js/app.js).

    public async Task StartCall(string targetId, string callType, string offerSdp)
    {
        var me = RequireUser();
        EnsureTargetExists(targetId);
        callType = callType == "video" ? "video" : "audio";
        await Clients.Client(targetId).SendAsync("IncomingCall", me.Id, me.Name, callType, offerSdp);
    }

    public async Task AnswerCall(string targetId, string answerSdp)
    {
        var me = RequireUser();
        EnsureTargetExists(targetId);
        await Clients.Client(targetId).SendAsync("CallAnswered", me.Id, answerSdp);
    }

    public async Task SendIceCandidate(string targetId, string candidateJson)
    {
        var me = RequireUser();
        if (!store.TryGetUser(targetId, out _)) return; // peer may have just left
        await Clients.Client(targetId).SendAsync("IceCandidate", me.Id, candidateJson);
    }

    public async Task RejectCall(string targetId, string reason)
    {
        var me = RequireUser();
        if (!store.TryGetUser(targetId, out _)) return;
        await Clients.Client(targetId).SendAsync("CallRejected", me.Id, reason ?? "rejected");
    }

    public async Task EndCall(string targetId)
    {
        var me = RequireUser();
        if (!store.TryGetUser(targetId, out _)) return;
        await Clients.Client(targetId).SendAsync("CallEnded", me.Id);
    }

    // ---- Server relay fallback -------------------------------------------
    // When WebRTC cannot find a direct/TURN path between two networks
    // (strict mobile NAT), the client falls back to streaming small audio
    // chunks and video frames through this hub. Nothing is stored.

    public async Task RelayAudio(string targetId, string base64Pcm)
    {
        var me = RequireUser();
        if (base64Pcm is { Length: > 0 and <= 65536 } && store.TryGetUser(targetId, out _))
            await Clients.Client(targetId).SendAsync("RelayAudio", me.Id, base64Pcm);
    }

    public async Task RelayFrame(string targetId, string base64Jpeg)
    {
        var me = RequireUser();
        if (base64Jpeg is { Length: > 0 and <= 262144 } && store.TryGetUser(targetId, out _))
            await Clients.Client(targetId).SendAsync("RelayFrame", me.Id, base64Jpeg);
    }

    // ---- Group call (general room, relayed through the server) ----------

    public async Task StartGroupCall(string callType)
    {
        var me = RequireUser();
        callType = callType == "video" ? "video" : "audio";
        await Clients.Others.SendAsync("GroupCallStarted", me.Id, me.Name, callType);
    }

    public async Task JoinGroupCall(string callType)
    {
        var me = RequireUser();
        callType = callType == "video" ? "video" : "audio";
        await Clients.Others.SendAsync("GroupCallJoined", me.Id, me.Name, callType);
    }

    public async Task LeaveGroupCall()
    {
        var me = RequireUser();
        await Clients.Others.SendAsync("GroupCallLeft", me.Id, me.Name);
    }

    public async Task RelayAudioAll(string base64Pcm)
    {
        var me = RequireUser();
        if (base64Pcm is { Length: > 0 and <= 65536 })
            await Clients.Others.SendAsync("RelayAudio", me.Id, base64Pcm);
    }

    public async Task RelayFrameAll(string base64Jpeg)
    {
        var me = RequireUser();
        if (base64Jpeg is { Length: > 0 and <= 262144 })
            await Clients.Others.SendAsync("RelayFrame", me.Id, base64Jpeg);
    }

    // ---- Helpers --------------------------------------------------------

    private UserPresence RequireUser() =>
        store.TryGetUser(Context.ConnectionId, out var user)
            ? user
            : throw new HubException("Please choose a name first.");

    private void EnsureTargetExists(string targetId)
    {
        if (string.IsNullOrWhiteSpace(targetId) || !store.TryGetUser(targetId, out _))
            throw new HubException("That user is no longer online.");
    }

    private string NormalizeRecipient(string? recipientId)
    {
        if (string.IsNullOrWhiteSpace(recipientId) || recipientId == GeneralRoom)
            return GeneralRoom;
        EnsureTargetExists(recipientId);
        return recipientId;
    }

    private async Task DeliverAsync(ChatMessage message)
    {
        if (message.RecipientId == GeneralRoom)
        {
            await Clients.All.SendAsync("ReceiveMessage", message);
        }
        else
        {
            await Clients.Client(message.RecipientId).SendAsync("ReceiveMessage", message);
            if (message.RecipientId != Context.ConnectionId)
                await Clients.Caller.SendAsync("ReceiveMessage", message);
        }
    }

    private static string SanitizeFileName(string? fileName)
    {
        var name = Path.GetFileName((fileName ?? "file").Trim());
        if (string.IsNullOrWhiteSpace(name)) name = "file";
        return name.Length > 120 ? name[..120] : name;
    }
}
