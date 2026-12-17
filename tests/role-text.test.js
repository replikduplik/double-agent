// role-text.js: the instructions a role gets, and the files they send the agent to.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { roleText, skillDir } = require("../core/role-text.js");

for (const role of ["idea", "build"]) {
  test(`the ${role} instructions name files that exist, by their full path`, () => {
    const text = roleText(role);
    assert.doesNotMatch(text, /\$\{CLAUDE_SKILL_DIR\}/);
    assert.doesNotMatch(text, /^---/, "no front matter");
    const named = [...text.matchAll(/`([^`]+\.md)`/g)].map(([, file]) => file).filter((file) => path.isAbsolute(file));
    assert.ok(named.length > 0, "names at least one file");
    for (const file of named) {
      assert.equal(path.dirname(file), skillDir(role));
      assert.ok(fs.existsSync(file), file);
    }
  });
}
