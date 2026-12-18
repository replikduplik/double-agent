// role-text.js: the instructions a role gets, and the files they send the agent to.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { roleText, skillDir } = require("../core/role-text.js");

test("Windows line endings keep skill metadata out of the instructions", (t) => {
  t.mock.method(fs, "readFileSync", () => "---\r\nname: idea\r\n---\r\n\r\nFirst\r\nSecond\r\n");
  assert.equal(roleText("idea"), "First\nSecond");
});

for (const role of ["idea", "build"]) {
  test(`the ${role} instructions name files that exist, by their full path`, () => {
    const text = roleText(role);
    assert.doesNotMatch(text, /\$\{CLAUDE_SKILL_DIR\}/);
    assert.doesNotMatch(text, /^---/, "no front matter");
    const named = [...text.matchAll(/`([^`]+\.md)`/g)].map(([, file]) => file).filter((file) => path.isAbsolute(file));
    assert.match(text, /Session paused.*no more tool calls, including reads.*Skip role switches/);
    assert.match(text, /denied the write before execution because it belongs to the other role/);
    const handover = path.resolve(skillDir(role), "..", "handover.md");
    assert.ok(named.some(file => path.resolve(file) === handover));
    assert.ok(named.some(file => path.dirname(file) === skillDir(role)));
    for (const file of named) {
      if (path.resolve(file) !== handover) assert.equal(path.dirname(file), skillDir(role));
      assert.ok(fs.existsSync(file), file);
    }
  });
}
