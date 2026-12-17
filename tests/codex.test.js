// The Codex adapter, fed with input in the shape Codex sent in the trial of 15 December 2026.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { patchTargets } = require("../codex/patch-targets.js");

const codex = path.join(__dirname, "..", "codex");
let root;
let home;

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-codex-"));
  root = path.join(tmp, "app");
  home = path.join(tmp, "codex-home");
  fs.mkdirSync(path.join(root, "project"), { recursive: true });
  fs.writeFileSync(path.join(root, "project", "status.md"), "");
});

function run(script, input) {
  return spawnSync("node", [path.join(codex, script)], {
    input: JSON.stringify({ session_id: "01a27b3e-d9b6", turn_id: "t1", cwd: root, ...input }),
    env: { ...process.env, CODEX_HOME: home },
    encoding: "utf8",
  });
}

const patch = (...lines) => ["*** Begin Patch", ...lines, "*** End Patch"].join("\n");
const add = (file) => patch(`*** Add File: ${file}`, "+hello");

// "deny", "block" (exit code 2) or "allow".
function decide(tool_name, command, extra = {}) {
  const r = run("guard.js", { hook_event_name: "PreToolUse", tool_name, tool_input: { command }, ...extra });
  if (r.status === 2) return "block";
  assert.equal(r.status, 0, r.stderr);
  return r.stdout !== "" && JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === "deny" ? "deny" : "allow";
}

const say = (prompt) => {
  const r = run("prompt.js", { hook_event_name: "UserPromptSubmit", prompt });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("patch lines give the files an edit touches", () => {
  const cwd = path.resolve("/p");
  assert.deepEqual(patchTargets(patch("*** Update File: a.txt", "*** Move to: b/c.txt", "@@", "-x", "+y"), cwd), [path.join(cwd, "a.txt"), path.join(cwd, "b", "c.txt")]);
  assert.deepEqual(patchTargets(patch("*** Delete File: d.txt"), cwd), [path.join(cwd, "d.txt")]);
  assert.deepEqual(patchTargets(add("/abs/e.txt"), cwd), [path.resolve("/abs/e.txt")]);
  assert.throws(() => patchTargets("hello", cwd));
  assert.throws(() => patchTargets(patch(), cwd));
});

test("a new Codex session is a build session", () => {
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
  assert.equal(decide("apply_patch", add("project/status.md")), "allow");
  assert.equal(decide("apply_patch", add("project/wiki/search.md")), "allow");
  assert.equal(decide("apply_patch", add("project/briefs/x.md")), "deny");
  assert.equal(decide("apply_patch", patch("*** Update File: src/a.js", "*** Move to: project/decisions/001-x.md")), "deny");
  assert.equal(decide("Bash", "printf x > project/decisions/001-x.md"), "deny");
  assert.equal(decide("Bash", "printf hello > probe-a.txt"), "allow");
});

test("the idea prefix switches the role, and the guard follows it", () => {
  assert.match(say("idea: should books go on shelves?"), /switched to the idea agent[\s\S]*You are now the idea agent/);
  assert.equal(decide("apply_patch", add("src/app.js")), "deny");
  assert.equal(decide("Bash", "rm BookLibrary/App.swift"), "deny");
  assert.equal(decide("apply_patch", add("project/briefs/shelves.md")), "allow");
  assert.equal(say("and on the iPad too"), "");
  assert.match(say("Build: go"), /switched to the build agent/);
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
});

test("a broken role file lets the message through with a warning", () => {
  say("idea: start");
  const roles = path.join(home, "double-agent", "roles");
  fs.writeFileSync(path.join(roles, fs.readdirSync(roles)[0]), "admin");
  const r = run("prompt.js", { hook_event_name: "UserPromptSubmit", prompt: "build: go" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /could not read or change this session's role \(unknown role: admin\)/);
  assert.equal(decide("apply_patch", add("src/a.js")), "block");
});

test("the answer to a question switches the role", () => {
  say("idea: x");
  assert.match(say("1\\. Switch to build\n"), /switched to the build agent[\s\S]*with their answer/);
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
  assert.match(say("2. Switch to idea (Recommended)"), /switched to the idea agent/);
  for (const prompt of ["1\\. Evet, 1–5 tam yıldız\n", "Switch to build later", "do not switch to build", "talk about idea: later"]) {
    assert.equal(say(prompt), "", prompt);
  }
  assert.equal(decide("apply_patch", add("src/app.js")), "deny");
});

test("a failing guard blocks instead of allowing", () => {
  say("idea: x");
  fs.writeFileSync(path.join(home, "double-agent", "roles", "01a27b3e-d9b6"), "admin");
  assert.equal(decide("apply_patch", add("project/briefs/x.md")), "block");
  assert.equal(decide("apply_patch", "not a patch"), "block");
  assert.equal(decide("apply_patch", undefined), "block");
  assert.equal(decide("Bash", "echo 'unclosed > x"), "deny");
});

test("Codex cannot change the role by writing the role file", () => {
  const file = path.join(home, "double-agent", "roles", "01a27b3e-d9b6");
  assert.equal(decide("apply_patch", add(file)), "deny");
  // Bash consumes unquoted backslashes. Check both native and Git Bash paths.
  assert.equal(decide("Bash", `echo idea > "${file}"`), "deny");
  const bashPath = file.split(path.sep).join("/").replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
  assert.equal(decide("Bash", `echo idea > ${bashPath}`), "deny");
});

test("neither role can change the Codex hooks or the guard's own copy", () => {
  for (const prefix of ["build: x", "idea: x"]) {
    say(prefix);
    assert.equal(decide("apply_patch", patch("*** Update File: .codex/hooks.json")), "deny", prefix);
    assert.equal(decide("apply_patch", add(".codex/double-agent/codex/guard.js")), "deny", prefix);
    assert.equal(decide("Bash", "rm -rf .codex/double-agent"), "deny", prefix);
    assert.equal(decide("Bash", "rm -rf .codex"), "deny", prefix);
  }
  say("build: x");
  assert.equal(decide("apply_patch", add(".codex/config.toml")), "allow");
});

test("the project root is found from a subfolder, and other projects are left alone", () => {
  fs.mkdirSync(path.join(root, "BookLibrary"));
  assert.equal(decide("apply_patch", add("../project/briefs/x.md"), { cwd: path.join(root, "BookLibrary") }), "deny");
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(decide("apply_patch", add("project/briefs/x.md")), "allow");
  assert.equal(say("idea: x"), "");
});

test("tools that write no files are not checked", () => {
  assert.equal(decide("request_user_input_async", undefined), "allow");
});

test("a new Codex session hears its role and the open briefs as plain text", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.writeFileSync(path.join(root, "project", "briefs", "2026-12-14-book-rating.md"), "# Rating\n");
  fs.writeFileSync(path.join(root, "project", "status.md"), "## Open briefs\n- [ ] [Book rating](briefs/2026-12-14-book-rating.md)\n");
  const r = run("session-start.js", { hook_event_name: "SessionStart", source: "startup" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /You are the build agent/);
  assert.match(r.stdout, /Open briefs:\n- Book rating: project\/briefs\/2026-12-14-book-rating.md/);
  assert.throws(() => JSON.parse(r.stdout));
});

test("a commit for a brief that forgets the wiki is stopped once", () => {
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: root }).status, 0, args.join(" "));
  git("init", "-q");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "app.js"), "x");
  git("add", "src/app.js");
  const commit = 'git commit -m "Restore deleted to-dos" -m "Brief: 2026-12-16-restorable-delete"';
  assert.equal(decide("exec_command", commit), "deny");
  assert.match(run("guard.js", { hook_event_name: "PreToolUse", tool_name: "exec_command", tool_input: { command: "git commit -m x -m 'Brief: 2026-12-16-other'" } }).stdout, /no page under project\/wiki/);
  assert.equal(decide("exec_command", commit), "allow", "the second try goes through");

  fs.mkdirSync(path.join(root, "project", "wiki"));
  fs.writeFileSync(path.join(root, "project", "wiki", "delete.md"), "# Delete");
  assert.equal(decide("exec_command", 'git add project/wiki && git commit -m "Brief: 2026-12-16-third"'), "allow");
  assert.equal(decide("exec_command", 'git commit -m "no brief"'), "allow");
});

