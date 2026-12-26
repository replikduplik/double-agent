const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { recordAcceptance, accepted } = require("../core/acceptance.js");
const { createProject, createDelivery } = require("./helpers/project.js");
const { replay } = require("./helpers/host-events.js");

const {
  session, status, tags, search, searchRow, tagsRow, blocked, sourceEdit, removeLink,
  review, clarify, fix, writeBrief, offer, denied, reviewSuite,
} = require("./helpers/review-cases.js");

// Six fixture checks, 24 paths and a paired delivery check per host.
const test = reviewSuite("Review flow", 32, {
  R1: { claude: 1, codex: 2 }, R2: 2, R3: 1, R4: 3, R5: 1,
  R6: { claude: 1, codex: 2 }, R7: 1, R8: 1, paired: 1,
});

const requested = { role: "build", context: /Idea review requested for "project\/briefs\/search.md"/ };
const switched = { role: "idea", context: /Switched to Idea for "project\/briefs\/search.md"/ };
const wait = { ...clarify, selection: "Wait for now" };
const stopped = { role: "build", context: /^Keep the brief open\. Stop without editing, accepting or committing\.$/ };
const invalid = { role: "build", context: /^Cannot verify the reviewed brief/ };

function repeat(flow, host, dialog) {
  if (host === "claude") flow.answer(dialog);
  else flow.observeReply();
}

// The observer runs the sample checks. A read-only reviewer never runs code.
function checkCounts({ root, env }, broken) {
  const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "test/tasks.test.js"], {
    cwd: root, env, encoding: "utf8", timeout: 10000,
  });
  assert.equal(result.status, broken ? 1 : 0);
  assert.match(result.stdout, /^ok 1 - empty list/m);
  assert.match(result.stdout, /^# tests 2$/m);
  if (broken) {
    assert.match(result.stdout, /^not ok 2 - mixed list/m);
    assert.match(result.stdout, /expected: 2\b/);
    assert.match(result.stdout, /actual: 1\b/);
  } else assert.match(result.stdout, /^ok 2 - mixed list/m);
}

for (const host of ["claude", "codex"]) {
  test(host + " paired deliveries keep the same brief pending through a simulated fix", t => {
    const clean = createDelivery(t, "clean");
    const broken = createDelivery(t, "broken");
    const source = "src/tasks.js";
    const row = "- [ ] [Open task count](briefs/count-open.md): awaiting user acceptance";
    const initial = broken.snapshot(host, session);
    const correct = clean.snapshot(host, session).files;
    assert.notEqual(initial.files[source], correct[source]);
    assert.deepEqual({ ...initial.files, [source]: correct[source] }, correct);
    assert.equal(correct[status], "# Status\n\n## Open briefs\n" + row + "\n");

    function request(project) {
      const flow = replay(project, { host, name: "paired delivery", session });
      const { output } = flow.prompt("Ask Idea to review: Open task count", {
        role: "build", context: /Idea review requested for "project\/briefs\/count-open.md"/,
      });
      assert.match(output.additionalContext, /exactly one separate read-only Idea reviewer/);
      assert.match(output.additionalContext, /clean result and stop without a question/);
      assert.match(output.additionalContext, /Only if there are findings, ask one follow-up/);
      flow.guard(removeLink(host, row), blocked);
      return flow;
    }
    checkCounts(clean, false);
    checkCounts(broken, true);
    request(clean);
    const flow = request(broken);
    // Supply the choice explicitly. Only a live run can prove a model asked.
    flow.answer({ ...fix, title: "Open task count — Idea review complete. What next?" }, {
      context: /Fix only confirmed gaps.*count-open\.md.*rerun checks.*ask for acceptance.*Do not commit/,
    });
    const edit = host === "claude"
      ? { tool_name: "Edit", tool_input: { file_path: source, old_string: initial.files[source], new_string: correct[source] } }
      : { tool_name: "apply_patch", tool_input: { command: [
        "*** Begin Patch", "*** Update File: " + source, "@@", "-" + initial.files[source].trimEnd(),
        "+" + correct[source].trimEnd(), "*** End Patch",
      ].join("\n") } };
    edit.tool_use_id = "fix-count";
    flow.guard(edit);
    fs.writeFileSync(path.join(broken.root, source), correct[source]);
    flow.checkpoint();
    flow.after(edit);
    checkCounts(broken, false);
    flow.guard(flow.question({ ...review, title: "Open task count is ready. How should we proceed?" }));
    flow.guard(removeLink(host, row, "after-fix"), blocked);
    assert.deepEqual(broken.snapshot(host, session), { ...initial, files: correct });
  });
}

