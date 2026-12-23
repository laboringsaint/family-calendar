import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

test("Ubuntu startup preserves existing units and keeps credentials out of launchers", {
  skip: process.getuid?.() === 0 || process.platform === "win32",
}, (t) => {
  const home = mkdtempSync("/tmp/board-startup-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const file = (path) => join(home, path);
  const read = (path) => readFileSync(file(path), "utf8");
  const units = ".config/systemd/user/";
  const desktop = ".config/autostart/family-board.desktop";
  for (const dir of ["dist", "chuchote", units, ".config/autostart", ".config/family-calendar"])
    mkdirSync(file(dir), { recursive: true });
  for (const path of ["dist/index.html", "board.sqlite", ".config/family-calendar/calendars.json"])
    writeFileSync(file(path), "");
  writeFileSync(file(desktop), "old launcher");
  copyFileSync("startup.sh", file("startup.sh"));
  function mock(name, body) {
    writeFileSync(file(name), "#!/bin/sh\n" + body, { mode: 0o700 });
  }
  mock("uname", "echo Linux");
  mock("systemctl", 'echo "$*"; case "$*" in *cat*) [ "$*" = "cat ollama.service" ];; esac');
  for (const name of ["sudo", "systemd-run", "chromium", "curl", "chatgpt", "wmctrl", "tunnel-client"])
    mock(name, 'echo "' + name + ' $*"');
  mock("sleep", "exit 0");
  function run(action) {
    const result = spawnSync("bash", [file("startup.sh"), action], {
      encoding: "utf8",
      env: { HOME: home, PATH: home + ":" + process.env.PATH, CONTROL_PLANE_API_KEY: "test-secret" },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout + result.stderr, /test-secret/);
    return result.stdout;
  }
  const output = run("install");
  assert.match(output, /enable family-board.service family-import.timer family-tunnel.service/);
  assert.match(output, /sudo systemctl enable ollama.service/);
  assert.match(output, /sudo loginctl enable-linger/);
  assert.match(read(units + "family-tunnel.service"), /--profile chuchote --control-plane.poll-channel=main/);
  assert.doesNotMatch(read(units + "family-tunnel.service"), /test-secret/);
  assert.equal(statSync(file(".config/family-calendar/tunnel.env")).mode & 0o777, 0o600);
  writeFileSync(file(units + "family-board.service"), "custom");
  run("install");
  assert.equal(read(units + "family-board.service"), "custom");
  assert.equal(read(desktop + ".before-startup"), "old launcher");
  assert.match(read(desktop), /startup.sh login/);
  const login = run("login");
  assert.match(login, /systemd-run .*chatgpt/);
  assert.match(login, /chromium --start-maximized http:\/\/127.0.0.1:4173/);
  assert.doesNotMatch(login, /kiosk|start-voice/);
});
