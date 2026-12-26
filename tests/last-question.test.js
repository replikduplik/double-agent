// A question at the end of the agent's last message, answered in chat with a number or label.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { lastQuestion, pickOption } = require("../core/last-question.js");

const hooks = path.join(__dirname, "..", "hooks");
const ROW = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
const OTHER = "- [ ] [Tags](briefs/tags.md): awaiting user acceptance";
const CHOICES = ["Accept and close brief", "Keep editing", "I'll test later", "Ask Idea to review"];
const numbered = labels => labels.map((label, i) => `${i + 1}. ${label}`).join("\n");
const REPORT = `Counting works, 12 tests pass.\n\n1. Run \`count\`.\n2. Finish a task.\n\nCounts is ready. How should we proceed?\n\n${numbered(CHOICES)}`;

let root, data, record;

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-"));
  root = path.join(tmp, "app");
  data = path.join(tmp, "data");
  record = path.join(tmp, "sessions", "s1.jsonl");
  for (const dir of [path.join(root, "project", "briefs"), path.dirname(record)]) fs.mkdirSync(dir, { recursive: true });
  for (const name of ["counts", "tags"]) fs.writeFileSync(path.join(root, "project", "briefs", name + ".md"), "# " + name);
  fs.writeFileSync(path.join(root, "project", "status.md"), `## Open briefs\n${ROW}\n${OTHER}\n`);
});

const user = (text, extra) => ({ type: "user", message: { role: "user", content: text }, ...extra });
const agent = (text, id = "m1", extra) => ({ type: "assistant", message: { id, content: [{ type: "text", text }] }, ...extra });
const write = (...rows) => fs.writeFileSync(record, rows.map(row => JSON.stringify(row)).join("\n") + "\n");

function run(script, input) {
  const r = spawnSync("node", [path.join(hooks, script)], {
    input: JSON.stringify({ session_id: "s1", cwd: root, transcript_path: record, ...input }),
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root }, encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.startsWith("{") ? JSON.parse(r.stdout).hookSpecificOutput : undefined;
}
const say = prompt => run("role-from-prompt.js", { prompt })?.additionalContext;
const denied = (tool_name, tool_input) => run("guard-area.js", { tool_name, tool_input })?.permissionDecision === "deny";
const closes = row => !denied("Edit", { file_path: "project/status.md", old_string: row, new_string: "" });
const setRole = role => run("set-role.js", { command_name: "double-agent:" + role });

test("a number under the acceptance question closes only that brief", () => {
  write(user("build it"), agent(REPORT));
  assert.equal(closes(ROW), false);
  assert.match(say("1"), /accepted only "project\/briefs\/counts\.md"/);
  assert.equal(closes(ROW), true);
  assert.equal(closes(OTHER), false);
});

test("the label counts too, and a commit request beside the answer does not hide it", () => {
  for (const reply of ["accept and close brief", "1.", "1 and commit it", "1, commit et", "1 ve henüz commit etme"]) {
    write(user("build it"), agent(REPORT, "m-" + reply));
    assert.match(say(reply), /accepted only/, reply);
  }
});

test("the other choices close nothing", () => {
  const answers = { 2: /Keep the brief open/, 3: /awaiting user acceptance\. Stop without asking again/, 4: /Idea review requested for "project\/briefs\/counts\.md"/ };
  for (const [number, expected] of Object.entries(answers)) {
    write(agent(REPORT, "m" + number));
    assert.match(say(number), expected);
    assert.equal(closes(ROW), false);
  }
});

test("a number means nothing without the agent's own acceptance question before it", () => {
  const lost = {
    "another list": [agent("Which first?\n1. Search\n2. Tags")],
    "a missing choice": [agent("Counts is ready. How should we proceed?\n" + numbered(CHOICES.slice(0, 2)))],
    "changed labels": [agent("Counts is ready. How should we proceed?\n" + numbered(["Yes", ...CHOICES.slice(1)]))],
    "a brief nobody listed": [agent(REPORT.replace("Counts is", "Notes is"))],
    "an older question": [agent(REPORT), user("what is left?"), agent("Two briefs.", "m2")],
    "a message in between": [agent(REPORT), user("wait")],
    "a subagent's question": [agent("Done.", "m2"), agent(REPORT, "m1", { isSidechain: true })],
    "the user's own text": [agent("Done."), user(REPORT)],
  };
  for (const [name, rows] of Object.entries(lost)) {
    write(...rows);
    say("1");
    assert.equal(closes(ROW), false, name);
  }
  fs.rmSync(record);
  assert.equal(say("1"), undefined);
  assert.equal(closes(ROW), false);
});

test("the answer holds for one message", () => {
  write(agent(REPORT));
  say("1");
  write(agent(REPORT), user("1"), agent("Closed.", "m2"));
  say("thanks");
  assert.equal(closes(ROW), false);
});

test("a number after the summary starts the check of the brief's commit", () => {
  const git = (...args) => assert.equal(spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root }).status, 0);
  git("init", "-q");
  setRole("idea");
  const offer = () => denied("AskUserQuestion", { questions: [{ question: "Next?", options: [{ label: "Switch to build" }, { label: "New session" }] }] });
  const summary = "**Decided**\n- Totals\n\nWrite the Totals brief?\n1. `Brief’i yaz ve commit et` (my suggestion)\n2. `Sadece brief’i yaz`\n3. `Düzenlemeye devam et`";
  write(agent(summary));
  say("2");
  assert.equal(offer(), false);
  write(agent(summary, "m2"));
  say("1");
  assert.equal(offer(), true, "nothing is committed yet");
  fs.writeFileSync(path.join(root, "project", "briefs", "totals.md"), "# Totals");
  fs.appendFileSync(path.join(root, "project", "status.md"), "- [ ] [Totals](briefs/totals.md)\n");
  git("add", ".");
  git("commit", "-qm", "docs: brief for totals");
  assert.equal(offer(), false);
});

test("a number after review findings is the follow-up choice", () => {
  write(agent(REPORT));
  say("4");
  write(agent("One gap.\n\nCounts — Idea review complete. What next?\n" + numbered(["Fix the gaps", "Clarify decisions", "Wait for now"]), "m2"));
  assert.match(say("1"), /Fix only confirmed gaps/);
});

test("the question is read around formatting, long records and the reply itself", () => {
  const labels = ["**`One`**: first", "**Two** (suggested)", "`Three` — last"];
  const text = `Text\n\n**Go on?**\n\n${labels.map((label, i) => `${i + 1}) ${label}`).join("\n")}\n\nA number is enough.`;
  write(agent("x".repeat(70_000), "m0"), user("next"), agent("", "m1"), agent(text), { type: "system" }, user("2"));
  const asked = lastQuestion({ transcript_path: record, prompt: "2" });
  assert.deepEqual(asked, { question: "Go on?", options: ["One", "Two", "Three"], id: "m1" });
  assert.equal(pickOption(asked, " 2) "), "Two");
  assert.equal(pickOption(asked, "THREE"), "Three");
  for (const reply of ["4", "0", "two please", ""]) assert.equal(pickOption(asked, reply), undefined, reply);
});

test("neither role can write the session record that a choice is read from", () => {
  write(agent(REPORT));
  for (const role of ["idea", "build"]) {
    setRole(role);
    assert.equal(denied("Write", { file_path: record, content: "" }), true);
    assert.equal(denied("Bash", { command: `echo x >> '${record}'` }), true);
    assert.equal(denied("Bash", { command: `rm -r '${path.dirname(record)}'` }), true);
    assert.equal(denied("Write", { file_path: path.join(path.dirname(record), "memory", "note.md"), content: "" }), false);
  }
});
