// Synthetic inputs shared by the review controls and the pending regression cases.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createProject } = require("./project.js");
const { replay } = require("./host-events.js");

// Count registrations, not executions, so filtering a local run still works.
// Extra cases are welcome. Losing a host or a variant must be visible.
function reviewSuite(name, minimum, variants = {}) {
  const titles = new Set();
  test(name + " retains the required review cases", () => {
    for (const host of ["claude", "codex"]) {
      for (const [id, count] of Object.entries(variants)) {
        const prefix = host + " " + id + " ";
        const found = [...titles].filter(title => title.startsWith(prefix)).length;
        const required = typeof count === "number" ? count : count[host];
        assert.ok(found >= required, prefix + "expected at least " + required + " cases, found " + found);
      }
    }
    assert.ok(titles.size >= minimum, name + " expected at least " + minimum + " distinct cases, found " + titles.size);
  });
  return (title, run) => {
    titles.add(title);
    return test(title, run);
  };
}

const session = "review-1";
const status = "project/status.md";
const tags = "project/briefs/tags.md";
const search = "project/briefs/search.md";
const searchRow = "- [ ] [Search](briefs/search.md): awaiting user acceptance";
const tagsRow = "- [ ] [Tags](briefs/tags.md): awaiting user acceptance";
const blocked = { permission: "deny", reason: /until explicit user acceptance/ };

function sourceEdit(host) {
  return host === "claude"
    ? { tool_name: "Edit", tool_input: { file_path: "src/notes.js", old_string: "reverse()", new_string: "sort()" } }
    : { tool_name: "apply_patch", tool_input: { command: [
      "*** Begin Patch", "*** Update File: src/notes.js", "@@",
      "-exports.list = notes => [...notes].reverse();", "+exports.list = notes => [...notes].sort();", "*** End Patch",
    ].join("\n") } };
}

function changeLink(host, row, replacement, id) {
  const tool = host === "claude"
    ? { tool_name: "Edit", tool_input: { file_path: status, old_string: row + "\n", new_string: replacement ? replacement + "\n" : "" } }
    : { tool_name: "apply_patch", tool_input: { command: [
      "*** Begin Patch", "*** Update File: " + status, "@@", "-" + row,
      ...(replacement ? replacement.split("\n").map(line => "+" + line) : []), "*** End Patch",
    ].join("\n") } };
  return { ...tool, tool_use_id: id };
}

const review = {
  id: "call_review", title: "Search is ready. How should we proceed?",
  options: ["Accept and close brief", "Keep editing", "I'll test later", "Ask Idea to review"],
  selection: "Ask Idea to review",
};
const clarify = {
  id: "call_follow_up", title: "Search — Idea review complete. What next?",
  options: ["Fix the gaps", "Clarify decisions", "Wait for now"],
  selection: "Clarify decisions",
};

const removeLink = (host, row, id = "remove") => changeLink(host, row, "", id);
const writeBrief = title => ({
  id: "write", title: "Write " + title + "?", selection: "Write and commit the brief",
  options: ["Write and commit the brief", "Write the brief only", "Keep editing"],
});
const buildQuestion = id => ({
  id, title: "Next?", options: ["Switch to build", "Open a new session", "Not now"], selection: "Switch to build",
});
const offer = (flow, id) => flow.question(buildQuestion(id));
const denied = { role: "idea", permission: "deny", reason: /brief commit could not be verified/ };