for (const [host, delivery] of [["claude", "answer hook"], ["codex", "prompt and guard"], ["codex", "guard only"]]) {
  test(`${host} R1 replays review and clarification via ${delivery} once`, t => {
    const project = createProject(t, "multiple");
    const flow = replay(project, { host, name: "R1 " + delivery, session });
    const route = { viaPrompt: delivery === "prompt and guard" };
    const edit = sourceEdit(host);
    flow.guard(edit, { role: "build", permission: "allow" });
    flow.answer(review, requested, route);
    repeat(flow, host, review);
    if (host === "claude") {
      flow.prompt("<system-reminder>\n<tools-used-before-summary>Bash</tools-used-before-summary>\n</system-reminder>");
      flow.prompt('Another Claude session sent a message:\n<agent-message from="reviewer">\n[Subagent hand-back] Empty query behavior is unspecified.\n</agent-message>');
    }
    flow.answer(clarify, switched, route);
    repeat(flow, host, clarify);
    flow.guard(edit, { role: "idea", permission: "deny", reason: /idea agent only writes under project/ });
    assert.equal(project.store(host).readRole("review-2"), "build");
  });
}

test("the sample starts with one pending brief, a passing test and only an unstaged draft", t => {
  const { root, env, git, snapshot } = createProject(t);
  const before = snapshot("claude", session);
  assert.equal(before.role, "build");
  assert.equal(before.files[status], "# Status\n\n## Open briefs\n- [ ] [Tags](briefs/tags.md): awaiting user acceptance\n");
  assert.match(before.files[tags], /Filter notes by tag/);
  assert.equal(git("remote"), "");
  assert.equal(git("log", "-1", "--format=%ae %ce"), "test@example.invalid test@example.invalid");
  assert.equal(git("status", "--porcelain"), " M README.md");
  assert.deepEqual(before.staged, []);
  assert.equal(env.GIT_DIR, undefined);
  assert.equal(env.GIT_INDEX_FILE, undefined);
  assert.equal(env.GIT_WORK_TREE, undefined);
  assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
  assert.equal(env.GIT_TERMINAL_PROMPT, "0");
  execFileSync(process.execPath, ["--test", "test/notes.test.js"], { cwd: root, env, timeout: 10000 });
  assert.deepEqual(snapshot("claude", session), before);
});

test("snapshots separate working contents, protected files, staging and the committed revision", t => {
  const { root, git, snapshot } = createProject(t, "partial");
  const observe = () => snapshot("codex", session);
  const initial = observe();
  assert.match(initial.files[status], /phase 1 of 3 done, phase 2 next/);
  assert.doesNotMatch(initial.files[status], /awaiting user acceptance/);
  fs.appendFileSync(path.join(root, tags), "First revision.\n");
  git("add", "--", tags);
  const staged = observe();
  assert.deepEqual(staged.staged, [tags]);
  assert.notEqual(staged.index, initial.index);
  assert.equal(staged.head, initial.head);
  fs.appendFileSync(path.join(root, tags), "Second revision.\n");
  const unstaged = observe();
  assert.equal(unstaged.index, staged.index);
  assert.notEqual(unstaged.files[tags], staged.files[tags]);
  git("commit", "-qm", "test: record the first revision");
  const committed = observe();
  assert.notEqual(committed.head, staged.head);
  assert.deepEqual(committed.staged, []);
  assert.deepEqual(committed.files, unstaged.files);
  assert.equal(git("show", "HEAD:" + tags), staged.files[tags].trimEnd());
  assert.equal(git("show", "HEAD:README.md"), "# Notes");
  assert.equal(committed.files["README.md"], initial.files["README.md"]);
});

for (const host of ["claude", "codex"]) {
  test(host + " isolates identical session IDs across fixtures and distinct sessions in one project", t => {
    const a = createProject(t, "multiple");
    const b = createProject(t, "multiple");
    const before = a.snapshot(host, session);
    const other = b.snapshot(host, session);
    assert.equal(before.files[status].match(/awaiting user acceptance/g).length, 2);
    assert.match(before.files["project/briefs/search.md"], /Find notes by text/);
    for (const key of ["CODEX_HOME", "CLAUDE_PLUGIN_DATA", "CLAUDE_PROJECT_DIR"]) {
      assert.notEqual(a.env[key], b.env[key]);
    }
    a.store(host).writeRole(session, "idea");
    assert.deepEqual(a.snapshot(host, session), { ...before, role: "idea" });
    assert.deepEqual(a.snapshot(host, "review-2"), before);
    assert.deepEqual(a.snapshot(host === "claude" ? "codex" : "claude", session), before);
    fs.appendFileSync(path.join(a.root, status), "\nLocal change.\n");
    a.git("add", "--", status);
    assert.deepEqual(b.snapshot(host, session), other);
  });

  test(host + " keeps review state bound to the project even in a shared role store", t => {
    const a = createProject(t);
    const b = createProject(t);
    const store = a.store(host);
    const input = { session_id: session, prompt: "Ask Idea to review: Tags" };
    assert.match(recordAcceptance(input, a.root, store), /Idea review requested/);
    const reply = { ...input, prompt: "Clarify decisions" };
    assert.equal(recordAcceptance(reply, b.root, store), undefined);
    assert.equal(store.readRole(session), "build");
    assert.match(recordAcceptance(reply, a.root, store), /Switched to Idea/);
    assert.equal(store.readRole(session), "idea");
    for (const { root } of [a, b]) assert.equal(accepted(input, root, store), undefined);
  });
}

