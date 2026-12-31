# Publishes the Metwally Chat SERVER as a single self-contained Windows EXE.
# Run on Windows with the .NET 8 SDK installed:
#   .\scripts\publish-windows.ps1
# Output: publish\win-x64\MetwallyChat.Server.exe (no .NET install needed to run it)
#
# Then run it, e.g.:
#   $env:PORT = "5080"; .\publish\win-x64\MetwallyChat.Server.exe
# and open http://localhost:5080
# Note: microphone/camera need HTTPS or localhost; for calls between
# different devices use the Render deployment instead.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

dotnet publish "$root\src\MetwallyChat.Server\MetwallyChat.Server.csproj" `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=true `
    -p:IncludeNativeLibrariesForSelfExtract=true `
    -o "$root\publish\win-x64"

Write-Host ""
Write-Host "Done: $root\publish\win-x64\MetwallyChat.Server.exe"
Write-Host "Run:  `$env:PORT = '5080'; .\publish\win-x64\MetwallyChat.Server.exe"
