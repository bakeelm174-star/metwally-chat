"use strict";
(() => {
/* Yemen Chat (يمن تشات) client.
   - SignalR  : presence, text, files/images/voice notes, typing, call signalling
   - WebRTC   : peer-to-peer audio/video media (never passes through the server)
   - Nothing is stored permanently: messages live in this tab's memory only. */

const $ = (id) => document.getElementById(id);
const GENERAL = "all";
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const I18N = {
  ar: {
    tagline: "رسائل ومكالمات فورية — بلا حساب وبلا قاعدة بيانات", yourName: "اسمك المؤقت",
    namePlaceholder: "مثال: أحمد", join: "دخول", myStatus: "حالتي",
    online: "متصل", away: "بالخارج", busy: "مشغول", onlineUsers: "المتصلون الآن",
    generalRoom: "الغرفة العامة", everyone: "الجميع", you: "أنت",
    typeMessage: "اكتب رسالة...", send: "إرسال", cancel: "إلغاء", sendVoice: "إرسال الصوت",
    accept: "قبول", reject: "رفض", connected: "متصل", reconnecting: "جارٍ إعادة الاتصال...",
    disconnected: "انقطع الاتصال", nameTooShort: "اكتب اسماً من حرفين على الأقل.",
    joinFailed: "تعذّر الاتصال بالخادم. حاول مرة أخرى.",
    joined: (n) => `انضم ${n} إلى المحادثة`, left: (n) => `غادر ${n} المحادثة`,
    typing: (n) => `${n} يكتب الآن...`, noMessages: "لا توجد رسائل بعد. ابدأ المحادثة!",
    pickUserFirst: "اختر مستخدماً من القائمة لإجراء مكالمة خاصة.",
    fileTooLarge: "الملف أكبر من 10 ميجابايت.", sendFailed: "تعذّر إرسال الرسالة.",
    micDenied: "لم نتمكن من الوصول إلى الميكروفون/الكاميرا. تحقق من الأذونات وHTTPS.",
    incomingAudio: "مكالمة صوتية واردة", incomingVideo: "مكالمة مرئية واردة",
    calling: (n) => `جارٍ الاتصال بـ ${n}...`, inCall: "مكالمة جارية",
    callRejected: "تم رفض المكالمة.", callEnded: "انتهت المكالمة.",
    peerOffline: "هذا المستخدم لم يعد متصلاً.", download: "تنزيل",
    installReady: "يمكنك تثبيت التطبيق على جهازك من زر التثبيت.",
    searchUsers: "ابحث عن مستخدم...", copied: "تم نسخ الرسالة.",
    replyingTo: (n) => `الرد على ${n}: `, autoJoining: (n) => `جارٍ الدخول تلقائياً باسم ${n}...`,
    welcomeBack: (n) => `أهلاً بعودتك، ${n}!`,
  },
  en: {
    tagline: "Instant messages & calls — no account, no database", yourName: "Your temporary name",
    namePlaceholder: "e.g. Ahmed", join: "Join", myStatus: "My status",
    online: "Online", away: "Away", busy: "Busy", onlineUsers: "Online now",
    generalRoom: "General room", everyone: "Everyone", you: "you",
    typeMessage: "Type a message...", send: "Send", cancel: "Cancel", sendVoice: "Send voice",
    accept: "Accept", reject: "Reject", connected: "Connected", reconnecting: "Reconnecting...",
    disconnected: "Disconnected", nameTooShort: "Please enter a name of at least 2 characters.",
    joinFailed: "Could not reach the server. Please try again.",
    joined: (n) => `${n} joined the chat`, left: (n) => `${n} left the chat`,
    typing: (n) => `${n} is typing...`, noMessages: "No messages yet. Say hello!",
    pickUserFirst: "Pick a user from the list to start a private call.",
    fileTooLarge: "File is larger than 10 MB.", sendFailed: "Could not send the message.",
    micDenied: "Could not access microphone/camera. Check permissions and HTTPS.",
    incomingAudio: "Incoming audio call", incomingVideo: "Incoming video call",
    calling: (n) => `Calling ${n}...`, inCall: "Call in progress",
    callRejected: "The call was rejected.", callEnded: "Call ended.",
    peerOffline: "That user is no longer online.", download: "Download",
    installReady: "You can install the app on your device with the install button.",
    searchUsers: "Search users...", copied: "Message copied.",
    replyingTo: (n) => `Replying to ${n}: `, autoJoining: (n) => `Signing in automatically as ${n}...`,
    welcomeBack: (n) => `Welcome back, ${n}!`,
  },
};

let lang = localStorage.getItem("metwally-lang") || "ar";
const tr = () => I18N[lang];

let connection = null;
let me = null;                 // { id, name, status }
let myName = "";
let users = [];                // presence list from the server
let selectedId = GENERAL;      // GENERAL or a user id
const messages = (() => {
  try { return JSON.parse(localStorage.getItem("yemen-messages") || "[]"); }
  catch { return []; }
})();
function persistMessages() {
  try {
    localStorage.setItem("yemen-messages", JSON.stringify(messages.slice(-300)));
  } catch { /* storage full: keep in memory only */ }
}
const unread = new Map();      // conversation id -> count
let typingTimer = null, typingSent = false;
let replyTo = null;            // { senderName, text }
let userFilter = "";
const readIds = new Set();
const pins = new Map(); // conversation id -> pinned text (this device only)

// ---- Language -----------------------------------------------------------
function applyLanguage() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = tr()[el.dataset.i18n]; });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => { el.placeholder = tr()[el.dataset.i18nPlaceholder]; });
  $("langToggle").textContent = lang === "ar" ? "EN" : "ع";
  $("langToggleLogin").textContent = lang === "ar" ? "English" : "العربية";
  localStorage.setItem("metwally-lang", lang);
  renderUsers(); renderChatHead(); renderMessages();
}
function toggleLanguage() { lang = lang === "ar" ? "en" : "ar"; applyLanguage(); }
$("langToggle").addEventListener("click", toggleLanguage);
$("langToggleLogin").addEventListener("click", toggleLanguage);

