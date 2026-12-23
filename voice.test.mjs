import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("voice launcher checks focus, starts a missing app and leaves floating controls alone", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "voice-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function mock(name, body) {
    writeFileSync(join(dir, name), "#!/bin/sh\n" + body, { mode: 0o700 });
  }
  mock("sleep", "exit 0");
  mock("systemd-run", 'echo "start $*"; touch "$MOCK_DIR/running"');
  mock(
    "wmctrl",
    `if [ "$1" = "-lx" ]; then
   echo '0x00000001 0 chromium.Chromium host ChatGPT'
   if [ "$COLD" != yes ] || [ -f "$MOCK_DIR/running" ]; then
     echo '0x00a00004 0 chatgpt (/home/isaac/.config/Codex).Chatgpt Asahel ChatGPT'
     echo '0x00a00042 0 chatgpt (/home/isaac/.config/Codex).Chatgpt Asahel ChatGPT'
   fi
 else echo "focus $*"; fi`,
  );
  mock(
    "xdotool",
    'if [ "$1" = getactivewindow ]; then echo "$ACTIVE"; else echo "$*"; fi',
  );
  function run(active, cold = "no") {
    return spawnSync("/bin/bash", ["start-voice.sh"], {
      encoding: "utf8",
      env: {
        PATH: dir + ":/usr/bin:/bin",
        MOCK_DIR: dir,
        ACTIVE: String(active),
        COLD: cold,
      },
    });
  }
  const wrong = run(1);
  assert.notEqual(wrong.status, 0);
  assert.equal(wrong.stdout.trim(), "focus -ia 0x00a00004");
  const expected =
    "focus -ia 0x00a00004\nkey --clearmodifiers ctrl+alt+shift+v\nwindowminimize 0x00a00004\n";
  const warm = run(0xa00004);
  assert.equal(warm.status, 0, warm.stderr);
  assert.equal(warm.stdout, expected);
  const cold = run(0xa00004, "yes");
  assert.equal(cold.status, 0, cold.stderr);
  assert.equal(
    cold.stdout,
    "start --user --collect --property=Type=exec -- chatgpt\n" + expected,
  );
});