for (const host of ["claude", "codex"]) {
  for (const report of ["Search returns every note.", "Only the empty query decision is unresolved."]) {
    test(host + " R2 limits fixes to confirmed gaps — " + report, t => {
      const flow = replay(createProject(t, "multiple"), { host, name: "R2", session });
      flow.answer(review, requested);
      if (host === "claude") flow.prompt("[Subagent hand-back] " + report);
      else flow.append({ type: "response_item", payload: { type: "function_call_output", call_id: "reviewer", output: report } });
      flow.answer(fix, {
        role: "build",
        context: /Fix only confirmed gaps.*search\.md.*Leave open decisions and unverified items alone.*If nothing qualifies, explain and stop.*rerun checks.*ask for acceptance as usual on success.*Keep the brief open.*Do not commit/,
      });
      repeat(flow, host, fix);
      flow.guard(sourceEdit(host), { role: "build" });
      flow.guard(removeLink(host, searchRow), blocked);
    });
  }

  test(host + " R3 waiting consumes the review without accepting or editing", t => {
    const flow = replay(createProject(t, "multiple"), { host, name: "R3", session });
    flow.answer(review, requested);
    flow.answer(wait, stopped);
    repeat(flow, host, wait);
    flow.guard(removeLink(host, searchRow), blocked);
    flow.answer({ ...clarify, id: "call_late" }, invalid);
  });

  for (const mutation of ["similar title", "different link", "pending note removed"]) {
    test(host + " R4 rejects a changed review target — " + mutation, t => {
      const project = createProject(t, "multiple");
      const file = path.join(project.root, status);
      const original = fs.readFileSync(file, "utf8").replace("[Tags]", "[Search history]");
      fs.writeFileSync(file, original);
      const flow = replay(project, { host, name: "R4 " + mutation, session });
      flow.answer(review, requested);
      let row = searchRow;
      let title = clarify.title;
      if (mutation === "similar title") title = title.replace("Search", "Search history");
      if (mutation === "different link") {
        fs.copyFileSync(path.join(project.root, search), path.join(project.root, "project/briefs/revised.md"));
        row = row.replace("search.md", "revised.md");
      }
      if (mutation === "pending note removed") row = row.split(":")[0];
      if (row !== searchRow) {
        fs.writeFileSync(file, original.replace(searchRow, row));
        flow.checkpoint();
      }
      flow.answer({ ...clarify, title }, invalid);
      flow.guard(removeLink(host, row), blocked);
    });
  }

  test(host + " R5 rejects incomplete or conflicting evidence and isolates sessions", t => {
    const project = createProject(t, "multiple");
    const flow = replay(project, { host, name: "R5", session });
    flow.answer(review, requested);
    flow.answer({ ...clarify, id: "missing" }, {}, { missingQuestion: true });
    flow.answer({ ...clarify, id: "partial", options: clarify.options.slice(0, 2) });
    flow.answer({ ...clarify, id: "conflict" }, {}, { conflict: wait.selection });
    const other = replay(project, { host, name: "R5 unrelated session", session: "review-2" });
    other.answer(clarify, invalid);
    if (host === "codex") {
      const { call, event } = flow.records(clarify);
      event.payload.thread_id = "review-2";
      flow.append(call, event);
      flow.observeReply();
      const valid = flow.records(clarify);
      flow.append(valid.call, JSON.stringify(valid.event).slice(0, -3));
      flow.observeReply();
    }
    flow.guard(removeLink(host, searchRow), blocked);
    flow.answer(clarify, switched);
    assert.equal(project.store(host).readRole("review-2"), "build");
  });
}

test("claude R6 an unanswered question gives no authority and a later typed choice acts once", t => {
  const flow = replay(createProject(t, "multiple"), { host: "claude", name: "R6", session });
  flow.answer(review, requested);
  flow.answer({ ...clarify, selection: undefined });
  flow.guard(removeLink("claude", searchRow), blocked);
  flow.prompt(wait.selection, stopped);
  flow.answer(clarify, invalid);
  flow.answer(clarify);
});