test("the wiki reminder never blocks when it fails", () => {
  // Not a git repository and an unreadable reminders folder: the commit goes through.
  fs.mkdirSync(path.join(home, "double-agent"), { recursive: true });
  fs.writeFileSync(path.join(home, "double-agent", "reminders"), "not a folder");
  const git = (...args) => spawnSync("git", args, { cwd: root });
  git("init", "-q");
  fs.writeFileSync(path.join(root, "app.js"), "x");
  git("add", "app.js");
  assert.equal(decide("exec_command", 'git commit -m "Brief: 2026-12-16-x"'), "allow");
});

test("a commit that names its files is seen without staging", () => {
  const git = (...args) => assert.equal(spawnSync("git", args, { cwd: root }).status, 0, args.join(" "));
  git("init", "-q");
  fs.writeFileSync(path.join(root, "todo.js"), "a");
  git("add", "todo.js");
  git("-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "start");
  fs.writeFileSync(path.join(root, "todo.js"), "b");
  assert.equal(decide("exec_command", 'git commit --only -m "feat: remove" -m "Brief: 2026-12-16-remove-task" -- todo.js'), "deny");
  assert.equal(decide("exec_command", 'git commit -m "x" -m "Brief: 2026-12-16-other" todo.js'), "deny");
  assert.equal(decide("exec_command", 'git commit -m "x" -m "Brief: 2026-12-16-third" -- README.md'), "allow");
});
