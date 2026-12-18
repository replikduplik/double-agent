// Simulate subprocess failures without depending on a machine's output limit.
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const { test } = require("node:test");

test("a truncated Git file list or a subprocess error cannot clear a write", (t) => {
  let response;
  t.mock.method(childProcess, "spawnSync", () => response);
  const { shellTargets } = require("../core/guard.js");
  for (response of [
    { status: 0, stdout: "src/file\0project/br" },
    { status: null, stdout: "src/file\0", signal: "SIGTERM" },
    { status: 0, stdout: "src/file\0", error: new Error("ENOBUFS") },
  ]) {
    const result = shellTargets("git stash", process.cwd(), process.cwd());
    assert.match(result.reason, /incomplete Git file list|inspection failed/);
    assert.equal(result.targets, undefined);
  }
});
