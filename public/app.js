
const $ = (id) => document.getElementById(id);
const loginView = $("loginView"), chatView = $("chatView");
const messagesEl = $("messages"), loginError = $("loginError"), chatError = $("chatError");
let socket;

async function api(url, options = {}) {
  const response = await fetch(url, { credentials: "same-origin", ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
function showLogin() { loginView.hidden = false; chatView.hidden = true; if (socket) socket.disconnect(); }
function showChat() { loginView.hidden = true; chatView.hidden = false; connectSocket(); }
function stamp(value) {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function renderMessage(message) {
  const empty = messagesEl.querySelector(".empty");
  if (empty) empty.remove();
  const item = document.createElement("div");
  item.className = "bubble" + (message.kind === "photo" ? " photo" : "");
  if (message.kind === "photo") {
    const img = document.createElement("img");
    img.src = message.body;
    img.alt = "Shared photo";
    img.loading = "lazy";
    item.appendChild(img);
  } else {
    item.appendChild(document.createTextNode(message.body));
  }
  const time = document.createElement("span");
  time.className = "time";
  time.textContent = stamp(message.created_at);
  item.appendChild(time);
  item.dataset.id = message.id;
  messagesEl.appendChild(item);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}
async function loadMessages() {
  const messages = await api("/api/messages");
  messagesEl.replaceChildren();
  if (!messages.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Your conversation starts here. ✨";
    messagesEl.appendChild(empty);
  } else messages.forEach(renderMessage);
}
function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("message:new", renderMessage);
  socket.on("connect_error", () => { chatError.textContent = "Connection interrupted. Please refresh."; });
}
$("togglePassword").addEventListener("click", () => {
  const input = $("password");
  input.type = input.type === "password" ? "text" : "password";
  $("togglePassword").textContent = input.type === "password" ? "Show" : "Hide";
});
$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  loginError.textContent = "";
  const button = event.currentTarget.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    await api("/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: $("password").value })
    });
    $("password").value = "";
    await loadMessages();
    showChat();
  } catch (error) { loginError.textContent = error.message; }
  finally { button.disabled = false; }
});
$("composer").addEventListener("submit", event => {
  event.preventDefault();
  const input = $("messageInput");
  const text = input.value.trim();
  if (!text || !socket || !socket.connected) return;
  socket.emit("message:send", text);
  input.value = "";
  input.focus();
});
$("photoInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  chatError.textContent = "";
  const form = new FormData();
  form.append("photo", file);
  try {
    await api("/api/photos", { method: "POST", body: form });
  } catch (error) { chatError.textContent = error.message; }
  event.target.value = "";
});
$("logout").addEventListener("click", async () => {
  try { await api("/api/logout", { method: "POST" }); } finally { showLogin(); }
});
(async () => {
  try {
    const state = await api("/api/session");
    if (state.unlocked) { await loadMessages(); showChat(); }
  } catch (_) {}
})();
    
