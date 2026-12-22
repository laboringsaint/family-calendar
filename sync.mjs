import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { google, apple } from "./providers.mjs";
import { saveSnapshot } from "./import-store.mjs";

const dir = join(homedir(), ".config", "family-calendar");
function read(file) {
  const path = join(dir, file);
  if (statSync(path).mode & 0o077) throw Error("Run chmod 600 on " + path);
  return readFileSync(path, "utf8").trim();
}
function config(file) {
  const raw = read(file);
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Invalid JSON in " + file);
  }
}
async function discover(provider) {
  if (provider === "google")
    return google(
      config("google-client.json").installed,
      read("google-refresh-token"),
    );
  if (provider === "apple") return apple(config("apple.json"));
  throw Error("Choose google or apple");
}
const [command, provider] = process.argv.slice(2);
if (command === "list") {
  const calendars = await discover(provider);
  console.log(
    JSON.stringify(
      calendars.map(({ id, name, zone }) => ({
        provider,
        id,
        name,
        zone: zone || Intl.DateTimeFormat().resolvedOptions().timeZone,
      })),
      null,
      2,
    ),
  );
} else if (!command) {
  const selections = config("calendars.json");
  if (!Array.isArray(selections) || !selections.length)
    throw Error("Select at least one calendar");
  const db = new DatabaseSync(process.env.DB_PATH || "board.sqlite");
  db.exec("PRAGMA busy_timeout=5000");
  db.exec(readFileSync(new URL("./calendar.sql", import.meta.url), "utf8"));
  try {
    for (const [provider, choices] of Object.entries(
      Object.groupBy(selections, (c) => c.provider),
    )) {
      let calendars;
      try {
        calendars = await discover(provider);
      } catch (error) {
        console.error(provider, "discovery failed:", error.message);
        process.exitCode = 1;
        continue;
      }
      for (const choice of choices) {
        try {
          const remote = calendars.find((c) => c.id === choice.id);
          if (!remote) throw Error("Selected calendar not found");
          const zone = remote.zone || choice.zone;
          const rows = await remote.load(zone);
          saveSnapshot(
            db,
            provider,
            { ...choice, name: remote.name, zone },
            rows,
          );
          console.log(provider, remote.name, rows.length, "events imported");
        } catch (error) {
          console.error(provider, choice.name, "import failed:", error.message);
          process.exitCode = 1;
        }
      }
    }
  } finally {
    db.close();
  }
} else throw Error("Use npm run sync or npm run sync -- list google|apple");