// ---- Helpers ------------------------------------------------------------
function toast(text) {
  const el = $("toast"); el.textContent = text; el.classList.remove("hidden");
  clearTimeout(toast._timer); toast._timer = setTimeout(() => el.classList.add("hidden"), 3500);
}
function initials(name) { return (name || "?").trim().slice(0, 1).toUpperCase(); }
function avatarColor(name) {
  let h = 0; for (const c of (name || "?")) h = (h * 31 + c.codePointAt(0)) % 360;
  return `linear-gradient(135deg, hsl(${h} 75% 48%), hsl(${(h + 60) % 360} 75% 42%))`;
}
function appendLinkified(parent, text) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  for (const part of parts) {
    if (/^https?:\/\//.test(part)) {
      const a = document.createElement("a");
      a.href = part; a.textContent = part; a.target = "_blank"; a.rel = "noopener noreferrer";
      parent.appendChild(a);
    } else if (part) parent.appendChild(document.createTextNode(part));
  }
}
function tone(freq, start, dur, vol = 0.07) {
  const ctx = tone._ctx || (tone._ctx = new (window.AudioContext || window.webkitAudioContext)());
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine"; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, ctx.currentTime + start);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g); g.connect(ctx.destination);
  o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur + 0.05);
}
// Yemen Chat signature sounds
function beep() { try { tone(784, 0, 0.16); tone(1175, 0.13, 0.24); } catch { /* not allowed yet */ } }
function sendPop() { try { tone(523, 0, 0.09, 0.05); tone(880, 0.07, 0.12, 0.05); } catch { /* ignore */ } }
let ringTimer = null;
function startRing() {
  stopRing();
  const ring = () => { try { tone(659, 0, 0.35, 0.08); tone(659, 0.45, 0.35, 0.08); } catch { /* ignore */ } };
  ring(); ringTimer = setInterval(ring, 1800);
}
function stopRing() { clearInterval(ringTimer); ringTimer = null; }
function userById(id) { return users.find((u) => u.id === id); }
function conversationOf(msg) {
  if (msg.recipientId === GENERAL) return GENERAL;
  if (!me) return msg.senderId;
  if (msg.senderId === me.id || msg.senderName === me.name) {
    const peer = users.find((u) => u.id === msg.recipientId) ||
      users.find((u) => u.name === msg.recipientName);
    return peer ? peer.id : msg.recipientId;
  }
  const sender = users.find((u) => u.id === msg.senderId) ||
    users.find((u) => u.name === msg.senderName);
  return sender ? sender.id : msg.senderId;
}
function formatSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

// ---- Join / connection --------------------------------------------------
$("joinBtn").addEventListener("click", join);
$("nameInput").addEventListener("keydown", (e) => { if (e.key === "Enter") join(); });

async function startConnection(transport, timeoutMs) {
  connection = new signalR.HubConnectionBuilder()
    .withUrl("/hubs/chat", transport ? { transport } : {})
    .withAutomaticReconnect([0, 2000, 5000, 10000, 30000])
    .build();
  wireHubEvents();
  await Promise.race([
    connection.start(),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Connection timed out.")), timeoutMs)),
  ]);
}

async function join() {
  myName = $("nameInput").value.trim();
  if (myName.length < 2) { $("loginError").textContent = tr().nameTooShort; return; }
  $("loginError").textContent = "";
  $("joinBtn").disabled = true;
  try {
    // Some proxies/tunnels break WebSockets silently, so if the default
    // transport does not connect quickly, retry over Long Polling.
    const tunnelHost = /tunnelmole|pinggy|lhr\.life/.test(location.hostname);
    try {
      await startConnection(
        tunnelHost ? signalR.HttpTransportType.LongPolling : undefined,
        tunnelHost ? 30000 : 8000);
    } catch (firstErr) {
      console.warn("Default transport failed, retrying with Long Polling.", firstErr);
      try {
        await Promise.race([
          connection.stop(),
          new Promise((resolve) => setTimeout(resolve, 3000)),
        ]);
      } catch { /* already closed */ }
      await startConnection(signalR.HttpTransportType.LongPolling, 30000);
    }
    me = await connection.invoke("Register", myName);
    if (!new URLSearchParams(location.search).get("demo")) localStorage.setItem("metwally-name", myName);
    const savedStatus = localStorage.getItem("metwally-status");
    if (savedStatus && savedStatus !== "online") {
      $("statusSelect").value = savedStatus;
      await connection.invoke("SetStatus", savedStatus).catch(() => {});
    }
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    $("loginScreen").classList.add("hidden");
    $("appScreen").classList.remove("hidden");
    $("myName").textContent = me.name;
    $("myAvatar").textContent = initials(me.name);
    $("myAvatar").style.background = avatarColor(me.name);
    setConnState("online", tr().connected);
    renderUsers(); renderChatHead(); renderMessages();
    if (users.some((u) => u.id !== me.id && u.name === me.name)) {
      setTimeout(() => toast("⚠️ يوجد مستخدم آخر بنفس اسمك الآن"), 2800);
    }
    showSplash();
    greetByName(me.name);
    $("messageInput").focus();
  } catch (err) {
    console.error(err);
    $("loginError").textContent = tr().joinFailed;
  } finally {
    $("joinBtn").disabled = false;
  }
}

function setConnState(dotClass, text) {
  $("connDot").className = "dot " + dotClass;
  $("connText").textContent = text;
}

