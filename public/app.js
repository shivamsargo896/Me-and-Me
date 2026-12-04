
const $ = id => document.getElementById(id);

const identityView = $("identityView");
const loginView = $("loginView");
const chatView = $("chatView");
const messagesEl = $("messages");
const loginError = $("loginError");
const chatError = $("chatError");
const identityError = $("identityError");

const IDENTITY_KEY = "meandme_identity";

let socket = null;
let myIdentity = localStorage.getItem(IDENTITY_KEY);

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Something went wrong.");
  }

  return data;
}

function showIdentity() {
  identityView.hidden = false;
  loginView.hidden = true;
  chatView.hidden = true;

  if (socket) socket.disconnect();
}

function showLogin() {
  identityView.hidden = true;
  loginView.hidden = false;
  chatView.hidden = true;

  $("selectedIdentity").textContent =
    myIdentity === "Heart" ? "❤️ Heart" : "🍫 Chocolate";

  if (socket) socket.disconnect();
}

function showChat() {
  identityView.hidden = true;
  loginView.hidden = true;
  chatView.hidden = false;

  connectSocket();
}

async function saveIdentity(identity) {
  await api("/api/identity", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ identity })
  });
}

function stamp(value) {
  return new Date(value).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });
}

function removeMessage(id) {
  const item = messagesEl.querySelector(`[data-id="${id}"]`);

  if (item) item.remove();

  if (!messagesEl.querySelector(".bubble")) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "Your conversation starts here. ✨";
    messagesEl.appendChild(empty);
  }
}

function renderMessage(message) {
  if (messagesEl.querySelector(`[data-id="${message.id}"]`)) {
    return;
  }

  const empty = messagesEl.querySelector(".empty");
  if (empty) empty.remove();

  const sender = message.sender || "Heart";
  const isMine = sender === myIdentity;

  const item = document.createElement("div");

  item.className =
    "bubble " +
    (isMine ? "outgoing" : "incoming") +
    (message.kind === "photo" ? " photo" : "");

  item.dataset.id = message.id;

  const name = document.createElement("span");
  name.className = "sender-name";
  name.textContent =
    sender === "Heart" ? "❤️ Heart" : "🍫 Chocolate";

  item.appendChild(name);

  if (message.kind === "photo") {
    const img = document.createElement("img");
    img.src = message.body;
    img.alt = "Shared photo";
    img.loading = "lazy";
    item.appendChild(img);
  } else {
    const body = document.createElement("div");
    body.className = "message-body";
    body.textContent = message.body;
    item.appendChild(body);
  }

  const bottom = document.createElement("div");
  bottom.className = "message-bottom";

  const time = document.createElement("span");
  time.className = "time";
  time.textContent = stamp(message.created_at);

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "delete-message";
  deleteButton.textContent = "🗑️";
  deleteButton.title = "Delete message or photo";

  deleteButton.addEventListener("click", async () => {
    const confirmed = confirm(
      "Delete this message or photo for both of you?"
    );

    if (!confirmed) return;

    deleteButton.disabled = true;

    try {
      await api(`/api/messages/${message.id}`, {
        method: "DELETE"
      });

      removeMessage(message.id);
    } catch (error) {
      chatError.textContent = error.message;
      deleteButton.disabled = false;
    }
  });

  bottom.appendChild(time);
  bottom.appendChild(deleteButton);
  item.appendChild(bottom);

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
  } else {
    messages.forEach(renderMessage);
  }
}

function connectSocket() {
  if (socket) socket.disconnect();

  socket = io();

socket.on("connect", () => {
  chatError.textContent = "";

  loadMessages().catch(error => {
    chatError.textContent = error.message;
  });
});

  socket.on("message:new", message => {
    renderMessage(message);
  });

  socket.on("message:deleted", data => {
    removeMessage(data.id);
  });

  socket.on("connect_error", () => {
    chatError.textContent = "Reconnecting... Please wait.";
  });
}

async function enterWithIdentity(identity) {
  identityError.textContent = "";

  myIdentity = identity;
  localStorage.setItem(IDENTITY_KEY, identity);

  try {
    const state = await api("/api/session");

    if (state.unlocked) {
      await saveIdentity(identity);
      await loadMessages();
      showChat();
    } else {
      showLogin();
    }
  } catch (error) {
    identityError.textContent = error.message;
  }
}

$("chooseHeart").addEventListener("click", () => {
  if (!myIdentity) enterWithIdentity("Heart");
});

$("chooseChocolate").addEventListener("click", () => {
  if (!myIdentity) enterWithIdentity("Chocolate");
});

$("togglePassword").addEventListener("click", () => {
  const input = $("password");

  input.type =
    input.type === "password" ? "text" : "password";

  $("togglePassword").textContent =
    input.type === "password" ? "Show" : "Hide";
});

$("loginForm").addEventListener("submit", async event => {
  event.preventDefault();
  loginError.textContent = "";

  const button = event.currentTarget.querySelector(
    "button[type=submit]"
  );

  button.disabled = true;

  try {
    await api("/api/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        password: $("password").value
      })
    });

    $("password").value = "";

    await saveIdentity(myIdentity);
    await loadMessages();
    showChat();
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

$("composer").addEventListener("submit", event => {
  event.preventDefault();

  const input = $("messageInput");
  const text = input.value.trim();

  if (!text) return;

  if (!socket || !socket.connected) {
    chatError.textContent =
      "Connecting... Please try again in a moment.";
    return;
  }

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
    await api("/api/photos", {
      method: "POST",
      body: form
    });
  } catch (error) {
    chatError.textContent = error.message;
  }

  event.target.value = "";
});

$("logout").addEventListener("click", async () => {
  try {
    await api("/api/logout", {
      method: "POST"
    });
  } catch (error) {
    chatError.textContent = error.message;
    return;
  }

  showLogin();
});

(async function start() {
  try {
    const state = await api("/api/session");

    if (
      myIdentity &&
      !["Heart", "Chocolate"].includes(myIdentity)
    ) {
      localStorage.removeItem(IDENTITY_KEY);
      myIdentity = null;
    }

    if (state.unlocked) {
      if (!myIdentity) {
        showIdentity();
        return;
      }

      await saveIdentity(myIdentity);
      await loadMessages();
      showChat();
    } else if (myIdentity) {
      showLogin();
    } else {
      showIdentity();
    }
  } catch (error) {
    showIdentity();
    identityError.textContent =
      "Please refresh and try again.";
  }
})();
    
