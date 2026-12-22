// One-time desktop authorization. Secrets stay in the user's config directory.
import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const dir = join(homedir(), ".config", "family-calendar");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const client = JSON.parse(
  readFileSync(join(dir, "google-client.json"), "utf8"),
).installed;
if (!client?.client_id || !client.client_secret)
  throw Error("Expected a Google desktop OAuth client file");
const state = randomBytes(32).toString("base64url");
const verifier = randomBytes(48).toString("base64url");
const server = createServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
const redirect_uri = "http://127.0.0.1:" + server.address().port + "/";
const params = new URLSearchParams({
  client_id: client.client_id,
  redirect_uri,
  state,
  response_type: "code",
  scope:
    "https://www.googleapis.com/auth/calendar.events.readonly https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  access_type: "offline",
  prompt: "consent",
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
});
const timer = setTimeout(() => server.close(), 300000);
server.on("request", async (req, res) => {
  const url = new URL(req.url, redirect_uri);
  if (url.pathname !== "/" || url.searchParams.get("state") !== state) {
    res.writeHead(400);
    res.end("Invalid login request");
    return;
  }
  clearTimeout(timer);
  server.close();
  try {
    const code = url.searchParams.get("code");
    if (!code) throw Error();
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id: client.client_id,
        client_secret: client.client_secret,
        code,
        redirect_uri,
        code_verifier: verifier,
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(30000),
    });
    const token = await response.json();
    if (!response.ok || !token.refresh_token) throw Error();
    writeFileSync(join(dir, "google-refresh-token"), token.refresh_token, {
      mode: 0o600,
    });
    res.end("Google Calendar connected. You can close this tab.");
    console.log("Google Calendar connected.");
  } catch {
    process.exitCode = 1;
    res.writeHead(400);
    res.end("Authorization failed. Retry from the terminal.");
  }
});
console.log(
  "Open this URL on this computer within five minutes:\nhttps://accounts.google.com/o/oauth2/v2/auth?" +
    params,
);