function wireHubEvents() {
  connection.on("UsersUpdated", (list) => {
    users = list;
    const wanted = localStorage.getItem("yemen-selected");
    if (wanted && wanted !== GENERAL && selectedId === GENERAL) {
      const peer = users.find((u) => u.name === wanted && u.id !== me?.id);
      if (peer) selectedId = peer.id;
    }
    renderUsers(); renderChatHead(); renderMessages();
  });
  connection.on("UserJoined", (u) => addSystemMessage(tr().joined(u.name)));
  connection.on("UserLeft", (u) => {
    addSystemMessage(tr().left(u.name));
    if (selectedId === u.id) selectConversation(GENERAL);
    if (call.peerId === u.id) endCall(false);
  });
  connection.on("ReceiveMessage", (msg) => {
    if (msg.recipientId !== GENERAL && !msg.recipientName) {
      msg.recipientName = msg.senderId === me.id
        ? (userById(msg.recipientId)?.name || "")
        : me.name;
    }
    messages.push(msg);
    persistMessages();
    if (msg.recipientId !== GENERAL && msg.senderId !== me.id &&
        conversationOf(msg) === selectedId && !document.hidden) {
      connection.invoke("MarkRead", msg.id, msg.senderId).catch(() => {});
    }
    const conv = conversationOf(msg);
    if (conv !== selectedId && msg.senderId !== me.id) {
      unread.set(conv, (unread.get(conv) || 0) + 1);
      renderUsers();
    }
    if (msg.senderId !== me.id && (conv !== selectedId || document.hidden)) {
      beep();
      if (document.hidden && "Notification" in window && Notification.permission === "granted") {
        new Notification(`يمن تشات — ${msg.senderName}`, {
          body: localStorage.getItem("metwally-hide-preview") === "1" ? "رسالة جديدة" : (msg.kind === "text" ? msg.text : msg.kind), icon: "icons/icon-192.png",
        });
      }
    }
    updateTitle();
    renderMessages();
  });
  connection.on("Typing", (senderId, senderName, recipientId, isTyping) => {
    const relevant = recipientId === GENERAL ? selectedId === GENERAL : selectedId === senderId;
    $("typingText").textContent = relevant && isTyping ? tr().typing(senderName) : "";
    if (isTyping) {
      clearTimeout(wireHubEvents._typingClear);
      wireHubEvents._typingClear = setTimeout(() => { $("typingText").textContent = ""; }, 3000);
    }
  });

  connection.on("MessageRead", (messageId) => { readIds.add(messageId); renderMessages(); });
  connection.on("MessageEdited", (messageId, senderId, newText) => {
    const m = messages.find((x) => x.id === messageId && x.senderId === senderId);
    if (m) { m.text = newText; m.edited = true; persistMessages(); renderMessages(); }
  });
  connection.on("MessageDeleted", (messageId, senderId) => {
    const m = messages.find((x) => x.id === messageId && x.senderId === senderId);
    if (m) { m.deleted = true; m.text = "🚫 تم حذف هذه الرسالة"; persistMessages(); renderMessages(); }
  });

  // WebRTC signalling
  connection.on("IncomingCall", onIncomingCall);
  connection.on("CallAnswered", async (_fromId, answerSdp) => {
    if (call.pc) await call.pc.setRemoteDescription({ type: "answer", sdp: answerSdp });
    $("callStatus").textContent = tr().inCall;
  });
  connection.on("IceCandidate", async (_fromId, candidateJson) => {
    const candidate = JSON.parse(candidateJson);
    if (call.pc && call.pc.remoteDescription) {
      try { await call.pc.addIceCandidate(candidate); } catch (e) { console.warn(e); }
    } else {
      call.pendingIce.push(candidate);
    }
  });
  connection.on("RelayAudio", (fromId, base64) => {
    if (groupCall.active) {
      const sender = userById(fromId);
      groupTile(fromId, sender?.name || "");
      playRelayAudio(base64);
      return;
    }
    if (!relay.active) startRelayMode();
    playRelayAudio(base64);
  });
  connection.on("RelayFrame", (fromId, base64) => {
    if (groupCall.active) {
      const sender = userById(fromId);
      const tile = groupTile(fromId, sender?.name || "");
      const img = tile.querySelector("img");
      img.src = "data:image/jpeg;base64," + base64;
      img.classList.remove("hidden");
      tile.querySelector(".avatar").classList.add("hidden");
      return;
    }
    if (!relay.active) startRelayMode();
    const img = $("relayVideo");
    img.src = "data:image/jpeg;base64," + base64;
    img.classList.remove("hidden");
    $("callAvatarWrap").classList.add("hidden");
  });
  connection.on("GroupCallStarted", (fromId, fromName, kind) => {
    if (groupCall.active || call.peerId) return;
    groupCall.pendingKind = kind;
    $("groupCallText").textContent =
      `📞 ${fromName} بدأ مكالمة جماعية ${kind === "video" ? "مرئية" : "صوتية"} في الغرفة العامة`;
    $("groupCallBanner").classList.remove("hidden");
    startRing();
    setTimeout(() => { $("groupCallBanner").classList.add("hidden"); stopRing(); }, 30000);
  });
  connection.on("GroupCallJoined", (fromId, fromName) => {
    if (groupCall.active) { groupTile(fromId, fromName); toast(`انضم ${fromName} إلى المكالمة الجماعية`); }
  });
  connection.on("GroupCallLeft", (fromId, fromName) => {
    const tile = groupCall.tiles.get(fromId);
    if (tile) { tile.remove(); groupCall.tiles.delete(fromId); }
    if (groupCall.active) toast(`غادر ${fromName} المكالمة الجماعية`);
  });
  connection.on("CallRejected", () => { toast(tr().callRejected); endCall(false); });
  connection.on("CallEnded", () => { toast(tr().callEnded); endCall(false); });

  connection.onreconnecting(() => setConnState("away", tr().reconnecting));
  connection.onreconnected(async () => {
    // A reconnect is a brand-new temporary identity on the server.
    me = await connection.invoke("Register", myName);
    if (!new URLSearchParams(location.search).get("demo")) localStorage.setItem("metwally-name", myName);
    const savedStatus = localStorage.getItem("metwally-status");
    if (savedStatus && savedStatus !== "online") {
      $("statusSelect").value = savedStatus;
      await connection.invoke("SetStatus", savedStatus).catch(() => {});
    }
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission().catch(() => {});
    }
    setConnState("online", tr().connected);
  });
  connection.onclose(() => setConnState("offline", tr().disconnected));
}

// ---- Presence / sidebar -------------------------------------------------
function renderUsers() {
  if (!me) return;
  $("onlineCount").textContent = users.length;
  const list = $("userList");
  list.innerHTML = "";

  const general = document.createElement("li");
  general.className = "user-item" + (selectedId === GENERAL ? " active" : "");
  general.innerHTML = `<span class="avatar">👥</span>
    <span class="grow"><strong></strong><small>${tr().everyone}</small></span>`;
  general.querySelector("strong").textContent = tr().generalRoom;
  appendBadge(general, GENERAL);
  general.addEventListener("click", () => selectConversation(GENERAL));
  list.appendChild(general);

  for (const u of users) {
    if (u.id === me.id) continue;
    if (userFilter && !u.name.toLowerCase().includes(userFilter)) continue;
    const li = document.createElement("li");
    li.className = "user-item" + (selectedId === u.id ? " active" : "");
    li.innerHTML = `<span class="avatar"></span>
      <span class="grow"><strong></strong>
      <small><span class="dot ${u.status}"></span>${tr()[u.status] || u.status}</small></span>`;
    li.querySelector(".avatar").textContent = initials(u.name);
    li.querySelector(".avatar").style.background = avatarColor(u.name);
    li.querySelector("strong").textContent = u.name;
    const last = [...messages].reverse().find((m) => m.kind !== "system" && conversationOf(m) === u.id);
    if (last) {
      const prev = document.createElement("span");
      prev.className = "preview";
      prev.textContent = last.kind === "text" ? last.text : `📎 ${last.kind}`;
      li.querySelector(".grow").appendChild(prev);
    }
    appendBadge(li, u.id);
    li.addEventListener("click", () => selectConversation(u.id));
    list.appendChild(li);
  }
}
function appendBadge(li, convId) {
  const count = unread.get(convId) || 0;
  if (count > 0) {
    const badge = document.createElement("span");
    badge.className = "badge"; badge.textContent = count;
    li.appendChild(badge);
  }
}
function updateTitle() {
  const total = [...unread.values()].reduce((a, b) => a + b, 0);
  document.title = total > 0 ? `(${total}) يمن تشات` : "يمن تشات | Yemen Chat";
}
function selectConversation(id) {
  selectedId = id;
  const peer = userById(id);
  localStorage.setItem("yemen-selected", id === GENERAL ? GENERAL : (peer?.name || ""));
  unread.delete(id); updateTitle();
  $("messageInput").value = localStorage.getItem("metwally-draft-" + id) || "";
  $("typingText").textContent = "";
  closeSidebar();
  renderUsers(); renderChatHead(); renderMessages(); renderPin();
  if (connection && id !== GENERAL) {
    for (const m of messages) {
      if (m.senderId === id && m.recipientId === me.id) {
        connection.invoke("MarkRead", m.id, m.senderId).catch(() => {});
      }
    }
  }
}
function renderPin() {
  const pin = pins.get(selectedId);
  $("pinBar").classList.toggle("hidden", !pin);
  if (pin) $("pinText").textContent = pin;
}
function renderChatHead() {
  if (!me) return;
  const isGeneral = selectedId === GENERAL;
  const peer = isGeneral ? null : userById(selectedId);
  $("chatTitle").textContent = isGeneral ? tr().generalRoom : (peer ? peer.name : "—");
  $("chatAvatar").textContent = isGeneral ? "👥" : initials(peer ? peer.name : "?");
  $("chatAvatar").style.background = isGeneral ? "" : avatarColor(peer ? peer.name : "?");
  $("audioCallBtn").disabled = false;
  $("videoCallBtn").disabled = false;
  $("audioCallBtn").title = isGeneral ? "مكالمة جماعية صوتية" : "Audio call";
  $("videoCallBtn").title = isGeneral ? "مكالمة جماعية مرئية" : "Video call";
}
$("statusSelect").addEventListener("change", async (e) => {
  localStorage.setItem("metwally-status", e.target.value);
  try { await connection.invoke("SetStatus", e.target.value); } catch (err) { console.error(err); }
});

