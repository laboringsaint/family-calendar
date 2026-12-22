import { calendarApi } from "./calendar.mjs";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
const db = new DatabaseSync(process.env.DB_PATH || "board.sqlite");
db.exec(
  "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS layers(id TEXT PRIMARY KEY, strokes TEXT NOT NULL)",
);
const handleCalendar = calendarApi(db);
const put = db.prepare("INSERT OR REPLACE INTO layers VALUES (?,?)");
createServer(async (req, res) => {
  try {
    const path = req.url.split("?")[0];
    if (path.startsWith("/api/calendar/")) return await handleCalendar(req, res);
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
