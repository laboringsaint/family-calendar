import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { google, apple, appleTimeZone } from "./providers.mjs";
import { saveSnapshot } from "./import-store.mjs";

const dir = join(homedir(), ".config", "family-calendar");
function read(file, configDir = dir) {
  const path = join(configDir, file);
  if (statSync(path).mode & 0o077) throw Error("Run chmod 600 on " + path);
  return readFileSync(path, "utf8").trim();
}
export function config(file, configDir = dir) {
  const raw = read(file, configDir);
  try {
    return JSON.parse(raw);
  } catch {
    throw Error("Invalid JSON in " + file);
  }
}
async function discover(provider, configDir = dir) {
  if (provider === "google")
    return google(
      config("google-client.json", configDir).installed,
      read("google-refresh-token", configDir),
    );
  if (provider === "apple") return apple(config("apple.json", configDir));
  throw Error("Choose google or apple");
}

export async function syncSelectedCalendars(
  db,
  {
    configDir = dir,
    discoverProvider = (provider) => discover(provider, configDir),
  } = {},
) {
  const selections = config("calendars.json", configDir);
  if (!Array.isArray(selections) || !selections.length)
    throw Error("Select at least one calendar");
  db.exec("PRAGMA busy_timeout=5000");
  const results = [];
  for (const [provider, choices] of Object.entries(
    Object.groupBy(selections, (c) => c.provider),
  )) {
    let calendars;
    try {
      calendars = await discoverProvider(provider);
    } catch (error) {
      for (const choice of choices)
        results.push({
          provider,
          name: choice.name,
          stage: "discovery",
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      continue;
    }
    for (const choice of choices) {
      try {
        const remote = calendars.find((c) => c.id === choice.id);
        if (!remote) throw Error("Selected calendar not found");
        let zone = remote.zone || choice.zone;
        if (provider === "apple") {
          zone = appleTimeZone(remote.zone, choice.zone);
          if (remote.zone && remote.zone !== zone)
            console.warn(
              "apple",
              choice.name,
              "using configured time zone",
              zone,
              "instead of unsupported server time zone",
              remote.zone,
            );
        }
        const rows = await remote.load(zone);
        saveSnapshot(
          db,
          provider,
          { ...choice, name: remote.name, zone },
          rows,
        );
        results.push({
          provider,
          name: remote.name,
          ok: true,
          events: rows.length,
        });
      } catch (error) {
        results.push({
          provider,
          name: choice.name,
          stage: "import",
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return { ok: results.every((result) => result.ok), results };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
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
    const db = new DatabaseSync(process.env.DB_PATH || "board.sqlite");
    db.exec(readFileSync(new URL("./calendar.sql", import.meta.url), "utf8"));
    try {
      const report = await syncSelectedCalendars(db);
      for (const result of report.results) {
        if (result.ok)
          console.log(
            result.provider,
            result.name,
            result.events,
            "events imported",
          );
        else if (result.stage === "discovery")
          console.error(
            result.provider,
            "discovery failed:",
            result.error,
          );
        else
          console.error(
            result.provider,
            result.name,
            "import failed:",
            result.error,
          );
      }
      if (!report.ok) process.exitCode = 1;
    } finally {
      db.close();
    }
  } else throw Error("Use npm run sync or npm run sync -- list google|apple");
}
