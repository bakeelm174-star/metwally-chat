namespace MetwallyChat.Server.Services;

public static partial class WelcomeAudio
{
    public static byte[] Mp3 => Convert.FromBase64String(Part1 + Part2);
}