// Mobile sidebar
function closeSidebar() { $("sidebar").classList.remove("open"); $("sidebarBackdrop").classList.add("hidden"); }
$("menuBtn").addEventListener("click", () => {
  $("sidebar").classList.add("open"); $("sidebarBackdrop").classList.remove("hidden");
});
$("sidebarBackdrop").addEventListener("click", closeSidebar);

// ---- Messages -----------------------------------------------------------
function addSystemMessage(text) {
  messages.push({ kind: "system", text, recipientId: GENERAL, senderId: "", sentAt: new Date().toISOString() });
  persistMessages();
  renderMessages();
}
function renderMessages() {
  if (!me) return;
  const box = $("messages");
  const visible = messages.filter((m) => m.kind === "system" || conversationOf(m) === selectedId);
  box.innerHTML = "";
  if (visible.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty"; empty.textContent = tr().noMessages;
    box.appendChild(empty); return;
  }
  for (const msg of visible) box.appendChild(messageElement(msg));
  box.scrollTop = box.scrollHeight;
}
function messageElement(msg) {
  if (msg.kind === "system") {
    const el = document.createElement("div");
    el.className = "system-msg"; el.textContent = msg.text;
    return el;
  }
  const el = document.createElement("div");
  const isSticker = msg.kind === "text" && [...msg.text.trim()].length <= 2 &&
    /\p{Extended_Pictographic}/u.test(msg.text.trim());
  el.className = "msg" + (msg.senderId === me.id ? " mine" : "") +
    (isSticker ? " sticker" : "") + (msg.deleted ? " deleted" : "");

  const sender = document.createElement("span");
  sender.className = "sender";
  sender.textContent = msg.senderId === me.id ? tr().you : msg.senderName;
  el.appendChild(sender);

  if (msg.kind === "text") {
    const lines = msg.text.split("\n");
    if (lines[0].startsWith("> ")) {
      const q = document.createElement("span");
      q.className = "quote"; q.textContent = lines[0].slice(2);
      el.appendChild(q);
      appendLinkified(el, lines.slice(1).join("\n"));
    } else appendLinkified(el, msg.text);
    const actions = document.createElement("span");
    actions.className = "actions";
    const replyBtn = document.createElement("button");
    replyBtn.textContent = "↩️"; replyBtn.title = "Reply";
    replyBtn.addEventListener("click", () => {
      replyTo = { senderName: msg.senderName, text: msg.text.split("\n").pop().slice(0, 80) };
      $("replyText").textContent = tr().replyingTo(msg.senderName) + replyTo.text;
      $("replyBar").classList.remove("hidden");
      $("messageInput").focus();
    });
    const copyBtn = document.createElement("button");
    copyBtn.textContent = "📋"; copyBtn.title = "Copy";
    copyBtn.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(msg.text); toast(tr().copied); } catch { /* ignore */ }
    });
    const pinBtn = document.createElement("button");
    pinBtn.textContent = "📌"; pinBtn.title = "Pin";
    pinBtn.addEventListener("click", () => { pins.set(selectedId, msg.text); renderPin(); });
    actions.append(replyBtn, copyBtn, pinBtn);
    if (msg.senderId === me.id && !msg.deleted) {
      const editBtn = document.createElement("button");
      editBtn.textContent = "✏️"; editBtn.title = "Edit";
      editBtn.addEventListener("click", async () => {
        const edited = prompt("تعديل الرسالة", msg.text);
        if (edited && edited.trim() && edited.trim() !== msg.text) {
          await connection.invoke("EditMessage", msg.id, msg.recipientId, edited.trim()).catch(() => {});
        }
      });
      const delBtn = document.createElement("button");
      delBtn.textContent = "🗑️"; delBtn.title = "Delete";
      delBtn.addEventListener("click", async () => {
        if (confirm("حذف هذه الرسالة عند الجميع؟")) {
          await connection.invoke("DeleteMessage", msg.id, msg.recipientId).catch(() => {});
        }
      });
      actions.append(editBtn, delBtn);
    }
    el.appendChild(actions);
  } else if (msg.kind === "image") {
    const img = document.createElement("img");
    img.src = msg.fileUrl; img.alt = msg.fileName || "image"; img.loading = "lazy";
    img.addEventListener("click", () => {
      $("lightboxImg").src = msg.fileUrl;
      $("lightboxDownload").href = msg.fileUrl;
      $("lightbox").classList.remove("hidden");
    });
    el.appendChild(img);
  } else if (msg.kind === "voice") {
    const audio = document.createElement("audio");
    audio.controls = true; audio.src = msg.fileUrl; audio.preload = "metadata";
    el.appendChild(audio);
  } else {
    const link = document.createElement("a");
    link.className = "file"; link.href = msg.fileUrl; link.download = msg.fileName || "file";
    link.textContent = `📄 ${msg.fileName} (${formatSize(msg.size)}) — ${tr().download}`;
    el.appendChild(link);
  }

  const time = document.createElement("time");
  time.textContent = new Date(msg.sentAt).toLocaleTimeString(lang === "ar" ? "ar-EG" : "en-GB",
    { hour: "2-digit", minute: "2-digit" }) + (msg.edited ? " · معدّلة" : "");
  if (msg.senderId === me.id && msg.recipientId !== GENERAL) {
    const ticks = document.createElement("span");
    const read = readIds.has(msg.id);
    ticks.className = "ticks" + (read ? " read" : "");
    ticks.textContent = read ? "✓✓" : "✓";
    time.appendChild(ticks);
  }
  el.appendChild(time);
  return el;
}

async function sendText() {
  const input = $("messageInput");
  const raw = input.value.trim();
  if (!raw) return;
  const text = replyTo ? `> ${replyTo.senderName}: ${replyTo.text}\n${raw}` : raw;
  try {
    await connection.invoke("SendText", selectedId, text);
    sendPop();
    input.value = ""; input.style.height = "auto";
    localStorage.removeItem("metwally-draft-" + selectedId);
    replyTo = null; $("replyBar").classList.add("hidden");
    sendTyping(false);
  } catch (err) { console.error(err); toast(tr().sendFailed); }
}
$("sendBtn").addEventListener("click", sendText);
$("messageInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendText(); }
});
$("messageInput").addEventListener("input", (e) => {
  localStorage.setItem("metwally-draft-" + selectedId, e.target.value);
  e.target.style.height = "auto";
  e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
  sendTyping(true);
  clearTimeout(typingTimer);
  typingTimer = setTimeout(() => sendTyping(false), 1800);
});
function sendTyping(isTyping) {
  if (!connection || typingSent === isTyping) return;
  typingSent = isTyping;
  connection.invoke("Typing", selectedId, isTyping).catch(() => { typingSent = !isTyping; });
}

// ---- Files / images -----------------------------------------------------
$("attachBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (file) await sendFile(file, file.type.startsWith("image/") ? "image" : "file");
});
async function sendFile(blob, kind, forcedName) {
  if (blob.size > MAX_FILE_BYTES) { toast(tr().fileTooLarge); return; }
  try {
    const base64 = await blobToBase64(blob);
    await connection.invoke("SendFile", selectedId,
      forcedName || blob.name || "file",
      blob.type || "application/octet-stream", base64, kind);
  } catch (err) { console.error(err); toast(tr().sendFailed); }
}

