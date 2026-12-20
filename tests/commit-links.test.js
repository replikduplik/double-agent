const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { checkCommitLinks } = require("../core/commit-links.js");

const status = "project/status.md";
const brief = "project/briefs/search.md";
const question = "docs/questions/search terms.md";
const reference = "Based on [question](../../docs/questions/search%20terms.md#notes)";
const link = "- [ ] [Search](briefs/search.md)";

function fixture(t, nested = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commit-links-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = fs.realpathSync(dir);
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid",
    "-c", "commit.gpgSign=false", ...args], { cwd: root, encoding: "utf8" });
  git("init", "-q", nested ? "." : "app");
  const project = path.join(root, "app");
  function write(file, text, stage = true) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
    if (stage) git("-C", "app", "add", "--", file);
  }
  write(status, "# Status");
  const check = (cmd = "git commit -m 'docs: search'") => checkCommitLinks(cmd, project, project);
  function guard(tool) {
    const script = tool === "Bash" ? "hooks/guard-area.js" : "codex/guard.js";
    return execFileSync(process.execPath, [path.join(__dirname, "..", script)], {
      encoding: "utf8", env: { ...process.env, CLAUDE_PROJECT_DIR: project, CLAUDE_PLUGIN_DATA: dir, CODEX_HOME: dir },
      input: JSON.stringify({ hook_event_name: "PreToolUse", cwd: project, session_id: "sample",
        tool_name: tool, tool_input: { command: "git commit -m search" } }),
    });
  }
  return { write, guard, check, git: (...args) => git("-C", "app", ...args) };
}

test("both agents block a new link to an untracked question without modifying the index", t => {
  const { write, guard, git } = fixture(t);
  write(brief, reference);
  write(question, "# Notes", false);
  write(status, link);
  const before = git("ls-files", "--stage");
  for (const tool of ["Bash", "exec_command"]) {
    const result = JSON.parse(guard(tool)).hookSpecificOutput;
    assert.equal(result.permissionDecision, "deny");
    assert.match(result.permissionDecisionReason, /search terms.md.*ask whether/);
  }
  assert.equal(git("ls-files", "--stage"), before);
  git("add", "--", question);
  for (const tool of ["Bash", "exec_command"]) assert.equal(guard(tool), "");
});

test("check the staged source and staged target in a nested project", t => {
  const { write, check, git } = fixture(t, true);
  write(status, link);
  write(status, "# Other local edits", false);
  assert.match(check(), /briefs\/search.md/);
  write(brief, "# Search");
  write(brief, reference, false);
  assert.equal(check(), undefined);
  git("commit", "-qm", "base");
  write(brief, reference);
  assert.match(check(), /search terms.md/);
  write(question, "# Notes");
  assert.equal(check(), undefined);
});

test("old broken links, fragments, external links and Markdown examples do not block a new edit", t => {
  const { write, check, git } = fixture(t);
  git("commit", "-qm", "existing");
  write(status, link);
  git("commit", "-qm", "legacy");
  write(status, [link, "[Web](https://example.org/a.md)", "[Here](#here)", "`[Example](missing.md)`",
    "~~~md", "[Demo](demo.md)", "~~~"].join("\n"));
  assert.equal(check(), undefined);
  write("project/decisions/001.md", "[Broken](bad%xx.md)");
  assert.match(check(), /Malformed/);
});

test("an unstaged link cannot enter through automatic staging or a named status path", t => {
  const { write, check, git } = fixture(t);
  git("commit", "-qm", "base");
  write(status, link, false);
  assert.equal(check(), undefined);
  for (const cmd of ["git commit -am test", "git add project && git commit -m test", "git commit -- project/status.md"]) {
    assert.match(check(cmd), /separately/, cmd);
  }
  assert.equal(check("git commit -m test -- todo.js"), undefined);
});

test("intent-to-add and staged deletion cannot supply a target, including in a nested project", t => {
  const { write, check, git } = fixture(t, true);
  write(status, link);
  write(brief, "# Draft", false);
  git("add", "-N", "--", brief);
  assert.match(check(), /briefs\/search.md/);
  git("add", "--", brief);
  assert.equal(check(), undefined);
  git("commit", "-qm", "base");
  git("rm", "--cached", "--", brief);
  write("project/decisions/001.md", "[Search](../briefs/search.md)");
  assert.match(check(), /briefs\/search.md/);
  assert.equal(check("git log --grep commit"), undefined);
});

test("a tracked target is enough when the index also contains a separate local edit", t => {
  const { write, check, git } = fixture(t);
  write(question, "# Question");
  git("commit", "-qm", "question");
  write(question, "Local text", false);
  write(brief, reference);
  assert.equal(check("git -c user.name=Test commit -m 'docs: answer question'"), undefined);
  assert.equal(git("show", ":" + question), "# Question");
});
