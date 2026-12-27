import { handwritingApi } from "./handwriting.mjs";
import { assistant, boardEvents } from "./assistant-api.mjs";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { syncSelectedCalendars } from "./sync.mjs";
import { appleEventEdits } from "./apple-event-edits.mjs";
import { calendarApi } from "./calendar.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const voiceScript = fileURLToPath(new URL("./start-voice.sh", import.meta.url));
let launchingVoice = false;
let syncingCalendars = false;
const db = new DatabaseSync(process.env.DB_PATH || "board.sqlite");
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS layers(id TEXT PRIMARY KEY, strokes TEXT NOT NULL)",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS stickers(month TEXT PRIMARY KEY, placements TEXT NOT NULL)",
);
const getStickers = db.prepare("SELECT placements FROM stickers WHERE month=?");
const putStickers = db.prepare(
  "INSERT INTO stickers(month,placements) VALUES(?,?) ON CONFLICT(month) DO UPDATE SET placements=excluded.placements",
);
const handleCalendar = calendarApi(db);
const handleAppleEventEdit = appleEventEdits(db);
const handwriting = handwritingApi(db);
const put = db.prepare("INSERT OR REPLACE INTO layers VALUES (?,?)");
createServer(async (req, res) => {
  try {
    const path = req.url.split("?")[0];
    if (path === "/api/board/deleted-ink" && req.method === "GET") {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify(
          db
            .prepare(
              "SELECT tile_date,stroke_id FROM event_ink WHERE event_id IS NULL",
            )
            .all(),
        ),
      );
    }
    if (path === "/api/calendar/handwriting")
      return await handwriting(req, res);
    if (path === "/api/board/events") return await boardEvents(req, res);
    if (path.startsWith("/api/v1/")) return await assistant(req, res, path);
    if (path === "/api/desktop/chatgpt") {
      const port = req.socket.localPort;
      const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
      if (req.method !== "POST") return res.writeHead(405).end();
      if (
        !origins.includes(req.headers.origin) ||
        req.headers.origin !== "http://" + req.headers.host ||
        req.headers["x-board-action"] !== "launch"
      ) {
        return res.writeHead(403).end();
      }
      if (launchingVoice) return res.writeHead(409).end();
      launchingVoice = true;
      execFile(
        "systemd-run",
        [
          "--user",
          "--collect",
          "--pipe",
          "--wait",
          "--property=RuntimeMaxSec=18s",
          "--",
          "/bin/bash",
          voiceScript,
        ],
        { timeout: 20000 },
        (error) => {
          launchingVoice = false;
          res.writeHead(error ? 503 : 204).end();
        },
      );
      return;
    }
    if (path === "/api/calendar/sync") {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json");
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return res.writeHead(405).end(JSON.stringify({ error: "Use POST" }));
      }
      const port = req.socket.localPort;
      const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
      if (
        !origins.includes(req.headers.origin) ||
        req.headers.origin !== "http://" + req.headers.host ||
        req.headers["x-board-action"] !== "sync"
      )
        return res.writeHead(403).end(JSON.stringify({ error: "Forbidden" }));
      if (syncingCalendars)
        return res
          .writeHead(409)
          .end(JSON.stringify({ error: "Calendar sync already running" }));
      syncingCalendars = true;
      try {
        const report = await syncSelectedCalendars(db);
        return res.writeHead(report.ok ? 200 : 502).end(JSON.stringify(report));
      } catch (error) {
        return res.writeHead(500).end(
          JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : "Sync failed",
          }),
        );
      } finally {
        syncingCalendars = false;
      }
    }
    const stickers = /^\/api\/board\/stickers\/(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(
      path,
    );
    if (stickers) {
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json");
      if (req.method === "GET")
        return res.end(getStickers.get(stickers[1])?.placements ?? "[]");
      if (
        req.method !== "PUT" ||
        req.headers["content-type"] !== "application/json"
      )
        return res.writeHead(405).end();
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 1024 * 1024) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      let entries;
      try {
        entries = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        return res.writeHead(400).end();
      }
      if (
        !Array.isArray(entries) ||
        !entries.every(
          (s) =>
            s &&
            typeof s.id === "string" &&
            typeof s.name === "string" &&
            s.name.length <= 64 &&
            [s.x, s.y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
        ) ||
        new Set(entries.map((s) => s.id)).size !== entries.length
      )
        return res.writeHead(400).end();
      putStickers.run(stickers[1], JSON.stringify(entries));
      return res.writeHead(204).end();
    }
    if (path.startsWith("/api/calendar/apple-events/"))
      return await handleAppleEventEdit(req, res);
    if (path.startsWith("/api/calendar/"))
      return await handleCalendar(req, res);
    if (path === "/api" && req.method === "GET") {
      res.setHeader("Cache-Control", "no-store");
      return res.end(
        JSON.stringify(
          Object.fromEntries(
            db
              .prepare("SELECT * FROM layers")
              .all()
              .map((r) => [r.id, JSON.parse(r.strokes)]),
          ),
        ),
      );
    }
    if (
      /^\/api\/[a-z0-9-]+$/.test(path) &&
      req.method === "PUT" &&
      req.headers["content-type"] === "application/json"
    ) {
      let data = "";
      for await (const part of req) {
        data += part;
        if (data.length > 32000000) throw Error();
      }
      if (!Array.isArray(JSON.parse(data))) throw Error();
      put.run(path.slice(5), data);
      return res.end("ok");
    }
    if (path !== "/" && !/^\/assets\/[\w.-]+$/.test(path)) {
      res.statusCode = 404;
      return res.end();
    }
    const file = path === "/" ? "index.html" : path;
    res.setHeader(
      "Content-Type",
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".woff2": "font/woff2",
      }[extname(file)] || "application/octet-stream",
    );
    res.end(await readFile("dist/" + file));
  } catch {
    res.statusCode = 500;
    res.end();
  }
}).listen(Number(process.env.PORT || 4173), "127.0.0.1", () =>
  console.log("Chalkboard ready"),
);