// Each message is an independent trial. In particular, a named reply must
// not inherit a grant from an earlier generic one.
const acceptance = {
  generic: ["Kabul ediyorum", "I accept", "Denedim, çalışıyor", "tried it, works. commit"],
  named: ["I accept: Tags", "Kabul ediyorum: tags.md"],
  // The colon and a commit request in the same message are optional.
  loose: ["Kabul ediyorum Tags", "I accept : tags.md", "Kabul ediyorum Tags, commit et", "I accept: Tags, commit it.",
    "Kabul ediyorum: Tags ama henüz commit etme"],
  // Without a colon anything but an exact title or filename is ordinary talk.
  talk: ["Kabul ediyorum ama Tags eksik", "I accept the risk", "I accept Tags and Search", "Tags'i kabul ediyorum", "I acceptTags"],
  commitOnly: "Commit changes",
};
const roleInputs = {
  combined: ["build: Idea incelesin", "build: Ask Idea to review"],
  accept: "build: I accept",
  prefix: "build: list notes",
  review: "Ask Idea to review",
};
const interruptions = {
  report: "[Subagent hand-back] Empty query behavior is unspecified.",
  question: "Can you explain the empty query finding?",
  unrelated: "List the files in the test directory.",
};
const fix = { ...clarify, selection: "Fix the gaps" };
const duplicateRow = searchRow.replace("search.md", "tags.md");
const unbuiltRow = "- [ ] [Tags](briefs/tags.md)";

function unbuiltEdits(host) {
  return {
    withdraw: removeLink(host, unbuiltRow, "withdraw"),
    rename: changeLink(host, unbuiltRow, "- [ ] [Labels](briefs/labels.md)", "rename"),
  };
}

// The old question belongs to turn 1. Only the reply belongs to turn 2.
// Unlike R6, this event matches the current turn and has a prompt envelope.
function lateReply(first, next, dialog = clarify) {
  const { call } = first.records(dialog);
  const { event, text } = next.records(dialog);
  return {
    question: call, end: { type: "event_msg", payload: { type: "task_complete" } },
    start: { type: "event_msg", payload: { type: "task_started" } }, event, text,
  };
}

function startCase(t, host, name, scenario = "single", record = "build") {
  const project = createProject(t, scenario);
  const store = project.store(host);
  fs.mkdirSync(store.rolesDir(), { recursive: true });
  fs.writeFileSync(store.sessionFile("roles", session), record);
  const flow = replay(project, { host, name, session });
  return { project, flow };
}

function reviewed(t, host, name, record) {
  const sample = startCase(t, host, name, "multiple", record);
  sample.flow.answer(review, { role: "build", context: /Idea review requested for "project\/briefs\/search.md"/ });
  return sample;
}

function duplicateLink(t, host) {
  const { project, flow } = reviewed(t, host, "duplicate link");
  const file = path.join(project.root, status);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(searchRow, duplicateRow));
  flow.checkpoint();
  return { project, flow, remove: removeLink(host, duplicateRow) };
}

// Stop just before asking to switch. A test can commit Search alone, commit
// another file, or leave the draft staged, all from the same starting point.
function stagedAmendment(t, host) {
  const { project, flow } = reviewed(t, host, "amend Search");
  flow.answer(clarify, { role: "idea", context: /Switched to Idea for "project\/briefs\/search.md"/ });
  flow.answer(writeBrief("Search"));
  const before = flow.checkpoint();
  const criterion = "An empty query returns all notes.";
  const edit = host === "claude"
    ? { tool_name: "Edit", tool_input: { file_path: search, old_string: "Find notes by text.", new_string: "Find notes by text.\n" + criterion } }
    : { tool_name: "apply_patch", tool_input: { command: [
      "*** Begin Patch", "*** Update File: " + search, "@@", " Find notes by text.", "+" + criterion, "*** End Patch",
    ].join("\n") } };
  edit.tool_use_id = "amend";
  flow.guard(edit, { role: "idea" });
  fs.appendFileSync(path.join(project.root, search), criterion + "\n");
  flow.checkpoint();
  flow.after(edit);
  project.git("add", "--", search);
  const staged = flow.checkpoint();
  return { project, flow, before, staged };
}

module.exports = {
  reviewSuite,
  session, status, tags, search, searchRow, tagsRow, blocked, sourceEdit, changeLink, removeLink,
  review, clarify, fix, writeBrief, buildQuestion, offer, denied, acceptance, roleInputs, interruptions,
  duplicateRow, unbuiltRow, unbuiltEdits, lateReply, startCase, reviewed, duplicateLink, stagedAmendment,
};
