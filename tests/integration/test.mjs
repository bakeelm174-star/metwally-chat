// Integration test: two real SignalR clients against a running server.
// Usage:  BASE_URL=http://localhost:5080 npm test
import * as signalR from "@microsoft/signalr";
import WebSocket from "ws";

globalThis.WebSocket = WebSocket; // Node has no browser WebSocket for SignalR

const BASE = process.env.BASE_URL || "http://localhost:5080";
let passed = 0;
function check(name, condition) {
  if (!condition) throw new Error("FAILED: " + name);
  console.log("  ✓ " + name);
  passed++;
}
const waitFor = (register, timeoutMs = 5000) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for event")), timeoutMs);
    register((value) => { clearTimeout(timer); resolve(value); });
  });

async function connectClient(name) {
  const conn = new signalR.HubConnectionBuilder()
    .withUrl(BASE + "/hubs/chat")
    .configureLogging(signalR.LogLevel.Error)
    .build();
  const events = { messages: [], users: [], joined: [], left: [], typing: [], calls: [] };
  conn.on("ReceiveMessage", (m) => { events.messages.push(m); });
  conn.on("UsersUpdated", (u) => { events.users = u; });
  conn.on("UserJoined", (u) => { events.joined.push(u); });
  conn.on("UserLeft", (u) => { events.left.push(u); });
  conn.on("Typing", (...args) => { events.typing.push(args); });
  conn.on("IncomingCall", (...args) => { events.calls.push(["incoming", ...args]); });
  conn.on("CallAnswered", (...args) => { events.calls.push(["answered", ...args]); });
  conn.on("IceCandidate", (...args) => { events.calls.push(["ice", ...args]); });
  conn.on("CallRejected", (...args) => { events.calls.push(["rejected", ...args]); });
  conn.on("CallEnded", (...args) => { events.calls.push(["ended", ...args]); });
  await conn.start();
  const me = await conn.invoke("Register", name);
  return { conn, me, events };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

console.log("Metwally Chat integration tests against " + BASE);

// 0) HTTP surface: health, PWA shell, manifest, config
const health = await (await fetch(BASE + "/health")).json();
check("GET /health -> ok", health.status === "ok");
const home = await (await fetch(BASE + "/")).text();
check("GET / serves the app shell", home.includes("Metwally Chat"));
const manifest = await (await fetch(BASE + "/manifest.webmanifest")).json();
check("PWA manifest is valid", manifest.short_name === "Metwally" && manifest.icons.length === 2);
const sw = await (await fetch(BASE + "/service-worker.js")).text();
check("Service worker served", sw.includes("metwally-chat"));
const config = await (await fetch(BASE + "/api/config")).json();
check("GET /api/config returns ICE servers", Array.isArray(config.iceServers) && config.iceServers.length >= 1);

// 1) Temporary login + presence
const ahmed = await connectClient("Ahmed");
const sara = await connectClient("Sara");
await sleep(300);
check("Temporary login assigns an id", !!ahmed.me.id && ahmed.me.name === "Ahmed");
check("Presence list shows both users", sara.events.users.length === 2);
check("Join notification received", ahmed.events.joined.some((u) => u.name === "Sara"));

await sara.conn.invoke("SetStatus", "busy");
await sleep(300);
check("Status change broadcast", ahmed.events.users.find((u) => u.id === sara.me.id)?.status === "busy");

// 2) General-room text
await ahmed.conn.invoke("SendText", "all", "Hello everyone!");
await sleep(300);
check("General text reaches the other user",
  sara.events.messages.some((m) => m.kind === "text" && m.text === "Hello everyone!"));

// 3) Private text (and privacy: a third user must not see it)
const omar = await connectClient("Omar");
await ahmed.conn.invoke("SendText", sara.me.id, "private hello");
await sleep(300);
check("Private text reaches recipient", sara.events.messages.some((m) => m.text === "private hello"));
check("Private text echoes to sender", ahmed.events.messages.some((m) => m.text === "private hello"));
check("Private text hidden from third user", !omar.events.messages.some((m) => m.text === "private hello"));

// 4) Typing indicator
await ahmed.conn.invoke("Typing", sara.me.id, true);
await sleep(300);
check("Typing indicator delivered", sara.events.typing.some((a) => a[0] === ahmed.me.id && a[3] === true));

// 5) Image + file + voice note: stored in RAM, downloadable, correct bytes
async function sendAndVerify(kind, fileName, contentType, payload) {
  const before = sara.events.messages.length;
  await ahmed.conn.invoke("SendFile", sara.me.id, fileName, contentType,
    Buffer.from(payload).toString("base64"), kind);
  await sleep(300);
  const msg = sara.events.messages.slice(before).find((m) => m.kind === kind);
  check(`${kind} message delivered with metadata`, !!msg && msg.fileName === fileName && msg.size === payload.length);
  const downloaded = Buffer.from(await (await fetch(BASE + msg.fileUrl)).arrayBuffer());
  check(`${kind} bytes served from RAM unchanged`, downloaded.equals(Buffer.from(payload)));
  return msg;
}
await sendAndVerify("image", "photo.png", "image/png", "fake-png-bytes");
await sendAndVerify("file", "notes.pdf", "application/pdf", "%PDF-fake-content");
await sendAndVerify("voice", "voice.webm", "audio/webm", "fake-audio-bytes");

// 6) Unknown file id -> 404 (nothing is persisted)
const missing = await fetch(BASE + "/api/files/00000000-0000-0000-0000-000000000000");
check("Unknown/expired file returns 404", missing.status === 404);

// 7) Oversized file is rejected
let rejected = false;
try {
  const big = Buffer.alloc(11 * 1024 * 1024, 1).toString("base64");
  await ahmed.conn.invoke("SendFile", "all", "big.bin", "application/octet-stream", big, "file");
} catch { rejected = true; }
check("File over 10 MB is rejected", rejected);

// 8) WebRTC signalling relay: offer -> answer -> ICE -> end
await ahmed.conn.invoke("StartCall", sara.me.id, "video", "fake-offer-sdp");
await sleep(300);
check("Call offer relayed", sara.events.calls.some((c) => c[0] === "incoming" && c[4] === "fake-offer-sdp" && c[3] === "video"));
await sara.conn.invoke("AnswerCall", ahmed.me.id, "fake-answer-sdp");
await sara.conn.invoke("SendIceCandidate", ahmed.me.id, JSON.stringify({ candidate: "candidate:1" }));
await sleep(300);
check("Call answer relayed", ahmed.events.calls.some((c) => c[0] === "answered" && c[2] === "fake-answer-sdp"));
check("ICE candidate relayed", ahmed.events.calls.some((c) => c[0] === "ice"));
await ahmed.conn.invoke("EndCall", sara.me.id);
await sleep(300);
check("Call end relayed", sara.events.calls.some((c) => c[0] === "ended"));

// 9) Reject path
await ahmed.conn.invoke("StartCall", sara.me.id, "audio", "offer-2");
await sleep(200);
await sara.conn.invoke("RejectCall", ahmed.me.id, "rejected");
await sleep(300);
check("Call rejection relayed", ahmed.events.calls.some((c) => c[0] === "rejected"));

// 10) Disconnect removes presence (no account left behind)
await omar.conn.stop();
await sleep(500);
check("Disconnect removes user from presence",
  !ahmed.events.users.some((u) => u.id === omar.me.id) &&
  ahmed.events.left.some((u) => u.id === omar.me.id));

await ahmed.conn.stop();
await sara.conn.stop();
console.log(`\nAll ${passed} checks passed.`);
process.exit(0);
