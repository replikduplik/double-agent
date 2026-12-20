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

test("Codex dialogs use one bounded wait in hooks and direct skills", () => {
  const texts = ["idea", "build", "setup"].flatMap(role => [
    roleText(role),
    fs.readFileSync(path.join(skillDir(role), "SKILL.md"), "utf8"),
  ]);
  const rules = texts.map(text => text.match(/^For every choice dialog,.*$/m)?.[0]);
  assert.equal(new Set(rules).size, 1);
  assert.match(rules[0], /request_user_input_async.*AskUserQuestion.*even if no wait tool is available/);
  assert.match(rules[0], /If the question tool is unavailable or fails to open/);
  const handover = fs.readFileSync(path.join(skillDir("idea"), "..", "handover.md"), "utf8");
  for (const text of [...texts, handover]) {
    assert.doesNotMatch(text, /cannot (?:ask and )?wait.*offer the choices in chat/i);
  }
  assert.match(rules[0], /one short question.*exact labels/);
  assert.match(rules[0], /clock\.sleep once with duration_ms 120000.*Never repeat the wait/);
  assert.match(rules[0], /unanswered timeout.*original question and every option numbered in order/);
  assert.match(rules[0], /Do not reopen the dialog.*latest unanswered question in this chat/);
  assert.match(handover, /Şimdilik geçme.*Not now.*finish immediately in the current role/);
  assert.doesNotMatch(handover, /across Codex sleep intervals/);
  assert.match(rules[0], /skip or cancellation, stop the pending action without repeating/);
});

test("both commit paths inspect individual edits and Idea resolves the review first", () => {
  const read = (role, file) => fs.readFileSync(path.join(skillDir(role), file), "utf8");
  const idea = read("idea", "write.md");
  for (const text of [idea, read("build", "commit.md")]) assert.match(text, /\.\.\/commit-scope\.md/);
  const scope = read("build", "../commit-scope.md");
  assert.match(scope, /each changed block/);
  assert.match(scope, /Ask only when scope is unclear/);
  assert.match(scope, /git diff --cached/);
  assert.match(idea, /Wait for the review.*every finding.*unresolved product choice.*report what remains and stop/);
  assert.doesNotMatch(idea, /earlier changes, explain this and ask first/);
});

test("Build offers acceptance immediately after final checks in both tools", () => {
  const text = roleText("build");
  assert.match(text, /passing project checks.*immediately open the acceptance dialog in the same turn/);
  assert.match(text, /request_user_input_async in Codex or AskUserQuestion in Claude Code/);
  assert.match(text, /Daha sonra deneyeceğim/);
  assert.match(text, /I'll test later/);
  assert.match(text, /The choice grants no commit permission/);
});

test("both roles distinguish deferred ideas from ready briefs in list order", () => {
  const rules = ["idea", "build"].map(role => roleText(role).split("## Choosing what to do next\n")[1].split("\n##")[0]);
  for (const rule of rules) {
    assert.match(rule, /project\/status\.md.*project\/ideas\.md.*if present/);
    assert.match(rule, /first ready brief in "Open briefs" order/);
    assert.match(rule, /unless the user explicitly asks to reorder/);
  }
  assert.match(rules[1], /Leave evaluation of deferred ideas to Idea/);
  const writing = fs.readFileSync(path.join(skillDir("idea"), "write.md"), "utf8");
  assert.match(writing, /Append each new brief to the end.*unless the user specifies a position/);
});