// ---- Voice notes --------------------------------------------------------
let recorder = null, recordedChunks = [], recordStartedAt = 0, recordTimer = null;
$("recordBtn").addEventListener("pointerdown", async (e) => {
  e.preventDefault();
  $("recordBtn").classList.add("recording");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => { if (e.data.size) recordedChunks.push(e.data); };
    recorder.onstop = () => stream.getTracks().forEach((track) => track.stop());
    recorder.start();
    recordStartedAt = Date.now();
    $("recordBar").classList.remove("hidden");
    recordTimer = setInterval(() => {
      const s = Math.floor((Date.now() - recordStartedAt) / 1000);
      $("recordTime").textContent =
        String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    }, 250);
  } catch (err) { console.error(err); toast(tr().micDenied); $("recordBtn").classList.remove("recording"); }
});
$("recordBtn").addEventListener("pointerup", () => {
  $("recordBtn").classList.remove("recording");
  if (recorder) stopRecording(true);
});
$("recordBtn").addEventListener("pointerleave", () => {
  $("recordBtn").classList.remove("recording");
});
function stopRecording(send) {
  clearInterval(recordTimer);
  $("recordBar").classList.add("hidden");
  if (!recorder) return;
  const mime = recorder.mimeType || "audio/webm";
  recorder.onstop = async () => {
    recorder.stream.getTracks().forEach((track) => track.stop());
    if (send && recordedChunks.length) {
      const ext = mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
      await sendFile(new Blob(recordedChunks, { type: mime }), "voice", `voice-${Date.now()}.${ext}`);
    }
    recorder = null;
  };
  recorder.stop();
}
$("cancelRecordBtn").addEventListener("click", () => stopRecording(false));
$("sendRecordBtn").addEventListener("click", () => stopRecording(true));

// ---- WebRTC calls -------------------------------------------------------
const call = {
  pc: null, localStream: null, peerId: null, peerName: "", kind: "audio",
  pendingIce: [], incoming: null, // { fromId, fromName, kind, offerSdp }
};
let iceServers = [{ urls: "stun:stun.l.google.com:19302" }];
(window.fetch ? fetch("/api/config") : Promise.reject(new Error("no fetch"))).then((r) => r.json())
  .then((cfg) => { if (cfg.iceServers) iceServers = cfg.iceServers; })
  .catch(() => {});

$("audioCallBtn").addEventListener("click", () => startCall("audio"));
$("videoCallBtn").addEventListener("click", () => startCall("video"));
$("hangupBtn").addEventListener("click", () => {
  if (groupCall.active) { leaveGroupCall(true); endCall(false); }
  else endCall(true);
});
$("joinGroupBtn").addEventListener("click", async () => {
  $("groupCallBanner").classList.add("hidden");
  stopRing();
  await enterGroupCall(groupCall.pendingKind || "video", false);
});
$("ignoreGroupBtn").addEventListener("click", () => {
  $("groupCallBanner").classList.add("hidden");
  stopRing();
});
$("unmuteBtn").addEventListener("click", async () => {
  $("remoteVideo").muted = false; $("remoteAudio").muted = false;
  try { await $("remoteVideo").play(); await $("remoteAudio").play(); } catch { /* keep button */ }
  if (!$("remoteAudio").paused) $("unmuteBtn").classList.add("hidden");
});
$("acceptBtn").addEventListener("click", acceptCall);
$("rejectBtn").addEventListener("click", async () => {
  stopRing();
  $("incomingModal").classList.add("hidden");
  if (call.incoming) await connection.invoke("RejectCall", call.incoming.fromId, "rejected").catch(() => {});
  call.incoming = null;
});
$("muteBtn").addEventListener("click", () => {
  const track = call.localStream?.getAudioTracks()[0];
  if (track) { track.enabled = !track.enabled; $("muteBtn").classList.toggle("off", !track.enabled); }
});
$("switchCameraBtn").addEventListener("click", async () => {
  if (!call.localStream || call.kind !== "video") return;
  call.facingMode = call.facingMode === "environment" ? "user" : "environment";
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: call.facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    const newTrack = stream.getVideoTracks()[0];
    const sender = call.pc?.getSenders().find((x) => x.track?.kind === "video");
    if (sender) await sender.replaceTrack(newTrack);
    call.localStream.getVideoTracks().forEach((t) => { t.stop(); call.localStream.removeTrack(t); });
    call.localStream.addTrack(newTrack);
    $("localVideo").srcObject = call.localStream;
  } catch (err) { console.error(err); toast(tr().micDenied); }
});
$("cameraBtn").addEventListener("click", () => {
  const track = call.localStream?.getVideoTracks()[0];
  if (track) { track.enabled = !track.enabled; $("cameraBtn").classList.toggle("off", !track.enabled); }
});

