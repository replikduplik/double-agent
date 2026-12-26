// The Codex adapter, fed with input in the shape Codex sent in the trial of 15 December 2026.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { patchTargets } = require("../core/patch-targets.js");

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

test("Codex restores an invalid role only on an explicit prefix", () => {
  say("idea: start");
  const file = path.join(home, "double-agent", "roles", "01a27b3e-d9b6");
  fs.writeFileSync(file, "build invalid");
  const start = run("session-start.js", { source: "resume" });
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /Writes are blocked/);
  for (const prompt of ["continue", "build: error TS2304", reply(choice("Switch to build"))]) {
    assert.match(say(prompt), /type idea: or build:/);
    assert.equal(decide("apply_patch", add("src/a.js")), "block");
    assert.equal(fs.readFileSync(file, "utf8"), "build invalid");
  }
  assert.match(say("build: go"), /You are the build agent/);
  assert.equal(fs.readFileSync(file, "utf8"), "build");
  assert.equal(decide("apply_patch", add("src/a.js")), "allow");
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

function choice(answer, index = 0) {
  return {
    questionItemId: JSON.stringify(["request_user_input_async", "call_test", index]),
    question: "How should we continue?",
    answer,
  };
}

function reply(...answers) {
  return "<send_user_message_question_reply>\n" + JSON.stringify(answers) + "\n</send_user_message_question_reply>\n";
}

test("Codex delivers the Idea dialog and neither choice switches roles or accepts a build", () => {
  const row = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  setBriefs(row);
  const named = /`([^`]+summary\.md)`/.exec(say("idea: edit task text"))[1];
  const instructions = fs.readFileSync(named, "utf8");
  assert.match(instructions, /request_user_input_async/);
  const options = ["Brief’i yaz ve commit et", "Sadece brief’i yaz", "Düzenlemeye devam et"];
  assert.ok(instructions.includes(options.map(label => "`" + label + "`").join(", ")));
  for (const label of options) {
    assert.equal(say(reply({ ...choice(label), question: "Görev metni brief’i yazılsın mı?" })), "");
    assert.equal(decide("apply_patch", add("todo.js")), "deny");
    assert.equal(decide("apply_patch", changeBrief(row)), "deny");
  }
});

test("desktop replies switch both ways, including a batch with one role choice", () => {
  assert.match(say(reply(choice("Switch to idea"))), /switched to the idea agent/);
  assert.equal(decide("apply_patch", add("todo.js")), "deny");
  assert.match(say(reply(choice("Approved"), choice("Switch to build", 1))), /switched to the build agent/);
  assert.equal(decide("apply_patch", add("todo.js")), "allow");
});

test("only an unambiguous role answer in a complete question reply switches", () => {
  say("idea: start");
  const answer = choice("Switch to build");
  for (const prompt of [
    reply({ ...answer, question: "Switch to build", answer: "New session" }),
    reply({ ...answer, questionItemId: "other" }),
    reply({ ...answer, answer: ["Switch to build"] }),
    reply(answer, choice("Switch to idea", 1)),
    reply(answer, choice("Switch to build (Recommended)", 1)),
    reply(choice("Switch to build (yes, continue)")),
    "1. Switch to build (Recommended, continue)",
    reply(answer).replace("[{", "[bad{"),
    "Example: " + reply(answer),
    reply(answer) + "extra text",
  ]) assert.equal(say(prompt), "", prompt);
  assert.equal(decide("apply_patch", add("todo.js")), "deny");
  assert.match(say(reply(choice("Switch to build (Önerilen)"))), /switched to the build agent/);
});

// Simulate the next tool in a turn where UserPromptSubmit never saw the answer.
function questionLog(answer, title, options) {
  const folder = path.join(home, "sessions");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "rollout-test-01a27b3e-d9b6.jsonl");
  const selected = choice(answer);
  if (title) selected.question = title;
  const question = {
    type: "response_item",
    payload: {
      type: "function_call", name: "request_user_input_async", call_id: "call_test",
      arguments: JSON.stringify({ questions: [{ title: selected.question, options: options ?? [answer, "New session"] }] }),
    },
  };
  const event = {
    type: "event_msg",
    payload: {
      type: "item_completed", thread_id: "01a27b3e-d9b6", turn_id: "t1",
      item: { type: "UserMessage", content: [{ type: "text", text: reply(selected) }] },
    },
  };
  const write = (...lines) => fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  return { file, question, event, write };
}

test("a mid-turn choice updates the guard and delivers instructions once", () => {
  for (const role of ["idea", "build"]) {
    const { file, question, event, write } = questionLog("Switch to " + role);
    write({ padding: "a".repeat(70000) }, question, event);
    const check = () => run("guard.js", {
      tool_name: "Bash", tool_input: { command: "git status --short" }, transcript_path: file,
    });
    const first = check();
    assert.equal(first.status, 0, first.stderr);
    const context = JSON.parse(first.stdout).hookSpecificOutput.additionalContext;
    assert.ok(context.includes("switched to the " + role + " agent"));
    assert.match(context, role === "idea" ? /You are now the idea agent/ : /You are the build agent/);
    assert.equal(check().stdout, "");
    assert.equal(decide("apply_patch", add("todo.js")), role === "idea" ? "deny" : "allow");
  }
});

test("a choice applies before checking the very first write", () => {
  const { file, question, event, write } = questionLog("Switch to idea");
  write(question, event);
  assert.equal(decide("Bash", "echo x > todo.js", { transcript_path: file }), "deny");
});

test("unverified, old or missing replies leave the guard in its current role", () => {
  say("idea: start");
  const { file, question, event, write } = questionLog("Switch to build");
  const check = (extra = {}) => assert.equal(decide("apply_patch", add("todo.js"), { transcript_path: file, ...extra }), "deny");
  check();
  write(question, event);
  check({ turn_id: "another" });
  const outside = path.join(root, path.basename(file));
  fs.copyFileSync(file, outside);
  check({ transcript_path: outside });
  for (const lines of [
    [event],
    [question],
    [question, { type: "event_msg", payload: { type: "task_started" } }, event],
    [question, event, { type: "event_msg", payload: { type: "task_complete" } }],
    [question, event, { ...event, payload: { ...event.payload, item: {
      type: "UserMessage", content: [{ type: "text", text: "cancel" }],
    } } }],
    [question, { padding: "a".repeat(70000) }, event],
    [question, { ...event, payload: { ...event.payload, thread_id: "another" } }],
    [question, { ...event, payload: { ...event.payload, item: { ...event.payload.item, type: "AgentMessage" } } }],
    [{ ...question, payload: { ...question.payload, call_id: "another" } }, event],
    [{ ...question, payload: { ...question.payload, arguments: '{"questions":[{"title":"How should we continue?","options":["New session"]}]}' } }, event],
  ]) {
    write(...lines);
    check();
  }
  write(question, event);
  fs.appendFileSync(file, '{"type":');
  check();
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

test("a Codex handover leaves the blocked request in its original role until a switch", () => {
  const decision = add("project/decisions/001-lists.md");
  const code = add("todo.js");
  for (const [target, blocked] of [["idea", decision], ["build", code]]) {
    assert.equal(decide("apply_patch", blocked), "deny");
    assert.equal(say(reply(choice("Open a new session"))), "");
    assert.equal(decide("apply_patch", blocked), "deny");
    const other = run("prompt.js", { session_id: "other-" + target, prompt: target + ": continue" });
    assert.equal(other.status, 0, other.stderr);
    assert.equal(decide("apply_patch", blocked, { session_id: "other-" + target }), "allow");
    assert.equal(decide("apply_patch", blocked), "deny");
    assert.match(say(reply(choice("Switch to " + target))), /switched to the/);
    assert.equal(decide("apply_patch", blocked), "allow");
  }
});

// A chat created by the desktop app receives a FunctionCallOutput, not a user prompt.
function ideaHandover() {
  const parent = "01a27b3e-d9b6";
  const child = "new-thread";
  const { file, question, event, write } = questionLog("Yeni oturum aç");
  question.payload.arguments = JSON.stringify({ questions: [
    { title: choice("").question, options: ["Switch to idea", "Yeni oturum aç"] },
  ] });
  const created = { type: "event_msg", payload: { ...event.payload, item: {
    type: "McpToolCall", tool: "create_thread", server: "codex_app", environmentId: "local", status: "completed",
    arguments: { target: { type: "project", environment: { type: "local" } }, prompt: "idea: record a decision" },
    result: { isError: false, content: [{ type: "text", text: JSON.stringify({ hostId: "local", threadId: child }) }] },
  } } };
  const check = (extra) => run("guard.js", { tool_name: "exec_command", tool_input: { command: "git status --short" }, ...extra });
  function send(...lines) {
    write(...(lines.length ? lines : [question, event, created]));
    const result = check({ transcript_path: file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "");
  }
  function receive({ source = parent, session = child, cwd = root, prefix = "idea:" } = {}) {
    const transcript_path = path.join(path.dirname(file), "rollout-test-" + session + ".jsonl");
    const item = { type: "FunctionCallOutput", name: "create_thread", namespace: "codex_app",
      output: `<codex_delegation>\n  <source_thread_id>${source}</source_thread_id>\n  <input>${prefix} record a decision</input>\n</codex_delegation>` };
    fs.writeFileSync(transcript_path, JSON.stringify({ type: "event_msg", payload: {
      type: "item_completed", thread_id: session, turn_id: "t2", item,
    } }) + "\n");
    const result = check({ cwd, transcript_path, session_id: session, turn_id: "t2" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  return { child, question, event, created, send, receive };
}

test("a verified new idea chat receives its role once while the source stays in build", () => {
  const { send, receive, child } = ideaHandover();
  const decision = add("project/decisions/001-list.md");
  assert.equal(receive(), ""); // child runs first
  send();
  assert.match(receive(), /switched to the idea agent.*You are now the idea agent/);
  assert.equal(decide("apply_patch", decision), "deny");
  assert.equal(decide("apply_patch", decision, { session_id: child }), "allow");
  assert.equal(decide("apply_patch", add("todo.js"), { session_id: child }), "deny");
  assert.equal(receive(), "");
  assert.equal(run("prompt.js", { session_id: child, prompt: "build: back" }).status, 0);
  send();
  assert.equal(receive(), "");
  assert.equal(decide("apply_patch", decision, { session_id: child }), "deny");
});

test("a three-option handover honors only the selected destination", () => {
  const { send, receive, question, event, created } = ideaHandover();
  const args = JSON.parse(question.payload.arguments);
  args.questions[0].options.push("Şimdilik geçme");
  question.payload.arguments = JSON.stringify(args);
  const part = event.payload.item.content[0];
  part.text = reply(choice("Şimdilik geçme"));
  send(question, event, created);
  assert.equal(receive(), "");
  assert.equal(say(part.text), "");
  assert.equal(decide("apply_patch", add("project/decisions/test.md")), "deny");
  args.questions[0].options[2] = "Unexpected option";
  question.payload.arguments = JSON.stringify(args);
  part.text = reply(choice("Yeni oturum aç"));
  send();
  assert.equal(receive(), "");
  args.questions[0].options[2] = "Şimdilik geçme";
  question.payload.arguments = JSON.stringify(args);
  send();
  assert.match(receive(), /switched to the idea agent/);
});

test("an agent prefix, unverified selection or failed creation cannot authorize a new role", () => {
  const { send, receive, question, event, created } = ideaHandover();
  for (const lines of [[created], [question, created], [event, created], [question, created, event],
    [question, event, created, created], [question, event, created, event]]) {
    send(...lines);
    assert.equal(receive(), "");
  }
  created.payload.item.result.isError = true;
  send();
  assert.equal(receive(), "");
  created.payload.item.result.isError = false;
  question.payload.arguments = question.payload.arguments.replace("Switch to idea", "Switch to build");
  send();
  assert.equal(receive(), "");
});

test("new idea choices are tied to both sessions, the local project and a short time window", () => {
  const { send, receive } = ideaHandover();
  const cwd = path.join(root, "other");
  fs.mkdirSync(path.join(cwd, "project"), { recursive: true });
  fs.writeFileSync(path.join(cwd, "project/status.md"), "");
  send();
  for (const input of [{ source: "unrelated" }, { session: "unrelated" }, { prefix: "build:" }, { cwd }]) {
    assert.equal(receive(input), "");
  }
  const dir = path.join(home, "double-agent", "roles");
  const markers = fs.readdirSync(dir);
  assert.equal(markers.length, 1);
  const marker = path.join(dir, markers[0]);
  assert.equal(fs.statSync(marker).size, 0);
  fs.utimesSync(marker, 1, 1);
  send();
  assert.equal(receive(), "");
});

test("a fresh chat announces work awaiting acceptance separately from deferred checks", () => {
  const status = path.join(root, "project", "status.md");
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.writeFileSync(path.join(root, "project", "briefs", "tags.md"), "# Tags\n");
  const start = (session_id) => {
    const result = run("session-start.js", { session_id, source: "startup" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  fs.writeFileSync(status, "## Open briefs\n- [ ] [Tags](briefs/tags.md): awaiting user acceptance\n");
  const pending = start("before-acceptance");
  assert.match(pending, /Open briefs:\n- Tags \(awaiting user acceptance\): project\/briefs\/tags.md/);
  assert.doesNotMatch(pending, /check\(s\) of accepted work/);

  fs.writeFileSync(status, "## Open briefs\nNone.\n\n## Waiting to be tested\n- [Tags](briefs/tags.md): try on a phone\n");
  const accepted = start("after-acceptance");
  assert.doesNotMatch(accepted, /Open briefs:\n- Tags/);
  assert.match(accepted, /1 check\(s\) of accepted work/);
});

test("Codex protects session records across roles and leaves reads available", () => {
  const sessions = path.join(home, "sessions");
  const record = path.join(sessions, "current.jsonl");
  fs.mkdirSync(sessions, { recursive: true });
  const alias = path.join(root, "project", "wiki");
  fs.symlinkSync(sessions, alias, process.platform === "win32" ? "junction" : "dir");
  for (const role of ["build", "idea"]) {
    say(role + ": start");
    assert.equal(decide("apply_patch", add(record)), "deny");
    assert.equal(decide("apply_patch", add("project/wiki/current.jsonl")), "deny");
    assert.equal(decide("exec_command", 'echo note >> "$CODEX_HOME/sessions/current.jsonl"'), "deny");
    assert.equal(decide("Bash", 'mv "$CODEX_HOME" backup'), "deny");
    assert.equal(decide("shell", 'cat "$CODEX_HOME/sessions/current.jsonl"'), "allow");
    assert.equal(decide("apply_patch", add(path.join(home, "sessions-copy", "log"))), "allow");
  }
});

test("Codex keeps the active role and brief when a local link is malformed", () => {
  say("idea: start");
  fs.writeFileSync(path.join(root, "project", "status.md"),
    "## Open briefs\n- [ ] [Tags](briefs/tags.md)\n[Progress](100%.md)\n");
  const r = run("session-start.js", { source: "resume" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /You are now the idea agent/);
  assert.match(r.stdout, /Tags: project\/briefs\/tags.md/);
  assert.match(r.stdout, /malformed link: 100%\.md/);
});

test("a failed Git inspection denies a Codex shell operation", () => {
  assert.equal(decide("exec_command", "git apply missing.patch"), "deny");
});

test("Codex reports an unexpected edit to an existing draft and pauses until user input", () => {
  const draft = path.join(root, "project", "draft.md");
  fs.writeFileSync(draft, "pending");
  const call = { tool_name: "Bash", tool_use_id: "scan-1", tool_input: { command: "npm test" } };
  const invoke = hook_event_name => {
    const r = run("guard.js", { ...call, hook_event_name });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  };
  assert.equal(invoke("PreToolUse"), "");
  fs.appendFileSync(draft, " revision");
  const result = invoke("PostToolUse");
  assert.equal(result.decision, "block");
  assert.match(result.reason, /draft.md/);
  assert.match(result.reason, /Session paused.*no more tool calls, including reads/s);
  for (const command of ["cat .codex/double-agent/skills/handover.md", "touch project/draft.md"]) {
    const blocked = run("guard.js", { ...call, hook_event_name: "PreToolUse", tool_input: { command } });
    assert.equal(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecisionReason, result.reason);
  }
  assert.doesNotMatch(result.reason, /pending|revision/);
  assert.equal(fs.readFileSync(draft, "utf8"), "pending revision");
  assert.equal(decide("apply_patch", add("todo.js")), "deny");
  assert.equal(decide("apply_patch", add("todo.js"), { session_id: "other" }), "allow");
  say("Leave the draft as it is.");
  assert.equal(decide("apply_patch", add("todo.js")), "allow");
  assert.equal(fs.readFileSync(draft, "utf8"), "pending revision");
});

test("Codex uses the same patch targets in shell input and the patch tool", () => {
  for (const file of ["project/briefs/a.md", "src/a.js", ".codex/hooks.json"]) {
    const command = "apply_patch <<'PATCH'\n" + add(file) + "\nPATCH";
    assert.equal(decide("Bash", command), decide("apply_patch", add(file)));
  }
  assert.equal(decide("shell", "touch $UNKNOWN"), "deny");
  assert.equal(decide("shell", ["unexpected"]), "deny");
});

test("Codex retains an old idea session through cleanup and pasted diagnostics", () => {
  say("idea: review");
  const file = path.join(home, "double-agent", "roles", "01a27b3e-d9b6");
  fs.utimesSync(file, new Date(0), new Date(0));
  const start = run("session-start.js", { source: "startup", session_id: "another" });
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /You are the build agent/);
  for (const line of ["build: error TS2304: Cannot find name", "build: error ts2304: missing", "build: warn CS0103"]) {
    const notice = say(line);
    assert.match(notice, /diagnostic.*Stay in the idea role/);
    assert.match(notice, /Explain the error or warning/);
    assert.doesNotMatch(notice, /switched to|TS2304|CS0103/i);
  }
  assert.equal(decide("apply_patch", add("app.js")), "deny");
  assert.match(say("build: fix TS2304"), /switched to the build agent/);
  assert.match(say("idea: [WARN] check failed"), /Stay in the build role/);
  assert.equal(decide("apply_patch", add("app.js")), "allow");
});

const firstBrief = "- [ ] [Counts](briefs/counts.md)";
const secondBrief = "- [ ] [Priority](briefs/priority.md)";
const pendingBrief = firstBrief + " — kullanıcı kabulü bekleniyor";
const setBriefs = (...lines) => fs.writeFileSync(path.join(root, "project/status.md"), ["## Open briefs", ...lines, ""].join("\n"));
const changeBrief = (line, ...added) => patch("*** Update File: project/status.md", "@@", "-" + line, ...added.map(s => "+" + s));

test("Codex allows progress but not a premature close, even in a combined script", () => {
  setBriefs(firstBrief, secondBrief);
  assert.equal(decide("apply_patch", changeBrief(firstBrief, pendingBrief)), "allow");
  assert.equal(decide("apply_patch", changeBrief(firstBrief, firstBrief.replace("[ ]", "[x]"))), "deny");
  assert.equal(decide("apply_patch", changeBrief(firstBrief)), "deny");
  assert.equal(decide("exec_command", "cat project/status.md; git status --short"), "allow");
  assert.equal(decide("exec_command", "python3 - <<'PY'\nfrom pathlib import Path\np=Path('project/status.md')\np.write_text('done')\nPY"), "deny");
  assert.equal(decide("exec_command", "echo done > project/status.md"), "deny");
  assert.equal(decide("apply_patch", patch("*** Delete File: project/status.md")), "deny");
});

test("only the single pending brief can close on an explicit reply, in that turn", () => {
  setBriefs(pendingBrief, secondBrief);
  for (const prompt of ["commit et", "denedim", "denedim, çalışıyor ama eksik", "örnek: denedim, çalışıyor", "tests passed"]) {
    say(prompt);
    assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
  }
  assert.match(say("Denedim, çalışıyor ama henüz commit etme."), /counts\.md/);
  assert.match(say("Denedim, çalışıyor. Henüz commit etme."), /counts\.md/);
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "allow");
  assert.equal(decide("apply_patch", changeBrief(secondBrief)), "deny");
  assert.equal(decide("apply_patch", changeBrief(pendingBrief), { turn_id: "t2" }), "deny");
  assert.equal(decide("apply_patch", changeBrief(pendingBrief), { session_id: "other" }), "deny");
  say("commit et");
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
});

test("naming a brief resolves ambiguity only when it awaits acceptance", () => {
  setBriefs(firstBrief, secondBrief);
  for (const reply of ["Denedim, çalışıyor.", "Kabul ediyorum: Priority"]) {
    assert.match(say(reply), /not awaiting user acceptance/);
    assert.equal(decide("apply_patch", changeBrief(firstBrief)), "deny");
    assert.equal(decide("apply_patch", changeBrief(secondBrief)), "deny");
  }
  const other = secondBrief + ": awaiting user acceptance";
  setBriefs(pendingBrief, other);
  assert.match(say("Denedim, çalışıyor."), /Ask which brief/);
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
  assert.match(say("Kabul ediyorum: Priority"), /priority\.md/);
  assert.equal(decide("apply_patch", changeBrief(other)), "allow");
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
});

test("Codex pauses after an opaque tool closes a brief without acceptance", () => {
  setBriefs(pendingBrief);
  const call = { tool_name: "exec_command", tool_input: { command: "node update.js" }, tool_use_id: "opaque" };
  const pre = run("guard.js", { ...call, hook_event_name: "PreToolUse" });
  assert.equal(pre.status, 0, pre.stderr);
  assert.equal(pre.stdout, "");
  setBriefs();
  const post = run("guard.js", { ...call, hook_event_name: "PostToolUse" });
  assert.match(JSON.parse(post.stdout).reason, /without user acceptance/);
  assert.equal(decide("exec_command", "git status"), "deny");
  assert.equal(fs.readFileSync(path.join(root, "project/status.md"), "utf8"), "## Open briefs\n");
});

test("Codex accepts just the pending brief named in the verified question, once", () => {
  setBriefs(pendingBrief, secondBrief);
  say("Tam istediğim gibi.");
  const options = ["Kabul et ve brief’i kapat", "Düzenlemeye devam et"];
  const { file, question, event, write } = questionLog(options[0], "Counts işini kabul ediyor musun?", options);
  const check = (row, extra = {}) => decide("apply_patch", changeBrief(row), { transcript_path: file, ...extra });
  write(question);
  assert.equal(check(pendingBrief), "deny");
  write(question, event);
  assert.equal(check(pendingBrief, { turn_id: "t2" }), "deny");
  const call = { tool_name: "apply_patch", tool_input: { command: changeBrief(pendingBrief) }, transcript_path: file, tool_use_id: "accept" };
  const before = run("guard.js", { ...call, hook_event_name: "PreToolUse" });
  assert.equal(before.status, 0, before.stderr);
  assert.match(JSON.parse(before.stdout).hookSpecificOutput.additionalContext, /accepted only.*counts.md/);
  assert.equal(check(secondBrief), "deny");
  setBriefs(secondBrief);
  const after = run("guard.js", { ...call, hook_event_name: "PostToolUse" });
  assert.equal(after.status, 0, after.stderr);
  assert.equal(after.stdout, "");
  setBriefs(pendingBrief, secondBrief);
  assert.equal(check(pendingBrief), "deny");
});

test("praise, an unmatched reply, a wrong title or keep editing cannot close a Codex brief", () => {
  setBriefs(pendingBrief, secondBrief);
  say("Looks great");
  const opts = ["Accept and close brief", "Keep editing"];
  for (const [title, answer, options] of [
    ["Counts", opts[1], opts], ["Priority", opts[0], opts], ["Unknown", opts[0], opts],
    ["Counts", opts[0], [opts[0], "Other"]],
  ]) {
    const { file, question, event, write } = questionLog(answer, title + " — accept this work?", options);
    write(event);
    assert.equal(decide("apply_patch", changeBrief(pendingBrief), { transcript_path: file }), "deny");
    write(question, event);
    for (const row of [pendingBrief, secondBrief]) {
      assert.equal(decide("apply_patch", changeBrief(row), { transcript_path: file }), "deny");
    }
  }
});

test("Codex blocks the Build dialog after failed staging and verifies the retry", () => {
  const git = (...args) => {
    const result = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd: root });
    assert.equal(result.status, 0, result.stderr.toString());
  };
  git("init", "-q");
  git("add", "project/status.md");
  git("commit", "-qm", "base");
  say("idea: counts");
  const options = ["Brief’i yaz ve commit et", "Sadece brief’i yaz", "Düzenlemeye devam et"];
  const { file, question, event, write } = questionLog(options[0], "Counts?", options);
  write(question, event);
  const transcript_path = file;
  assert.equal(decide("Bash", "git status --short", { transcript_path }), "allow");
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts\n");
  setBriefs(firstBrief);
  const ask = (options, extra = {}) => decide("request_user_input_async", "", {
    tool_input: { questions: [{ title: "Next?", options }] }, transcript_path, ...extra,
  });
  const build = ["Switch to build (Recommended)", "Open a new session"];
  assert.equal(ask(build), "deny");
  assert.equal(ask(["Review", "Stop"]), "allow");
  // The user retries with the draft already on disk.
  say(reply({ ...choice(options[0]), questionItemId: JSON.stringify(["request_user_input_async", "call_retry", 0]) }));
  write();
  git("add", "project");
  assert.equal(ask(build), "deny");
  git("commit", "-qm", "brief");
  assert.equal(ask(build), "allow");
});

test("Codex also checks a prompt-delivered choice and respects write-only approval", () => {
  say("idea: counts");
  const ask = () => decide("request_user_input_async", "", {
    tool_input: { questions: [{ title: "Next?", options: ["Switch to build", "Open a new session"] }] },
  });
  say(reply(choice("Write and commit the brief")));
  setBriefs(firstBrief);
  assert.equal(ask(), "deny");
  say(reply({ ...choice("Write the brief only"), questionItemId: JSON.stringify(["request_user_input_async", "call_second", 0]) }));
  assert.equal(ask(), "allow");
});

test("Stop reminds once about an unanswered Codex timeout and sends no question text", () => {
  const { file, question, event, write } = questionLog("Not now", "Build search?", ["Switch to build", "Open a new session", "Not now"]);
  const output = (id, text) => ({ type: "response_item", payload: { type: "function_call_output", call_id: id, output: text } });
  const wait = { type: "response_item", payload: { type: "function_call", name: "sleep", call_id: "wait", arguments: '{"duration_ms":120000}' } };
  const elapsed = output("wait", "Wall time: 120 seconds\nSleep completed.");
  const turn = { type: "event_msg", payload: { ...event.payload, item: { type: "Extension", kind: "clock.sleep", id: "wait", durationMs: 120000 } } };
  const items = [question, output("call_test", '{"accepted":true}'), wait, turn, elapsed];
  const stop = (extra = {}) => {
    const r = run("stop.js", { hook_event_name: "Stop", transcript_path: file, ...extra });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  };
  write(...items);
  const reminder = stop();
  assert.equal(reminder.decision, "block");
  assert.match(reminder.reason, /original question and all numbered options/);
  assert.doesNotMatch(reminder.reason, /Build search|Switch to build/);
  assert.equal(stop({ stop_hook_active: true }), "");
  assert.equal(stop({ turn_id: "other" }), "");
  assert.equal(stop({ last_assistant_message: "Build search?\n1. Switch to build\n2. Open a new session\n3. Not now" }), "");
  assert.equal(stop({ last_assistant_message: "Build search?" }).decision, "block");
  write(...items, event);
  assert.equal(stop(), "");
  write(...items.slice(0, -1), output("wait", "Interrupted"));
  assert.equal(stop(), "");
  write(...items.slice(0, -1), output("unrelated", "Sleep completed."));
  assert.equal(stop(), "");
  question.payload.arguments = JSON.stringify({ questions: [{ title: "Which folder?" }] });
  write(...items);
  assert.equal(stop().decision, "block");
  assert.equal(stop({ last_assistant_message: "Which folder?" }), "");
});

const completionOptions = ["Kabul et ve brief’i kapat", "Düzenlemeye devam et", "Daha sonra deneyeceğim"];
for (const [index, selection] of completionOptions.entries()) {
  test("Codex completion dialog — " + selection, () => {
    setBriefs(pendingBrief, secondBrief);
    const { file, question, event, write } = questionLog(selection, "Counts tamamlandı. Nasıl devam edelim?", completionOptions);
    write(question, event);
    const check = row => decide("apply_patch", changeBrief(row), { transcript_path: file });
    assert.equal(check(pendingBrief) === "deny", index !== 0);
    assert.equal(check(secondBrief), "deny");
  });
}

function startProgressSession(session_id, source = "startup", cwd = root) {
  const result = run("session-start.js", { session_id, source, cwd });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

test("standalone save: asks for a note and hands Idea to one new Codex session", () => {
  say("idea: compare approaches");
  const file = path.join(root, "project/status.md");
  const initial = "# Status\n## Open briefs\n- [ ] [Tags](briefs/tags.md)\n";
  fs.writeFileSync(file, initial);
  const text = say("  save:\n");
  assert.match(text, /save progress in the idea role/);
  assert.match(text, /## In progress/);
  assert.match(text, /Do not stage or commit/);
  assert.equal(fs.readFileSync(file, "utf8"), initial);
  assert.equal(decide("apply_patch", add("src/app.js")), "deny");

  // Simulate the agent writing the summary after the prompt hook.
  fs.writeFileSync(file, initial + "\n## In progress\n- Search (idea): try tags.\n");
  const other = path.join(home, "other");
  fs.mkdirSync(path.join(other, "project"), { recursive: true });
  fs.copyFileSync(file, path.join(other, "project/status.md"));
  assert.match(startProgressSession("other", "startup", other), /You are the build agent/);
  for (const source of ["resume", "compact"]) {
    assert.match(startProgressSession("existing", source), /You are the build agent/);
  }
  const next = startProgressSession("next");
  assert.match(next, /starts in the idea role/);
  assert.match(next, /Search \(idea\): try tags/);
  assert.match(next, /Open briefs:\n- Tags/);
  assert.equal(decide("apply_patch", add("src/app.js"), { session_id: "next" }), "deny");
  assert.match(startProgressSession("later"), /You are the build agent/);
});

test("an empty progress section discards the saved role and a later Build save replaces Idea", () => {
  const file = path.join(root, "project/status.md");
  say("idea: discuss");
  say("save:");
  fs.writeFileSync(file, "# Status\n## In progress\n\n## Open questions\nNone.\n");
  assert.match(startProgressSession("empty"), /You are the build agent/);
  fs.writeFileSync(file, "# Status\n## In progress\n- Test the filter\n");
  assert.match(startProgressSession("later"), /You are the build agent/);
  say("save:");
  say("build: implement");
  assert.match(say("save:"), /save progress in the build role/);
  const next = startProgressSession("next");
  assert.match(next, /You are the build agent/);
  assert.match(next, /Test the filter/);
});

test("save: ignores pasted text, extra notes and projects without setup", () => {
  say("idea: discuss");
  for (const prompt of ["save", "save: notes", "save: error TS2304", "save:\nlog", "> save:", "use save:", "Save:"]) {
    assert.equal(say(prompt), "", prompt);
  }
  const other = path.dirname(root);
  assert.equal(run("prompt.js", { prompt: "save:", cwd: other }).stdout, "");
  assert.equal(fs.existsSync(path.join(home, "double-agent", "saved")), false);
});

test("the agent cannot forge saved roles and a failed save does not promise success", () => {
  const saved = path.join(home, "double-agent", "saved");
  assert.equal(decide("apply_patch", add(path.join(saved, "forged"))), "deny");
  say("idea: discuss");
  assert.equal(decide("exec_command", 'touch "$CODEX_HOME/double-agent/saved/forged"'), "deny");
  fs.writeFileSync(saved, "occupied");
  assert.match(say("save:"), /save failed.*stop without changing files/);
});

test("Codex saves stay separate when two long project paths end alike", () => {
  const suffix = "a ".repeat(26) + "app";
  const projects = ["left", "right"].map(name => path.join(home, name, suffix, suffix));
  for (const cwd of projects) {
    fs.mkdirSync(path.join(cwd, "project"), { recursive: true });
    fs.writeFileSync(path.join(cwd, "project/status.md"), "## In progress\n- Decide on tags\n");
  }
  for (const prompt of ["idea: discuss", "save:"]) {
    assert.equal(run("prompt.js", { cwd: projects[0], prompt }).status, 0);
  }
  assert.match(startProgressSession("right", "startup", projects[1]), /You are the build agent/);
  assert.match(startProgressSession("left", "startup", projects[0]), /starts in the idea role/);
});

test("a localized progress dialog saves only once after a verified choice", () => {
  assert.match(startProgressSession("fresh"), /recognize the intent in any language/);
  say("idea: compare filters");
  assert.equal(say("Burada kalalım, bunları kaydet."), "");
  const options = ["İlerlemeyi kaydet (save:)", "Kaydetmeden bitir"];
  const { file, question, event, write } = questionLog(options[0], "İlerlemeyi kaydedelim mi?", options);
  write(question, event);
  const check = () => run("guard.js", {
    tool_name: "exec_command", tool_input: { command: "git status --short" }, transcript_path: file,
  });
  const result = check();
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, /save progress in the idea role/);
  fs.writeFileSync(path.join(root, "project/status.md"), "## In progress\n- Author filter\n");
  assert.match(startProgressSession("next"), /starts in the idea role/);
  assert.equal(check().stdout, "");
  assert.match(startProgressSession("later"), /You are the build agent/);
});

test("a translated Build save needs no language-specific matching", () => {
  const options = ["Guardar el progreso (save:)", "Terminar sin guardar"];
  const { file, question, event, write } = questionLog(options[0], "¿Guardamos el progreso?", options);
  write(question, event);
  const result = run("guard.js", {
    tool_name: "exec_command", tool_input: { command: "git status --short" }, transcript_path: file,
  });
  assert.match(result.stdout, /save progress in the build role/);
});

test("declined, mismatched or unverified progress replies cannot save", () => {
  say("idea: discuss");
  const yes = "Save progress (save:)";
  const no = "Finish without saving";
  assert.equal(say(yes), "");
  assert.equal(say(reply(choice(yes))), "");
  for (const [answer, options] of [[no, [yes, no]], [yes, [no, yes]], [yes, [yes, no, "Other"]], [yes, ["Save", no]]]) {
    const { file, question, event, write } = questionLog(answer, "Save progress?", options);
    for (const records of [[question], [event], [question, event]]) {
      write(...records);
      assert.equal(decide("exec_command", "git status --short", { transcript_path: file }), "allow");
      assert.equal(fs.existsSync(path.join(home, "double-agent", "saved")), false);
    }
  }
});

test("Codex verifies the review choice once and leaves both briefs protected in Build", () => {
  setBriefs(pendingBrief, secondBrief);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  const options = [...completionOptions, "Idea incelesin"];
  const { file, question, event, write } = questionLog(options[3], "Counts tamamlandı. Nasıl devam edelim?", options);
  const check = () => run("guard.js", {
    tool_name: "exec_command", tool_input: { command: "git status --short" }, transcript_path: file,
  });
  write(event);
  assert.equal(check().stdout, "");
  write(question, event);
  const context = JSON.parse(check().stdout).hookSpecificOutput.additionalContext;
  assert.match(context, /Idea review requested for "project\/briefs\/counts.md"/);
  assert.match(context, /separate read-only Idea reviewer/);
  assert.match(context, /clean result and stop without a question/);
  assert.equal(check().stdout, "");
  for (const row of [pendingBrief, secondBrief]) {
    assert.equal(decide("apply_patch", changeBrief(row), { transcript_path: file }), "deny");
  }
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
  assert.equal(decide("apply_patch", add("project/briefs/new.md")), "deny");
});

test("typed review requests require one pending target and never mean acceptance", () => {
  const another = secondBrief + ": awaiting user acceptance";
  setBriefs(pendingBrief, another);
  assert.match(say("Idea incelesin"), /which pending brief/);
  assert.match(say("Ask Idea to review: Counts"), /missing or outside/);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  assert.match(say("İdea incelesin: Counts"), /Idea review requested/);
  assert.equal(say("Idea incelesin mi?"), "");
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
  setBriefs(firstBrief, another);
  assert.match(say("Ask Idea to review: Counts"), /which pending brief/);
  setBriefs(pendingBrief, secondBrief);
  assert.match(say("Idea incelesin"), /Idea review requested/);
  say("idea: discuss");
  assert.equal(say("Ask Idea to review"), "");
});

test("Codex checks the original warning dialog before forwarding a review", () => {
  setBriefs(pendingBrief, secondBrief);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  const options = ["Accept and close brief", "Keep editing", "I'll test later", "Ask Idea to review"];
  const { file, question, event, write } = questionLog(options[3], "Counts — implementation missing. How should we proceed?", options);
  const check = () => run("guard.js", {
    tool_name: "exec_command", tool_input: { command: "git status --short" }, transcript_path: file,
  });
  write(question, event);
  assert.equal(decide("apply_patch", changeBrief(pendingBrief), { transcript_path: file, turn_id: "other" }), "deny");
  write({ ...question, payload: { ...question.payload, arguments: question.payload.arguments.replace("Counts", "Priority") } }, event);
  assert.equal(check().stdout, "");
  write(question, event);
  assert.match(JSON.parse(check().stdout).hookSpecificOutput.additionalContext, /Idea review requested for "project\/briefs\/counts.md"/);
  assert.equal(decide("apply_patch", changeBrief(pendingBrief), { transcript_path: file }), "deny");
});

test("Codex verifies a review follow-up before switching this session to Idea", () => {
  setBriefs(pendingBrief, secondBrief);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  const labels = ["Eksikleri düzelt", "Kararları netleştir", "Şimdilik bekle"];
  const { file, question, event, write } = questionLog(labels[1], "Counts — Idea incelemesi bitti. Nasıl devam edelim?", labels);
  const check = () => run("guard.js", {
    tool_name: "exec_command", tool_input: { command: "git status --short" }, transcript_path: file,
  }).stdout;
  assert.match(say("Idea incelesin: Counts"), /Eksikleri düzelt/);
  say(event.payload.item.content[0].text);
  write(event);
  assert.equal(check(), "");
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
  write(question, event);
  assert.match(JSON.parse(check()).hookSpecificOutput.additionalContext, /You are now the idea agent/);
  assert.equal(check(), "");
  assert.equal(decide("apply_patch", add("src/app.js")), "deny");
});

test("typed follow-ups apply only to the latest review of a still pending brief", () => {
  setBriefs(pendingBrief);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  assert.equal(say("Clarify decisions"), "");
  say("Ask Idea to review");
  assert.match(say("Eksikleri düzelt"), /only confirmed gaps.*rerun checks/);
  assert.equal(decide("apply_patch", changeBrief(pendingBrief)), "deny");
  assert.equal(say("Clarify decisions"), "");
  say("Ask Idea to review");
  setBriefs(firstBrief);
  assert.match(say("Clarify decisions"), /Cannot verify/);
  assert.equal(decide("apply_patch", add("src/app.js")), "allow");
});

test("Codex puts back a role changed by a tool, but keeps the user's own switch", () => {
  say("idea: next");
  const record = path.join(home, "double-agent", "roles", "01a27b3e-d9b6");
  const call = { tool_name: "exec_command", tool_use_id: "forge", tool_input: { command: "node update.js" } };
  const invoke = hook_event_name => run("guard.js", { ...call, hook_event_name });
  assert.equal(invoke("PreToolUse").stdout, "");
  fs.writeFileSync(record, "build");
  assert.match(JSON.parse(invoke("PostToolUse").stdout).reason, /role changed from idea to build.*It is idea again/);
  assert.equal(fs.readFileSync(record, "utf8"), "idea");
  say("go on");
  assert.equal(invoke("PreToolUse").stdout, "");
  say("build: fix it");
  assert.equal(invoke("PostToolUse").stdout, "");
  assert.equal(fs.readFileSync(record, "utf8"), "build");
});

test("Codex keeps its role when the status file cannot be read", () => {
  say("idea: next");
  fs.rmSync(path.join(root, "project/status.md"));
  fs.mkdirSync(path.join(root, "project/status.md"));
  const start = run("session-start.js", { source: "resume" });
  assert.equal(start.status, 0, start.stderr);
  assert.match(start.stdout, /idea agent[\s\S]*could not read the state of this project/);
});

test("a patch can name the status file with other letter case where the disk ignores case", t => {
  setBriefs(pendingBrief);
  if (!fs.existsSync(path.join(root, "PROJECT"))) return t.skip("case-sensitive disk");
  const line = "+- Notes";
  assert.equal(decide("apply_patch", patch("*** Update File: Project/Status.md", "@@", " " + pendingBrief, line)), "allow");
  assert.equal(decide("apply_patch", patch("*** Update File: Project/Status.md", "@@", "-" + pendingBrief)), "deny");
});
