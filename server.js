
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const multer = require("multer");
const { Server } = require("socket.io");
const { rateLimit } = require("express-rate-limit");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, "uploads");
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, "chat.sqlite");

const CHAT_PASSWORD = process.env.CHAT_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;

if (!CHAT_PASSWORD || CHAT_PASSWORD.length < 8) {
  console.error("Set CHAT_PASSWORD to a value at least 8 characters long.");
  process.exit(1);
}

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error("Set SESSION_SECRET to a random string at least 32 characters long.");
  process.exit(1);
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK(kind IN ('text','photo')),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const columns = db.prepare("PRAGMA table_info(messages)").all();

if (!columns.some(column => column.name === "sender")) {
  db.exec("ALTER TABLE messages ADD COLUMN sender TEXT NOT NULL DEFAULT 'Heart'");
}

const getMessages = db.prepare(
  "SELECT id, kind, body, created_at, sender FROM messages ORDER BY id DESC LIMIT 200"
);

const getMessage = db.prepare(
  "SELECT id, kind, body FROM messages WHERE id = ?"
);

const insertMessage = db.prepare(
  "INSERT INTO messages (kind, body, created_at, sender) VALUES (?, ?, ?, ?)"
);

const deleteMessage = db.prepare(
  "DELETE FROM messages WHERE id = ?"
);

app.set("trust proxy", 1);
app.use(express.json({ limit: "20kb" }));

const sessionMiddleware = session({
  store: new SQLiteStore({
    db: "sessions.sqlite",
    dir: DATA_DIR,
    concurrentDB: true
  }),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  name: "meandme.sid",
  cookie: {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

app.use(sessionMiddleware);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many attempts. Please wait 15 minutes and try again."
  }
});

const requireAuth = (req, res, next) => {
  if (req.session && req.session.allowed === true) return next();
  return res.status(401).json({
    error: "Please unlock the room first."
  });
};

const requireIdentity = (req, res, next) => {
  if (["Heart", "Chocolate"].includes(req.session.identity)) return next();
  return res.status(403).json({
    error: "Choose your identity first."
  });
};

app.use(express.static(path.join(__dirname, "public")));

app.get("/api/session", (req, res) => {
  res.json({
    unlocked: req.session.allowed === true,
    identity: req.session.identity || null
  });
});

app.post("/api/login", loginLimiter, (req, res) => {
  const supplied = String(req.body.password || "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(CHAT_PASSWORD);
  const match = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!match) {
    return res.status(401).json({
      error: "That password isn't correct."
    });
  }

  req.session.regenerate(err => {
    if (err) {
      return res.status(500).json({
        error: "Could not start a secure session."
      });
    }

    req.session.allowed = true;

    req.session.save(err2 => {
      if (err2) {
        return res.status(500).json({
          error: "Could not save your session."
        });
      }

      res.json({ ok: true });
    });
  });
});

app.post("/api/identity", requireAuth, (req, res) => {
  if (["Heart", "Chocolate"].includes(req.session.identity)) {
    return res.json({
      ok: true,
      identity: req.session.identity
    });
  }

  const identity = req.body.identity;

  if (!["Heart", "Chocolate"].includes(identity)) {
    return res.status(400).json({
      error: "Choose Heart or Chocolate."
    });
  }

  req.session.identity = identity;

  req.session.save(err => {
    if (err) {
      return res.status(500).json({
        error: "Could not save your identity."
      });
    }

    res.json({ ok: true, identity });
  });
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.clearCookie("meandme.sid", {
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production"
    });

    res.json({ ok: true });
  });
});

app.get("/api/messages", requireAuth, requireIdentity, (req, res) => {
  res.json(getMessages.all().reverse());
});

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),

  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    cb(null, crypto.randomUUID() + ext);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 8 * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) {
      return cb(new Error("Please choose a JPG, PNG, WEBP or GIF image."));
    }

    cb(null, true);
  }
});

app.post(
  "/api/photos",
  requireAuth,
  requireIdentity,
  (req, res, next) => {
    upload.single("photo")(req, res, err => {
      if (err) {
        return res.status(400).json({
          error: err.message || "Upload failed."
        });
      }

      next();
    });
  },
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        error: "Choose an image first."
      });
    }

    const url = "/uploads/" + req.file.filename;
    const createdAt = new Date().toISOString();
    const sender = req.session.identity;

    const result = insertMessage.run(
      "photo",
      url,
      createdAt,
      sender
    );

    const message = {
      id: Number(result.lastInsertRowid),
      kind: "photo",
      body: url,
      created_at: createdAt,
      sender
    };

    io.to("private-room").emit("message:new", message);
    res.json(message);
  }
);

// Delete any message or photo from the shared chat
app.delete(
  "/api/messages/:id",
  requireAuth,
  requireIdentity,
  (req, res) => {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(400).json({
        error: "Invalid message."
      });
    }

    const message = getMessage.get(id);

    if (!message) {
      return res.status(404).json({
        error: "Message not found. It may already be deleted."
      });
    }

    deleteMessage.run(id);

    if (message.kind === "photo" && message.body.startsWith("/uploads/")) {
      const filename = path.basename(message.body);
      const filePath = path.join(UPLOAD_DIR, filename);

      fs.unlink(filePath, err => {
        if (err && err.code !== "ENOENT") {
          console.error("Could not delete photo file:", err.message);
        }
      });
    }

    io.to("private-room").emit("message:deleted", { id });
    res.json({ ok: true, id });
  }
);

app.use(
  "/uploads",
  requireAuth,
  express.static(UPLOAD_DIR, {
    fallthrough: false,
    setHeaders: res => {
      res.setHeader("Cache-Control", "private, max-age=86400");
    }
  })
);

io.engine.use(sessionMiddleware);

io.use((socket, next) => {
  if (socket.request.session && socket.request.session.allowed === true) {
    return next();
  }

  next(new Error("Unauthorized"));
});

io.on("connection", socket => {
  socket.join("private-room");

  socket.on("message:send", raw => {
    const sessionData = socket.request.session;
    const sender = sessionData && sessionData.identity;

    if (!["Heart", "Chocolate"].includes(sender)) return;

    const text = String(raw || "").trim();

    if (!text || text.length > 2000) return;

    const createdAt = new Date().toISOString();

    const result = insertMessage.run(
      "text",
      text,
      createdAt,
      sender
    );

    io.to("private-room").emit("message:new", {
      id: Number(result.lastInsertRowid),
      kind: "text",
      body: text,
      created_at: createdAt,
      sender
    });
  });
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

server.listen(PORT, () => {
  console.log(`Me & Me is listening on ${PORT}`);
});
        
