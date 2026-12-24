// Only the parser sees these examples. Never run the sample shell commands.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { shellTargets, findViolation } = require("../core/guard.js");

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "role-policy-")));
for (const dir of ["src", "project/briefs", "project/wiki"]) fs.mkdirSync(path.join(root, dir), { recursive: true });
for (const file of ["src/a.js", "project/status.md", "project/briefs/a.md"]) fs.writeFileSync(path.join(root, file), "");

function denied(command, role) {
  const { targets, reason } = shellTargets(command, root, root);
  return Boolean(reason || findViolation({ targets, root, role, rolesDir: path.join(root, ".roles") }));
}

const cases = {
  build: {
    protected: [
      "touch project/briefs/a.md", "touch proj*/briefs/a.md", "touch */briefs/a.md",
      "timeout 5 touch project/briefs/a.md", "find project/briefs -exec touch {} +",
      "bash <<'END'\ntouch project/briefs/a.md\nEND",
      "apply_patch <<'END'\n*** Begin Patch\n*** Update File: project/briefs/a.md\n*** End Patch\nEND",
      "git -C project restore briefs/a.md", "git checkout HEAD project/briefs/a.md",
      "git checkout .", "git restore 'proj*/briefs/a.md'",
    ],
    ordinary: [
      "touch src/*.js", "cat project/briefs/*.md", "git status --short", "git -C project status",
      "git checkout feat/topic", "git restore --staged project/briefs/a.md",
      "find project -name '*.md' -print", "printf x | xargs echo", "timeout 2 cat project/status.md",
      "cat <<'END'\ntouch project/briefs/a.md\nEND", "F=src/a.js; touch \"$F\"",
      "apply_patch <<'END'\n*** Begin Patch\n*** Update File: src/a.js\n*** End Patch\nEND",
    ],
  },
  idea: {
    protected: ["touch src/a.js", "timeout 5 touch src/a.js", "git -C src restore a.js", "bash -s <<'END'\ntouch src/a.js\nEND"],
    ordinary: ["touch project/briefs/*.md", "git restore -s HEAD -- project/briefs/a.md",
      "truncate -s 0 project/status.md", "git -C project restore briefs/a.md", "cat src/a.js"],
  },
};

for (const [role, groups] of Object.entries(cases)) {
  for (const [kind, commands] of Object.entries(groups)) {
    test(role + " classifies " + kind + " shell examples", () => {
      const mismatches = commands.filter(command => denied(command, role) !== (kind === "protected"));
      assert.deepEqual(mismatches, []);
    });
  }
}

test("unresolved writes ask for an explicit path while ordinary reads stay available", () => {
  for (const input of ['touch "$FILE"', "cd $DIR && touch draft.md", "touch src/**/a.js", "xargs touch", "find project -delete",
    "apply_patch < edit.patch", "cat <<EOF\n$(touch example)\nEOF"]) {
    assert.match(shellTargets(input, root, root).reason, /explicit file paths/, input);
  }
  assert.equal(denied('cat "$FILE"', "idea"), false);
  assert.equal(denied('F=project/status.md; touch "$F"', "build"), false);
  assert.equal(denied("touch ..name", "idea"), true);
});

test("a command that cannot be read is sent back to be rewritten, not to the user", () => {
  // Each pair is a blocked command and the same work with its paths written out.
  for (const [blocked, rewritten] of [
    ['export NOTES="$OUT/notes.json"; echo x > "$NOTES"', "echo x > /tmp/notes.json"],
    ['for f in a b; do echo x > "src/$f.js"; done', "echo x > src/a.js; echo x > src/b.js"],
    ["find src -name '*.js' -delete", "rm src/a.js"],
    ["cd $DIR && touch a.js", "cd src && touch a.js"],
  ]) {
    const { reason } = shellTargets(blocked, root, root);
    assert.match(reason, /Rewrite it with explicit file paths/, blocked);
    assert.match(reason, /not in a script/, blocked);
    assert.match(reason, /Ask the user only if you do not know which files are meant/, blocked);
    assert.equal(denied(blocked, "build"), true, blocked);
    assert.equal(denied(rewritten, "build"), false, rewritten);
  }
  // Writing the path out does not open a protected file.
  assert.equal(denied('echo x > "$BRIEF"', "build"), true);
  assert.equal(denied("echo x > project/briefs/a.md", "build"), true);
});

test("nested wrappers and directory changes retain the write restriction", () => {
  assert.equal(denied("timeout -k 1 5 touch project/briefs/a.md", "build"), true);
  assert.equal(denied("cd proj* && touch briefs/a.md", "build"), true);
  assert.equal(denied("git checkout HEAD project/briefs/a.md", "idea"), false);
  assert.equal(denied("git checkout --pathspec-from-file=list", "build"), true);
  assert.equal(denied("git -C project -C briefs restore a.md", "build"), true);
});

test("find allows literal ls listings and still checks every action and redirect", () => {
  for (const line of [
    "cat CLAUDE.md; git status --short -uall; find .agents -exec ls -ld {} +; git remote -v",
    "find project -type f -exec /bin/ls -l -- '{}' \\;",
    "find . -exec ls {} +",
  ]) assert.equal(denied(line, "build"), false, line);
  for (const line of [
    "find . -exec ls -ld {} + -delete", "find . -exec ls {} + -exec touch {} +",
    "find . -exec ./ls {} +", 'find . -exec "$TOOL" {} +', "find . -exec ls -ld {}",
    "find . -exec ls {} + > project/briefs/a.md", "find . -exec ls {} +; touch project/briefs/a.md",
    "find . -execdir ls {} +", "find . -fprint0 out", "find . -exec ls -ld {} + -fprintf out %p",
  ]) assert.equal(denied(line, "build"), true, line);
});
