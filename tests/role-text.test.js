// role-text.js: the instructions a role gets, and the files they send the agent to.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { codexText, roleText, skillDir } = require("../core/role-text.js");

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

// Claude Code replaces hook output above 10,000 characters with its first 2,000. The role shares
// that room with the project's state. Move rules for one moment to a file instead of raising this.
test("the role instructions stay short enough to arrive whole", () => {
  for (const role of ["idea", "build"]) {
    const text = roleText(role).replaceAll(skillDir(role), "");
    assert.ok(text.length <= 6500, `${role}: ${text.length} characters`);
  }
});

test("what the user must read before choosing ends the message in Claude Code", () => {
  const read = file => fs.readFileSync(path.join(skillDir("idea"), "..", file), "utf8");
  const rules = ["idea", "build", "setup"].map(role => read(role + "/SKILL.md").match(/^In Claude Code, text before a dialog.*$/m)?.[0]);
  assert.equal(new Set(rules).size, 1);
  assert.match(rules[0], /summary, report or findings, open no dialog.*question on its own line.*numbered below it with their exact labels/);
  assert.match(read("idea/summary.md"), /In Claude Code, end the same message with it and the numbered options, never a dialog/);
  assert.match(read("idea/delivery-review.md"), /in Claude Code at the end of the findings.*never in a dialog/);
});

test("every role shares one dialog rule and Codex adds its bounded wait", () => {
  const read = file => fs.readFileSync(path.join(skillDir("idea"), "..", file), "utf8");
  const texts = ["idea", "build", "setup"].flatMap(role => [roleText(role), read(role + "/SKILL.md")]);
  const rules = texts.map(text => text.match(/^For every choice dialog,.*$/m)?.[0]);
  assert.equal(new Set(rules).size, 1);
  assert.match(rules[0], /question tool first: AskUserQuestion in Claude Code, request_user_input_async in Codex/);
  assert.match(rules[0], /one short question.*exact labels.*unavailable or fails to open, ask in chat/);
  assert.match(rules[0], /skip or cancellation, stop the pending action without asking again\. Silence and defaults grant nothing/);
  assert.match(rules[0], /In Codex, also follow `codex-dialogs\.md` in the folder above/);
  for (const text of texts) assert.doesNotMatch(text, /clock\.sleep/);

  const codex = read("codex-dialogs.md");
  assert.ok(codexText().startsWith(codex.trim()));
  assert.match(codex, /request_user_input_async even if no wait tool is available/);
  assert.match(codex, /clock\.sleep once with duration_ms 120000.*Never repeat the wait/);
  assert.match(codex, /unanswered timeout.*original question and every option numbered in order/);
  assert.match(codex, /Do not reopen the dialog.*latest unanswered question in this chat/);
  const handover = read("handover.md");
  for (const text of [...texts, codex, handover]) {
    assert.doesNotMatch(text, /cannot (?:ask and )?wait.*offer the choices in chat/i);
  }
  assert.match(handover, /Şimdilik geçme.*Not now.*finish immediately in the current role/);
  assert.doesNotMatch(handover, /across Codex sleep intervals/);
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
  const role = roleText("build");
  assert.match(role, /checks pass, read `accept\.md` and in the same turn.*ask for acceptance/);
  assert.match(role, /Passing checks, a commit request or praise is not acceptance/);
  const text = fs.readFileSync(path.join(skillDir("build"), "accept.md"), "utf8");
  assert.match(text, /passing project checks.*ask for acceptance in the same turn/);
  assert.match(text, /in Codex using request_user_input_async, in Claude Code at the end of the report itself.*numbered below it, never in a dialog/);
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