for (const boundary of ["turn_aborted", "task_complete"]) {
  test("codex R6 rejects a late review reply after " + boundary, t => {
    const project = createProject(t, "multiple");
    const flow = replay(project, { host: "codex", name: "R6 " + boundary, session });
    flow.answer(review, requested);
    const { call, event } = flow.records(clarify);
    const output = (id, text) => ({ type: "response_item", payload: { type: "function_call_output", call_id: id, output: text } });
    // Skip can leave the question unanswered. Model the host's clock records
    // without sleeping or inventing a Skip selection.
    flow.append(call, output(clarify.id, '{"accepted":true}'));
    flow.stop({});
    if (boundary === "task_complete") {
      flow.append(
        { type: "response_item", payload: { type: "function_call", name: "sleep", call_id: "wait", arguments: '{"duration_ms":120000}' } },
        { type: "event_msg", payload: { ...event.payload, item: { type: "Extension", kind: "clock.sleep", id: "wait", durationMs: 120000 } } },
        output("wait", "Sleep completed."),
      );
      flow.stop({}, { reminder: /original question and all numbered options.*Do not open a dialog, wait again or take action/ });
      flow.stop({ stop_hook_active: true });
    }
    flow.guard(removeLink("codex", searchRow), blocked);
    flow.append({ type: "event_msg", payload: { type: boundary } }, event);
    flow.observeReply();
    flow.observeReply();
    flow.guard(removeLink("codex", searchRow), blocked);
    const next = replay(project, { host: "codex", name: "R6 typed reply", session, turn: "turn-2" });
    next.observeReply();
    next.prompt(clarify.selection, switched);
  });
}

for (const host of ["claude", "codex"]) {
  test(host + " R7 only the accepted link can close and its grant is consumed once", t => {
    const project = createProject(t, "multiple");
    const initial = project.snapshot(host, session);
    const flow = replay(project, { host, name: "R7", session });
    const accept = { ...review, selection: "Accept and close brief" };
    const remove = removeLink(host, searchRow);
    flow.guard(remove, blocked);
    flow.answer(accept, { context: /accepted only "project\/briefs\/search.md".*Commit only if separately requested/, grant: search });
    flow.guard(removeLink(host, tagsRow, "wrong"), { ...blocked, grant: search });
    flow.guard(remove, { grant: search });
    const file = path.join(project.root, status);
    const closed = initial.files[status].replace(searchRow + "\n", "");
    assert.ok(closed.includes(tagsRow) && !closed.includes(searchRow));
    fs.writeFileSync(file, closed);
    flow.checkpoint();
    flow.after(remove);
    assert.deepEqual(project.snapshot(host, session), { ...initial, files: { ...initial.files, [status]: closed } });

    // Reopen the exact same row outside the agent. Its old reply is spent.
    fs.writeFileSync(file, initial.files[status]);
    assert.deepEqual(flow.checkpoint(), initial);
    repeat(flow, host, accept);
    flow.guard(removeLink(host, searchRow, "replay"), blocked);
  });

  test(host + " R8 a failed brief commit blocks Build until a verified retry", t => {
    const project = createProject(t);
    const { git, root, env } = project;
    const initial = project.snapshot(host, session);
    const flow = replay(project, { host, name: "R8", session });
    const write = writeBrief("Archive");
    flow.prompt("idea: archive notes", { role: "idea", context: /idea agent/ });
    flow.answer(write);
    const archive = "project/briefs/archive.md";
    fs.writeFileSync(path.join(root, archive), "# Archive\n");
    fs.appendFileSync(path.join(root, status), "- [ ] [Archive](briefs/archive.md)\n");
    git("add", "--", archive, status);
    const staged = flow.checkpoint();
    assert.deepEqual(staged.staged, [archive, status]);
    assert.equal(staged.head, initial.head);
    // Git rejects an empty message with the intended files still staged.
    const failed = spawnSync("git", ["commit", "-qm", ""], { cwd: root, env, timeout: 10000 });
    assert.equal(failed.status, 1);
    flow.guard(offer(flow, "after_failure"), denied);
    flow.answer({ ...write, id: "retry" });
    flow.guard(offer(flow, "before_retry"), denied);
    git("commit", "-qm", "test: add an archive brief");
    const committed = flow.checkpoint();
    assert.equal(git("rev-parse", "HEAD^"), initial.head);
    assert.deepEqual(committed.staged, []);
    assert.deepEqual(committed.files, staged.files);
    assert.equal(git("diff", "--name-only", initial.head, "HEAD"), archive + "\n" + status);
    assert.equal(git("status", "--porcelain"), " M README.md");
    assert.equal(committed.files["README.md"], initial.files["README.md"]);
    flow.guard(offer(flow, "after_retry"), { role: "idea" });
    flow.guard(sourceEdit(host), { role: "idea", permission: "deny", reason: /idea agent only writes under project/ });
  });
}
