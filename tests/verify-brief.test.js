const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { verifyBrief } = require("../core/verify-brief.js");

const brief = "project/briefs/edit-text.md";
const status = "project/status.md";
const link = "## Open briefs\n- [ ] [Edit](briefs/edit-text.md)\n";
let root;
const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid",
  "-c", "commit.gpgSign=false", ...args], { cwd: root, encoding: "utf8" }).trim();
const write = (name, text) => fs.writeFileSync(path.join(root, name), text);
function commit(...files) {
  git("add", "--", ...files);
  git("commit", "-qm", "test");
  return git("rev-parse", "HEAD");
}
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "verify-brief-"));
  git("init", "-q");
  fs.mkdirSync(path.join(root, "project/briefs"), { recursive: true });
  write(status, "# Status\n");
});

test("a failed stage or commit cannot authorize handover, even with a local brief and link", () => {
  const before = commit(status);
  write(brief, "# Edit\n");
  write(status, link);
  for (const staged of [false, true]) {
    if (staged) git("add", "--", brief, status);
    const prior = git("status", "--porcelain");
    const check = spawnSync(process.execPath, [require.resolve("../core/verify-brief.js"), before, brief], { cwd: root, encoding: "utf8" });
    assert.equal(check.status, 1);
    assert.match(check.stderr, /Stay in Idea. Do not offer Build/);
    assert.equal(git("status", "--porcelain"), prior);
  }
});

test("a different commit or a link present only in the working copy is insufficient", () => {
  const before = commit(status);
  write("other.md", "Other");
  const unrelated = commit("other.md");
  assert.throws(() => verifyBrief(root, before, brief), /must include/);
  write(brief, "# Edit\n");
  write(status, link.replace("[ ]", "[x]"));
  commit(brief, status);
  write(status, link);
  assert.throws(() => verifyBrief(root, unrelated, brief), /open brief link/);
});

test("a dangling link does not make a newly added file an amendment", () => {
  write(status, link);
  const before = commit(status);
  write(brief, "# Edit\n");
  commit(brief);
  assert.throws(() => verifyBrief(root, before, brief));
});

test("a verified commit allows unrelated edits but rejects a changed brief", () => {
  const before = commit(status);
  write(brief, "# Edit\n");
  write(status, link);
  const head = commit(brief, status);
  write(status, "# Other local work\n" + link);
  assert.equal(verifyBrief(root, before, brief), head);
  write(brief, "# Edited after commit\n");
  assert.throws(() => verifyBrief(root, before, brief));
});

test("a first commit can hand over the brief without an earlier HEAD", () => {
  write(brief, "# Edit\n");
  write(status, link);
  const head = commit(brief, status);
  assert.equal(verifyBrief(root, "unborn", brief), head);
});

test("Codex Stop catches a missed handover after committing an earlier draft, without repeating questions", () => {
  const before = commit(status);
  write(brief, "# Edit\n");
  write(status, link);
  const home = path.join(root, "home");
  const session = "retry";
  const roles = require("../core/role-store.js").roleStore({ dataDir: path.join(home, "double-agent"), projectDir: root });
  roles.writeRole(session, "idea");
  const file = path.join(home, "sessions", "rollout-test-retry.jsonl");
  fs.mkdirSync(path.dirname(file));
  const stop = (extra = {}) => {
    const result = spawnSync(process.execPath, [require.resolve("../codex/stop.js")], {
      env: { ...process.env, CODEX_HOME: home }, encoding: "utf8",
      input: JSON.stringify({ cwd: root, session_id: session, turn_id: "now", transcript_path: file, ...extra }),
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout && JSON.parse(result.stdout);
  };
  const head = commit(brief, status);
  const item = {
    type: "CommandExecution", status: "completed", exit_code: 0, cwd: root,
    command: ["sh", "-lc", 'node ".codex/double-agent/core/verify-brief.js" ' + before + " " + brief + " && cat handover.md"],
    aggregated_output: "Verified brief commit " + head + "\n",
  };
  const verified = { type: "event_msg", payload: { type: "item_completed", thread_id: session, turn_id: "now", item } };
  const question = { type: "response_item", payload: { type: "function_call", name: "request_user_input_async" } };
  const log = (...events) => fs.writeFileSync(file, events.map(e => JSON.stringify(e)).join("\n"));
  log(question, verified);
  const result = stop();
  assert.equal(result.decision, "block");
  assert.match(result.reason, /request_user_input_async.*Switch to build/);
  item.cwd = require("node:url").pathToFileURL(root).href;
  log(verified);
  assert.equal(stop().decision, "block");
  assert.equal(stop({ stop_hook_active: true }), "");
  assert.equal(stop({ turn_id: "other" }), "");
  assert.equal(stop({ last_assistant_message: "Switch to build?" }), "");
  log(verified, question);
  assert.equal(stop(), "");
  item.exit_code = 1;
  log(verified);
  assert.equal(stop(), "");
  item.exit_code = 0;
  log(verified);
  roles.writeRole(session, "build");
  assert.equal(stop(), "");
  roles.writeRole(session, "idea");
  write(brief, "# Edited again\n");
  assert.equal(stop(), "");
});