async function createPeerConnection(peerId) {
  call.pc = new RTCPeerConnection({ iceServers });
  call.pendingIce = [];
  call.pc.onicecandidate = (e) => {
    if (e.candidate) {
      connection.invoke("SendIceCandidate", peerId, JSON.stringify(e.candidate)).catch(() => {});
    }
  };
  call.pc.ontrack = (e) => {
    const remote = $("remoteVideo");
    const audio = $("remoteAudio");
    if (e.streams && e.streams[0]) {
      remote.srcObject = e.streams[0];
      audio.srcObject = e.streams[0];
    } else {
      if (!remote.srcObject) remote.srcObject = new MediaStream();
      remote.srcObject.addTrack(e.track);
      audio.srcObject = remote.srcObject;
    }
    remote.muted = false; remote.volume = 1;
    audio.muted = false; audio.volume = 1;
    const tryPlay = () => Promise.allSettled([remote.play(), audio.play()])
      .then((results) => {
        const blocked = results.some((r) => r.status === "rejected");
        $("unmuteBtn").classList.toggle("hidden", !blocked);
      });
    tryPlay();
    e.track.onunmute = tryPlay;
    if (call.kind === "video") $("callAvatarWrap").classList.add("hidden");
  };
  call.pc.onconnectionstatechange = () => {
    if (call.pc.connectionState === "connected") {
      call.connectedAt = Date.now();
      $("remoteVideo").play().catch(() => $("unmuteBtn").classList.remove("hidden"));
      $("remoteAudio").play().catch(() => $("unmuteBtn").classList.remove("hidden"));
      call.pc.getStats().then((stats) => {
        let pair = null, local = null;
        stats.forEach((r) => {
          if (r.type === "candidate-pair" && r.state === "succeeded") pair = r;
          if (r.type === "local-candidate") local = r;
        });
        const kind = local?.candidateType;
        $("callDiag").textContent = kind === "relay"
          ? "الاتصال عبر خادم وسيط TURN"
          : kind ? `اتصال مباشر (${kind})` : "تم الاتصال";
      }).catch(() => {});
      clearInterval(call.timer);
      call.timer = setInterval(() => {
        const s = Math.floor((Date.now() - call.connectedAt) / 1000);
        $("callStatus").textContent = `${tr().inCall} · ${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
      }, 500);
    }
    if (call.pc.connectionState === "failed" && call.peerId && !call.restarted) {
      call.restarted = true;
      $("callStatus").textContent = tr().reconnecting;
      try { call.pc.restartIce(); } catch { /* older browser */ }
      setTimeout(() => {
        if (call.pc && call.pc.connectionState === "failed") endCall(false);
      }, 12000);
      return;
    }
    if (["failed", "disconnected", "closed"].includes(call.pc.connectionState) && call.peerId) {
      // Give ICE a moment to recover on "disconnected" before giving up.
      if (call.pc.connectionState !== "disconnected") endCall(false);
    }
  };
  call.pc.oniceconnectionstatechange = () => {
    const st = call.pc.iceConnectionState;
    if (st === "checking") $("callDiag").textContent = "جارٍ البحث عن مسار للصوت والصورة...";
    if (st === "failed") {
      $("callDiag").textContent = "جارٍ التحويل إلى وضع الوسيط عبر السيرفر...";
      setTimeout(startRelayMode, 1500);
    }
    if (st === "connected" || st === "completed") $("callDiag").textContent = "مسار الصوت والصورة جاهز ✓";
  };
  for (const track of call.localStream.getTracks()) call.pc.addTrack(track, call.localStream);
}
async function flushPendingIce() {
  for (const candidate of call.pendingIce) {
    try { await call.pc.addIceCandidate(candidate); } catch (e) { console.warn(e); }
  }
  call.pendingIce = [];
}
async function getLocalMedia(kind) {
  call.localStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: kind === "video"
      ? { facingMode: call.facingMode || "user", width: { ideal: 1280 }, height: { ideal: 720 } }
      : false,
  });
  $("localVideo").srcObject = call.localStream;
  $("localVideo").classList.toggle("hidden", kind !== "video");
  $("cameraBtn").classList.toggle("hidden", kind !== "video");
}
function showCallScreen(name, kind, status) {
  clearTimeout(call.relayWatchdog);
  call.relayWatchdog = setTimeout(() => {
    if (call.peerId && call.pc && call.pc.connectionState !== "connected") startRelayMode();
  }, 10000);
  $("callScreen").classList.remove("hidden");
  $("callAvatarWrap").classList.remove("hidden");
  $("callAvatar").textContent = initials(name);
  $("callName").textContent = name;
  $("callStatus").textContent = status;
  $("muteBtn").classList.remove("off"); $("cameraBtn").classList.remove("off");
}

async function startCall(kind) {
  if (selectedId === GENERAL) { await enterGroupCall(kind, true); return; }
  const peer = userById(selectedId);
  if (!peer) { toast(tr().peerOffline); return; }
  call.peerId = peer.id; call.peerName = peer.name; call.kind = kind; call.restarted = false;
  try {
    await getLocalMedia(kind);
    showCallScreen(peer.name, kind, tr().calling(peer.name));
    await createPeerConnection(peer.id);
    const offer = await call.pc.createOffer();
    await call.pc.setLocalDescription(offer);
    await connection.invoke("StartCall", peer.id, kind, offer.sdp);
  } catch (err) {
    console.error(err);
    toast(err?.message?.includes("no longer online") ? tr().peerOffline : tr().micDenied);
    endCall(false);
  }
}

function onIncomingCall(fromId, fromName, kind, offerSdp) {
  if (call.peerId) { // already in a call: politely decline
    connection.invoke("RejectCall", fromId, "busy").catch(() => {});
    return;
  }
  call.incoming = { fromId, fromName, kind, offerSdp };
  startRing();
  $("callerAvatar").textContent = initials(fromName);
  $("callerName").textContent = fromName;
  $("incomingKind").textContent = kind === "video" ? tr().incomingVideo : tr().incomingAudio;
  $("incomingModal").classList.remove("hidden");
}

async function acceptCall() {
  stopRing();
  const incoming = call.incoming;
  $("incomingModal").classList.add("hidden");
  if (!incoming) return;
  call.peerId = incoming.fromId; call.peerName = incoming.fromName; call.kind = incoming.kind; call.restarted = false;
  call.incoming = null;
  try {
    await getLocalMedia(incoming.kind);
    showCallScreen(incoming.fromName, incoming.kind, tr().inCall);
    await createPeerConnection(incoming.fromId);
    await call.pc.setRemoteDescription({ type: "offer", sdp: incoming.offerSdp });
    await flushPendingIce();
    const answer = await call.pc.createAnswer();
    await call.pc.setLocalDescription(answer);
    await connection.invoke("AnswerCall", incoming.fromId, answer.sdp);
  } catch (err) {
    console.error(err); toast(tr().micDenied);
    await connection.invoke("RejectCall", incoming.fromId, "media-error").catch(() => {});
    endCall(false);
  }
}



// ---- Group call (general room) -------------------------------------------
const groupCall = { active: false, kind: "video", tiles: new Map(), pendingKind: null };
function groupTile(userId, name) {
  let tile = groupCall.tiles.get(userId);
  if (tile) return tile;
  tile = document.createElement("div");
  tile.className = "group-tile";
  tile.innerHTML = `<span class="avatar big"></span><img class="hidden" alt="" />
    <span class="tile-name"></span>`;
  tile.querySelector(".avatar").textContent = initials(name || "?");
  tile.querySelector(".avatar").style.background = avatarColor(name || "?");
  tile.querySelector(".tile-name").textContent = name || "";
  $("groupGrid").appendChild(tile);
  groupCall.tiles.set(userId, tile);
  return tile;
}
async function enterGroupCall(kind, announce) {
  groupCall.active = true; groupCall.kind = kind;
  call.kind = kind; call.peerId = GENERAL; call.peerName = tr().generalRoom;
  try {
    await getLocalMedia(kind);
  } catch (err) { console.error(err); toast(tr().micDenied); groupCall.active = false; call.peerId = null; return; }
  showCallScreen(tr().generalRoom, kind, "مكالمة جماعية جارية");
  $("groupGrid").classList.remove("hidden");
  $("callAvatarWrap").classList.add("hidden");
  $("relayVideo").classList.add("hidden");
  groupTile(me.id, me.name + " (" + tr().you + ")");
  startRelayMode();
  $("callDiag").textContent = "مكالمة جماعية عبر السيرفر — كل من ينضم يظهر هنا ✓";
  if (announce) await connection.invoke("StartGroupCall", kind).catch(() => {});
  else await connection.invoke("JoinGroupCall", kind).catch(() => {});
}
function leaveGroupCall(notify) {
  if (!groupCall.active) return;
  groupCall.active = false;
  groupCall.tiles.clear();
  $("groupGrid").innerHTML = "";
  $("groupGrid").classList.add("hidden");
  if (notify) connection.invoke("LeaveGroupCall").catch(() => {});
}
// ---- Server relay fallback (when WebRTC media cannot connect) -----------
const relay = { active: false, audioCtx: null, processor: null, source: null,
                playCtx: null, nextPlayTime: 0, frameTimer: null };
function floatTo16BitPCM(float32) {
  const out = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const v = Math.max(-1, Math.min(1, float32[i]));
    out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
  }
  return out;
}
function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}
function startRelayMode() {
  if (relay.active || !call.peerId || !call.localStream) return;
  relay.active = true;
  $("callDiag").textContent = "وضع الوسيط عبر السيرفر — الصوت والصورة يمران الآن ✓";
  $("callAvatarWrap").classList.toggle("hidden", call.kind === "video");
  try {
    relay.audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    relay.source = relay.audioCtx.createMediaStreamSource(call.localStream);
    relay.processor = relay.audioCtx.createScriptProcessor(4096, 1, 1);
    relay.processor.onaudioprocess = (e) => {
      if (!relay.active || !call.peerId) return;
      const pcm = floatTo16BitPCM(e.inputBuffer.getChannelData(0));
      const audioData = bytesToBase64(new Uint8Array(pcm.buffer));
      if (groupCall.active) connection.invoke("RelayAudioAll", audioData).catch(() => {});
      else connection.invoke("RelayAudio", call.peerId, audioData).catch(() => {});
    };
    relay.source.connect(relay.processor);
    relay.processor.connect(relay.audioCtx.destination);
  } catch (err) { console.warn("relay audio", err); }
  if (call.kind === "video") {
    const canvas = document.createElement("canvas");
    canvas.width = 320; canvas.height = 240;
    const ctx = canvas.getContext("2d");
    relay.frameTimer = setInterval(() => {
      const video = $("localVideo");
      if (groupCall.active) {
        const tile = groupCall.tiles.get(me.id);
        if (tile && video.readyState >= 2) {
          const img = tile.querySelector("img");
          const c = document.createElement("canvas"); c.width = 320; c.height = 240;
          c.getContext("2d").drawImage(video, 0, 0, 320, 240);
          img.src = c.toDataURL("image/jpeg", 0.55);
          img.classList.remove("hidden");
          tile.querySelector(".avatar").classList.add("hidden");
        }
      }
      if (!relay.active || !call.peerId || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const jpeg = canvas.toDataURL("image/jpeg", 0.55).split(",")[1];
      if (!jpeg) return;
      if (groupCall.active) connection.invoke("RelayFrameAll", jpeg).catch(() => {});
      else connection.invoke("RelayFrame", call.peerId, jpeg).catch(() => {});
    }, 500);
  }
}
function stopRelayMode() {
  relay.active = false;
  clearInterval(relay.frameTimer); relay.frameTimer = null;
  try { relay.processor?.disconnect(); relay.source?.disconnect(); } catch { /* ignore */ }
  try { relay.audioCtx?.close(); } catch { /* ignore */ }
  relay.processor = relay.source = relay.audioCtx = null;
  $("relayVideo").classList.add("hidden");
}
function playRelayAudio(base64) {
  try {
    relay.playCtx = relay.playCtx ||
      new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    if (relay.playCtx.state === "suspended") relay.playCtx.resume().catch(() => {});
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const pcm = new Int16Array(bytes.buffer);
    const buffer = relay.playCtx.createBuffer(1, pcm.length, 16000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 0x8000;
    const src = relay.playCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(relay.playCtx.destination);
    const now = relay.playCtx.currentTime;
    relay.nextPlayTime = Math.max(now + 0.05, relay.nextPlayTime || 0);
    src.start(relay.nextPlayTime);
    relay.nextPlayTime += buffer.duration;
  } catch (err) { console.warn("relay play", err); }
}

function endCall(notifyPeer) {
  stopRing();
  if (groupCall.active) leaveGroupCall(true);
  stopRelayMode();
  clearTimeout(call.relayWatchdog);
  clearInterval(call.timer);
  if (notifyPeer && call.peerId && connection) {
    connection.invoke("EndCall", call.peerId).catch(() => {});
  }
  if (call.pc) { call.pc.onconnectionstatechange = null; call.pc.close(); call.pc = null; }
  if (call.localStream) {
    call.localStream.getTracks().forEach((track) => track.stop());
    call.localStream = null;
  }
  call.peerId = null; call.pendingIce = [];
  $("remoteVideo").srcObject = null; $("remoteAudio").srcObject = null; $("localVideo").srcObject = null;
  $("unmuteBtn").classList.add("hidden"); $("callDiag").textContent = "";
  $("callScreen").classList.add("hidden");
}

// ---- PWA ----------------------------------------------------------------
let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
  $("installBtn").classList.remove("hidden");
});
$("installBtn").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installBtn").classList.add("hidden");
});
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js").catch((e) => console.warn(e));
}

// ---- Theme / search / emoji / session -----------------------------------
function applyTheme() {
  const dark = localStorage.getItem("metwally-theme") === "dark";
  document.body.classList.toggle("dark", dark);
  $("themeToggle").textContent = dark ? "☀️" : "🌙";
}
$("themeToggle").addEventListener("click", () => {
  const dark = !document.body.classList.contains("dark");
  localStorage.setItem("metwally-theme", dark ? "dark" : "light");
  applyTheme();
});
applyTheme();

$("userSearch").addEventListener("input", (e) => {
  userFilter = e.target.value.trim().toLowerCase();
  renderUsers();
});

const STICKERS = ["🇾🇪","☕","🗡️","🌴","🏺","🐪","🌙","⭐","🕌","🍯"];
for (const sticker of STICKERS) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = sticker; b.title = "ملصق";
  b.addEventListener("click", async () => {
    $("emojiBar").classList.add("hidden");
    try { await connection.invoke("SendText", selectedId, sticker); sendPop(); } catch { toast(tr().sendFailed); }
  });
  $("emojiBar").appendChild(b);
}
const EMOJIS = ["😀","😂","😍","😎","🤔","😢","😡","👍","👎","👏","🙏","❤️","🔥","🎉","✅","❌","⭐","💯","🚀","☕","🌹","😴","🤝","👋"];
for (const emoji of EMOJIS) {
  const b = document.createElement("button");
  b.type = "button"; b.textContent = emoji;
  b.addEventListener("click", () => {
    const input = $("messageInput");
    input.value += emoji; input.focus();
    input.dispatchEvent(new Event("input"));
  });
  $("emojiBar").appendChild(b);
}
$("emojiBtn").addEventListener("click", () => $("emojiBar").classList.toggle("hidden"));
$("lightboxClose").addEventListener("click", () => $("lightbox").classList.add("hidden"));
$("lightbox").addEventListener("click", (e) => {
  if (e.target === $("lightbox")) $("lightbox").classList.add("hidden");
});
$("unpinBtn").addEventListener("click", () => { pins.delete(selectedId); renderPin(); });
$("cancelReplyBtn").addEventListener("click", () => {
  replyTo = null; $("replyBar").classList.add("hidden");
});

// Paste an image or drop files anywhere on the chat to send them.
document.addEventListener("paste", async (e) => {
  if (!me) return;
  const file = [...(e.clipboardData?.files || [])][0];
  if (file) { e.preventDefault(); await sendFile(file, file.type.startsWith("image/") ? "image" : "file"); }
});
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", async (e) => {
  e.preventDefault();
  if (!me) return;
  const file = [...(e.dataTransfer?.files || [])][0];
  if (file) await sendFile(file, file.type.startsWith("image/") ? "image" : "file");
});

// Log out = forget the saved name and return to the login screen.
$("logoutBtn").addEventListener("click", async () => {
  localStorage.removeItem("metwally-name");
  endCall(false);
  try { await connection?.stop(); } catch { /* already closed */ }
  me = null; users = []; messages.length = 0; unread.clear(); updateTitle();
  $("appScreen").classList.add("hidden");
  $("loginScreen").classList.remove("hidden");
  $("nameInput").value = ""; $("nameInput").focus();
});

// ---- Welcome splash, voice greeting & About -----------------------------
const welcomeAudio = new Audio("audio/welcome.mp3?v=2");
welcomeAudio.preload = "auto";
// Full recorded greeting: only from the About section.
function playWelcome() {
  welcomeAudio.currentTime = 0;
  welcomeAudio.play().catch(() => {});
}
// Simple personal greeting on entry, spoken with the device voice.
let greetPending = false;
function greetByName(name) {
  if (localStorage.getItem("metwally-welcome-sound") === "off") return;
  greetPending = true;
  const speak = () => {
    try {
      const utter = new SpeechSynthesisUtterance(`أهلاً بك يا ${name} في يمن تشات`);
      utter.lang = "ar-SA";
      utter.rate = 0.95;
      const arabic = speechSynthesis.getVoices().find((v) => v.lang.startsWith("ar"));
      if (arabic) utter.voice = arabic;
      utter.onend = () => { greetPending = false; $("welcomePlayBtn").classList.add("hidden"); };
      speechSynthesis.cancel();
      speechSynthesis.speak(utter);
      // If the device has no Arabic voice, still show the greeting button.
      setTimeout(() => { if (greetPending && !speechSynthesis.speaking) $("welcomePlayBtn").classList.remove("hidden"); }, 600);
    } catch { $("welcomePlayBtn").classList.remove("hidden"); }
  };
  speak();
}
document.addEventListener("pointerdown", () => {
  if (greetPending && me && !speechSynthesis.speaking) greetByName(me.name);
});
$("welcomePlayBtn").addEventListener("click", () => { if (me) greetByName(me.name); });
$("playWelcomeBtn").addEventListener("click", () => {
  localStorage.setItem("metwally-welcome-sound", "on");
  $("welcomeSoundToggle").checked = true;
  playWelcome();
});
function showSplash() {
  const splash = $("splash");
  const confetti = $("confetti");
  confetti.innerHTML = "";
  const colors = ["#ffffff", "#ffd54f", "#2e7d32", "#1a1a1a", "#ff8a65"];
  for (let i = 0; i < 42; i++) {
    const piece = document.createElement("i");
    piece.style.insetInlineStart = Math.random() * 100 + "%";
    piece.style.background = colors[i % colors.length];
    piece.style.animationDuration = 1.6 + Math.random() * 1.6 + "s";
    piece.style.animationDelay = Math.random() * 0.5 + "s";
    confetti.appendChild(piece);
  }
  const cities = ["صنعاء", "عدن", "حضرموت", "تعز", "الحديدة", "إب", "مأرب", "سقطرى"];
  const city = cities[Math.floor(Math.random() * cities.length)];
  splash.querySelector("small").textContent = `متولي Ai • بكيل الهمداني • تحية من ${city}`;
  splash.classList.remove("hidden", "fade-out");
  setTimeout(() => splash.classList.add("fade-out"), 2100);
  setTimeout(() => splash.classList.add("hidden"), 2700);
}
$("aboutBtn").addEventListener("click", () => $("aboutModal").classList.remove("hidden"));
$("aboutBtnTop").addEventListener("click", () => $("aboutModal").classList.remove("hidden"));
$("closeAboutBtn").addEventListener("click", () => $("aboutModal").classList.add("hidden"));
$("aboutModal").addEventListener("click", (e) => {
  if (e.target === $("aboutModal")) $("aboutModal").classList.add("hidden");
});
$("welcomeSoundToggle").checked = localStorage.getItem("metwally-welcome-sound") !== "off";
$("welcomeSoundToggle").addEventListener("change", (e) => {
  localStorage.setItem("metwally-welcome-sound", e.target.checked ? "on" : "off");
  if (!e.target.checked) { welcomeAudio.pause(); $("welcomePlayBtn").classList.add("hidden"); }
});

$("hidePreviewToggle").checked = localStorage.getItem("metwally-hide-preview") === "1";
$("hidePreviewToggle").addEventListener("change", (e) =>
  localStorage.setItem("metwally-hide-preview", e.target.checked ? "1" : "0"));
const clearBtn = document.createElement("button");
clearBtn.className = "ghost"; clearBtn.type = "button";
clearBtn.textContent = "🧹 مسح المحادثات المحفوظة";
clearBtn.addEventListener("click", () => {
  if (confirm("مسح كل المحادثات المحفوظة على هذا الجهاز؟")) {
    messages.length = 0; persistMessages(); renderMessages(); renderUsers();
    toast("تم مسح المحادثات المحفوظة");
  }
});
document.querySelector(".about-card .modal-actions").appendChild(clearBtn);
$("shareBtn").addEventListener("click", async () => {
  const shareData = { title: "يمن تشات", text: "من اليمن إلى العالم، تواصل بلا حدود — ادخل يمن تشات:", url: location.origin };
  try {
    if (navigator.share) await navigator.share(shareData);
    else { await navigator.clipboard.writeText(location.origin); toast("تم نسخ الرابط 📋"); }
  } catch { /* user cancelled */ }
});
$("demoBtn").addEventListener("click", () => {
  window.open(location.pathname + "?demo=" + encodeURIComponent("ضيف العرض"), "_blank");
  toast("🎬 افتح النافذة الجديدة وجرّب المحادثة والمكالمة بين النافذتين");
});
$("lockBtn").addEventListener("click", () => {
  const pin = prompt("اكتب رقماً سرياً من 4 أرقام على الأقل (اتركه فارغاً لإلغاء القفل)");
  if (pin === null) return;
  if (!pin.trim()) { localStorage.removeItem("metwally-pin"); toast("تم إلغاء القفل"); return; }
  if (pin.trim().length < 4) { toast("الرقم السري قصير"); return; }
  localStorage.setItem("metwally-pin", pin.trim());
  sessionStorage.setItem("metwally-unlocked", "1");
  toast("🔒 تم تفعيل القفل");
});
$("unlockBtn").addEventListener("click", () => {
  if ($("pinInput").value === localStorage.getItem("metwally-pin")) {
    sessionStorage.setItem("metwally-unlocked", "1");
    $("lockScreen").classList.add("hidden");
  } else $("pinError").textContent = "الرقم السري غير صحيح";
});
if (localStorage.getItem("metwally-pin") && sessionStorage.getItem("metwally-unlocked") !== "1") {
  $("lockScreen").classList.remove("hidden");
}

applyLanguage();
const demoName = new URLSearchParams(location.search).get("demo");
const savedName = localStorage.getItem("metwally-name") || sessionStorage.getItem("metwally-name") || "";
$("nameInput").value = demoName || savedName;
if (demoName && demoName.trim().length >= 2) {
  join();
} else if (savedName.trim().length >= 2) {
  // Saved session: sign back in automatically with the same name.
  $("loginError").textContent = tr().autoJoining(savedName.trim());
  join().then(() => {
    if (me) toast(tr().welcomeBack(me.name));
    else $("loginError").textContent = tr().joinFailed;
  });
}
})();
