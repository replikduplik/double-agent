// Phase 1 controls. For undecided policy, verify only the fixture and leave
// the consequential input undelivered until its expected outcome is agreed.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { isFindingQuestion } = require("../core/review-question.js");
const { replay } = require("./helpers/host-events.js");
const {
  session, status, tags, search, tagsRow, searchRow, blocked, removeLink, sourceEdit,
  review, clarify, fix, writeBrief, buildQuestion, offer, denied, acceptance, roleInputs, interruptions, duplicateRow, unbuiltRow, changeLink,
  unbuiltEdits, lateReply, startCase, reviewed, duplicateLink, stagedAmendment, reviewSuite,
} = require("./helpers/review-cases.js");

const test = reviewSuite("Regression controls", 147, { combines: 4, rejects: 6, keeps: 4, expires: 8, unbuilt: 13 });

// Search wrongly links to tags.md. The agent may correct that link alone.
const repair = /same file: line \d+ "Tags" and line \d+ "Search" link to project\/briefs\/tags\.md\..*correct only that row's link/;
const repairOnly = { permission: "deny", reason: repair };
function repairLink(project, flow, host) {
  const edit = changeLink(host, duplicateRow, searchRow, "relink");
  flow.guard(edit);
  const file = path.join(project.root, status);
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(duplicateRow, searchRow));
  flow.checkpoint();
  flow.after(edit);
}

const withdraw = {
  id: "withdraw-tags", title: "Tags (tags.md) geri çekilsin ve dosya kalsın mı?",
  options: ["Brief’i geri çek", "Değiştirme"], selection: "Brief’i geri çek",
};
const rename = {
  id: "rename-tags", title: "Rename Tags (tags.md) to Labels (labels.md)?",
  options: ["Rename brief", "Keep unchanged"], selection: "Rename brief",
};
const labels = "project/briefs/labels.md";
const movedRow = "- [ ] [Labels](briefs/labels.md)";
const approved = { role: "idea", context: /Approved only.*tags\.md.*Do not commit/ };
const refused = { role: "idea", context: /Cannot verify.*unbuilt brief/ };
const moveBrief = host => ({
  tool_name: host === "claude" ? "Bash" : "exec_command", tool_use_id: "move",
  tool_input: { command: "mv -n " + tags + " " + labels },
});

test("only a standalone finding explanation can extend a review", () => {
  for (const text of ["can you explain finding #2?", "what does the second finding mean?",
    "why is this finding important?", "hocam, 2. bulguyu biraz daha açar mısın?",
    "bu bulgu ne anlama geliyor?", "ilk bulgudan kastın ne?", "ikinci bulguyu açıklar mısın hocam"]) {
    assert.equal(isFindingQuestion(text), true, text);
  }
  for (const text of ["can you explain?", "what is next?", "can you explain the finding and commit?",
    "bu bulgu ne demek?\ncommit et", "testleri çalıştır ilk bulguyu açıkla", "bu bulguyu düzelt",
    "idea: ikinci bulguyu açıkla", "can you explain another project's findings?", "finding #2"]) {
    assert.equal(isFindingQuestion(text), false, text);
  }
});

function commitArchive(project) {
  const archive = "project/briefs/archive.md";
  fs.writeFileSync(path.join(project.root, archive), "# Archive\n");
  fs.appendFileSync(path.join(project.root, status), "- [ ] [Archive](briefs/archive.md)\n");
  project.git("add", "--", archive, status);
  project.git("commit", "-qm", "test: add archive", "--", archive, status);
}

test("the partial brief has three phases and only the first is done", t => {
  const { project } = startCase(t, "claude", "partial", "partial");
  const { files } = project.snapshot("claude", session);
  assert.match(files[tags], /^## Phases$/m);
  assert.equal(files[tags].match(/^\d+\. /gm).length, 3);
  assert.match(files[status], /phase 1 of 3 done, phase 2 next/);
  assert.doesNotMatch(files[status], /awaiting user acceptance/);
});

test("the localized sample varies only the open section heading", t => {
  const { project } = startCase(t, "codex", "heading", "localized");
  assert.equal(project.git("show", "HEAD:" + status), "# Status\n\n## Açık işler\n" + tagsRow);
});

for (const host of ["claude", "codex"]) {
  test(host + " Turkish heading lists the pending brief and permits review and clarification", t => {
    const { flow } = startCase(t, host, "Turkish heading", "localized");
    flow.start({ context: /Open briefs:\n- Tags .*project\/briefs\/tags.md/ });
    flow.prompt(roleInputs.review, { context: /Idea review requested for .*tags\.md/ });
    flow.prompt("İkinci bulgu ne demek?", { context: /Explain the finding.*tags\.md/ });
    flow.answer({ ...clarify, title: clarify.title.replace("Search", "Tags") },
      { role: "idea", context: /Switched to Idea for .*tags\.md/ });
    flow.guard(removeLink(host, tagsRow), blocked);
  });

  test(host + " Turkish heading still requires explicit acceptance", t => {
    const { flow } = startCase(t, host, "Turkish acceptance", "localized");
    flow.guard(removeLink(host, tagsRow), blocked);
    flow.prompt(acceptance.generic[2], { grant: tags, context: /accepted only .*tags\.md/ });
    flow.guard(removeLink(host, tagsRow, "accepted"), { grant: tags });
  });

  test(host + " other headings cannot start a review", t => {
    const { project, flow } = startCase(t, host, "unexpected section");
    fs.writeFileSync(path.join(project.root, status), "## Açık işler\n## Arşiv\n" + tagsRow + "\n");
    flow.checkpoint();
    flow.prompt(roleInputs.review, { context: /Keep all briefs open.*## Open briefs.*## Açık işler.*Stop/ });
    flow.guard(removeLink(host, tagsRow), blocked);
  });

  test(host + " moving a reviewed brief under another heading stops the follow-up", t => {
    const { project, flow } = reviewed(t, host, "archived");
    fs.writeFileSync(path.join(project.root, status), "## Open briefs\n" + tagsRow + "\n## Archive\n" + searchRow + "\n");
    flow.checkpoint();
    flow.answer(fix, { context: /Cannot verify the reviewed brief/ });
    flow.guard(removeLink(host, searchRow), blocked);
  });

  for (const message of [...acceptance.generic, ...acceptance.named]) {
    test(host + " rejects premature acceptance of the only open brief — " + message, t => {
      const { project, flow } = startCase(t, host, "premature acceptance", "partial");
      const row = project.git("show", "HEAD:" + status).split("\n").at(-1);
      flow.prompt(message, { context: /Keep all briefs open.*not awaiting user acceptance/ });
      flow.guard(removeLink(host, row), blocked);
    });
  }

  test(host + " naming unfinished Tags cannot accept it or fall back to pending Search", t => {
    const { project, flow } = startCase(t, host, "wrong target", "mixed");
    const row = project.git("show", "HEAD:" + status).split("\n").find(line => line.includes("tags.md"));
    flow.prompt(acceptance.named[1], { context: /Keep all briefs open.*not awaiting user acceptance/ });
    flow.guard(removeLink(host, row), blocked);
    flow.guard(removeLink(host, searchRow, "other"), blocked);
  });

  test(host + " a brief that is no longer pending stays open after an earlier acceptance", t => {
    const { project, flow } = startCase(t, host, "pending note removed");
    flow.prompt(acceptance.generic[0], { grant: tags, context: /accepted only/ });
    const file = path.join(project.root, status);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(tagsRow, unbuiltRow));
    flow.checkpoint();
    flow.guard(removeLink(host, unbuiltRow), { ...blocked, grant: tags });
  });

  test(host + " a commit request alone cannot close unfinished work", t => {
    const { project, flow } = startCase(t, host, "commit only", "partial");
    // Only Claude Desktop injects the commit scope instructions for this button.
    flow.prompt(acceptance.commitOnly, host === "claude" ? { context: /commit\.md/ } : {});
    const row = project.git("show", "HEAD:" + status).split("\n").at(-1);
    flow.guard(removeLink(host, row), blocked);
  });

  test(host + " one pending brief beside unfinished work is the only generic acceptance target", t => {
    const { project, flow } = startCase(t, host, "mixed", "mixed");
    const row = project.git("show", "HEAD:" + status).split("\n").find(line => line.includes("tags.md"));
    flow.prompt(acceptance.generic[1], { grant: search, context: /accepted only "project\/briefs\/search.md"/ });
    flow.guard(removeLink(host, row), { ...blocked, grant: search });
    flow.guard(removeLink(host, searchRow, "pending"), { grant: search });
  });

  test(host + " two pending briefs require disambiguation before named acceptance", t => {
    const { flow } = startCase(t, host, "two pending", "multiple");
    flow.prompt(acceptance.generic[0], { context: /Ask which brief/ });
    flow.guard(removeLink(host, tagsRow), blocked);
    flow.guard(removeLink(host, searchRow, "other"), blocked);
    flow.prompt(acceptance.named[0], { grant: tags, context: /accepted only "project\/briefs\/tags.md"/ });
    flow.guard(removeLink(host, searchRow), { ...blocked, grant: tags });
    flow.guard(removeLink(host, tagsRow, "pending"), { grant: tags });
  });

  for (const message of acceptance.loose) {
    test(host + " a named acceptance closes only its brief — " + message, t => {
      const { flow } = startCase(t, host, "named acceptance", "multiple");
      flow.prompt(message, { grant: tags, context: /accepted only "project\/briefs\/tags.md"/ });
      flow.guard(removeLink(host, searchRow), { ...blocked, grant: tags });
      flow.guard(removeLink(host, tagsRow, "pending"), { grant: tags });
    });
  }

  for (const message of acceptance.talk) {
    test(host + " ordinary talk is not an acceptance — " + message, t => {
      const { flow } = startCase(t, host, "ordinary talk", "multiple");
      flow.prompt(message);
      flow.guard(removeLink(host, tagsRow), blocked);
      flow.guard(removeLink(host, searchRow, "other"), blocked);
    });
  }

  test(host + " a title that ends like a commit request is not cut short", t => {
    const { project, flow } = startCase(t, host, "commit title", "multiple");
    const rename = (...titles) => {
      const rows = [tagsRow.replace("[Tags]", `[${titles[0]}]`), searchRow.replace("[Search]", `[${titles[1]}]`)];
      fs.writeFileSync(path.join(project.root, status), "## Open briefs\n" + rows.join("\n") + "\n");
      flow.checkpoint();
    };
    rename("Auto commit", "Search");
    flow.prompt("I accept Auto commit", { grant: tags, context: /accepted only "project\/briefs\/tags.md"/ });
    rename("Auto commit", "Auto");
    flow.prompt("I accept: Auto commit", { context: /Ask which brief/ });
    rename("Commit it", "Search");
    flow.prompt("I accept, commit it", { context: /Ask which brief/ });
  });

  test(host + " an explicit Build prefix can accept one pending brief from Idea", t => {
    const { flow } = startCase(t, host, "combined acceptance", "single", "idea");
    flow.prompt(roleInputs.accept, { role: "build", grant: tags, context: /accepted only "project\/briefs\/tags.md"/ });
    flow.guard(removeLink(host, tagsRow), { grant: tags });
  });

  for (const record of ["idea", "damaged"]) {
    for (const message of roleInputs.combined) {
      test(host + " combines the Build prefix and review from " + record + " — " + message, t => {
        const { flow } = startCase(t, host, "combined review", "single", record);
        const { output } = flow.prompt(message, {
          role: "build", context: /Idea review requested for "project\/briefs\/tags\.md"/,
        });
        assert.match(output.additionalContext, /You are the build agent/);
        assert.equal(output.additionalContext.match(/^Idea review requested for /gm).length, 1);
        flow.guard(sourceEdit(host), { role: "build" });
        flow.guard(removeLink(host, tagsRow), blocked);
      });
    }

    test(host + " separate Build and review prompts work from " + record, t => {
      const { project, flow } = startCase(t, host, "split prompts", "single", record);
      assert.equal(project.snapshot(host, session).role, record === "idea" ? "idea" : "invalid");
      flow.prompt(roleInputs.prefix, { role: "build", context: /build agent/ });
      flow.prompt(roleInputs.review, { context: /Idea review requested for "project\/briefs\/tags.md"/ });
      flow.guard(sourceEdit(host), { role: "build" });
      flow.guard(removeLink(host, tagsRow), blocked);
    });
  }

  test(host + " a reviewed brief accepts a typed clarification with no intervening user request", t => {
    const { flow } = reviewed(t, host, "typed control");
    if (host === "claude") flow.prompt(interruptions.report);
    flow.prompt(clarify.selection, { role: "idea", context: /Switched to Idea for "project\/briefs\/search.md"/ });
    flow.guard(sourceEdit(host), { permission: "deny", reason: /idea agent only writes/ });
  });

  for (const choice of [clarify, fix]) {
    for (const delivery of ["typed", "dialog"]) {
      const name = delivery + " " + choice.selection;
      const select = (flow, expected) => delivery === "typed"
        ? flow.prompt(choice.selection, expected)
        : flow.answer(choice, expected, { viaPrompt: true });

      test(host + " keeps the reviewed target across finding questions — " + name, t => {
        const { flow } = reviewed(t, host, name);
        if (host === "claude") flow.prompt(interruptions.report);
        for (const message of [interruptions.question, "İkinci bulguyu açıklar mısın?"]) {
          flow.prompt(message, { context: /Explain the finding.*search\.md.*Do not edit/ });
        }
        select(flow, choice === clarify
          ? { role: "idea", context: /Switched to Idea for .*search\.md/ }
          : { role: "build", context: /Fix only confirmed gaps.*search\.md/ });
        flow.guard(sourceEdit(host), choice === clarify
          ? { permission: "deny", reason: /idea agent only writes/ } : {});
        flow.guard(removeLink(host, searchRow), blocked);
      });

      test(host + " expires the review on a new task — " + name, t => {
        const { flow } = reviewed(t, host, name);
        flow.prompt(interruptions.unrelated);
        select(flow, { role: "build", context: /Cannot verify the reviewed brief.*Stop without editing/ });
        flow.guard(sourceEdit(host));
        flow.guard(removeLink(host, searchRow), blocked);
      });
    }
  }

  for (const message of ["Can you explain that?", "Can you explain the Tags finding?",
    "İkinci bulguyu açıklar mısın? Sonra dosyaları listele.", "Can you explain and fix the second finding?"]) {
    test(host + " expires the review on an ambiguous or mixed request — " + message, t => {
      const { flow } = reviewed(t, host, "unclear");
      flow.prompt(message);
      flow.answer(clarify, { role: "build", context: /Cannot verify the reviewed brief/ });
    });
  }

  test(host + " a finding question never carries over acceptance", t => {
    const { flow } = startCase(t, host, "after acceptance");
    flow.prompt("I accept", { grant: tags, context: /accepted only/ });
    flow.prompt("Can you explain finding #2?");
    flow.guard(removeLink(host, tagsRow), blocked);
  });

  test(host + " a new task ends the review even after a valid explanation", t => {
    const { flow } = reviewed(t, host, "changed topic");
    flow.prompt("2. bulgu ne demek?", { context: /Explain the finding/ });
    flow.prompt(interruptions.unrelated);
    flow.prompt(interruptions.question);
    flow.answer(fix, { context: /Cannot verify the reviewed brief/ });
    flow.guard(removeLink(host, searchRow), blocked);
  });

  test(host + " an explanation cannot revive a review after its pending note disappears", t => {
    const { project, flow } = reviewed(t, host, "lost pending note");
    const file = path.join(project.root, status);
    const before = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, before.replace(searchRow, searchRow.split(":")[0]));
    flow.checkpoint();
    flow.prompt(interruptions.question);
    fs.writeFileSync(file, before);
    flow.checkpoint();
    flow.answer(clarify, { context: /Cannot verify the reviewed brief/ });
  });

  test(host + " an unbuilt brief offers separate path change and withdrawal inputs", t => {
    const { project } = startCase(t, host, "unbuilt", "unbuilt", "idea");
    const { role, files } = project.snapshot(host, session);
    assert.equal(role, "idea");
    assert.equal(files[status], "# Status\n\n## Open briefs\n" + unbuiltRow + "\n");
    const { rename, withdraw } = unbuiltEdits(host);
    for (const edit of [rename, withdraw]) {
      assert.ok(JSON.stringify(edit.tool_input).includes(unbuiltRow));
    }
    assert.match(JSON.stringify(rename.tool_input), /briefs\/labels\.md/);
    assert.doesNotMatch(JSON.stringify(withdraw.tool_input), /briefs\/labels\.md/);
  });

  for (const action of ["withdraw", "rename"]) {
    test(host + " unbuilt " + action + " needs separate approval and changes only the selected row once", t => {
      const { project, flow } = startCase(t, host, action, "unbuilt", "idea");
      const file = path.join(project.root, status);
      fs.appendFileSync(file, searchRow + "\n");
      const before = flow.checkpoint();
      const edit = unbuiltEdits(host)[action];
      const dialog = action === "rename" ? rename : withdraw;
      flow.guard(moveBrief(host), blocked);
      flow.guard(edit, blocked);
      flow.answer(dialog, approved, { viaPrompt: true });
      flow.guard(removeLink(host, searchRow, "unrelated"), { permission: "deny" });
      if (action === "rename") {
        flow.guard(edit, { permission: "deny" });
        const move = moveBrief(host);
        flow.guard(move);
        fs.renameSync(path.join(project.root, tags), path.join(project.root, labels));
        flow.checkpoint();
        flow.after(move);
      }
      flow.guard(edit);
      const text = before.files[status].replace(unbuiltRow + "\n", action === "rename" ? movedRow + "\n" : "");
      fs.writeFileSync(file, text);
      const result = flow.checkpoint();
      flow.after(edit);
      flow.guard(sourceEdit(host), { permission: "deny", reason: /idea agent only writes/ });
      assert.equal(result.files[action === "rename" ? labels : tags], before.files[tags]);
      assert.equal(result.files[status], text);
      assert.deepEqual(result.staged, []);
      assert.equal(result.head, before.head);
      if (action === "withdraw") flow.guard(moveBrief(host), { permission: "deny", reason: /Keep its file/ });
      fs.writeFileSync(file, before.files[status]);
      flow.checkpoint();
      if (host === "claude") flow.answer(dialog);
      else flow.observeReply();
      flow.guard(edit, { permission: "deny" });
    });
  }

  for (const scenario of ["partial", "single"]) {
    test(host + " unbuilt approval cannot withdraw or rename " + scenario + " work", t => {
      const { project, flow } = startCase(t, host, "started", scenario, "idea");
      const row = project.git("show", "HEAD:" + status).split("\n").at(-1);
      flow.answer(withdraw, refused);
      flow.answer(rename, refused);
      flow.guard(removeLink(host, row), blocked);
    });
  }

  test(host + " unbuilt actions cannot be approved in Build", t => {
    const { flow } = startCase(t, host, "wrong role", "unbuilt");
    flow.answer(withdraw);
    flow.guard(unbuiltEdits(host).withdraw, blocked);
  });

  test(host + " unbuilt actions reject cancellation, a bare label and a mismatched question", t => {
    const { flow } = startCase(t, host, "declined", "unbuilt", "idea");
    flow.prompt(withdraw.selection);
    flow.answer({ ...withdraw, options: rename.options, selection: rename.selection });
    flow.answer({ ...withdraw, id: "keep", selection: withdraw.options[1] }, { context: /Keep the brief unchanged/ });
    flow.guard(unbuiltEdits(host).withdraw, blocked);
  });

  test(host + " unbuilt withdrawal must keep the file and cannot turn into a rename", t => {
    const { flow } = startCase(t, host, "narrow", "unbuilt", "idea");
    flow.answer(withdraw, approved);
    flow.guard(moveBrief(host), { permission: "deny" });
    flow.guard(unbuiltEdits(host).rename, { permission: "deny" });
    flow.prompt("List the pending work.");
    flow.guard(unbuiltEdits(host).withdraw, { permission: "deny" });
  });

  test(host + " unbuilt rename refuses an occupied destination", t => {
    const { project, flow } = startCase(t, host, "occupied", "unbuilt", "idea");
    fs.writeFileSync(path.join(project.root, labels), "Other work\n");
    flow.checkpoint();
    flow.answer(rename, refused);
    flow.guard(unbuiltEdits(host).rename, blocked);
  });

  test(host + " unbuilt rename rechecks the destination after approval", t => {
    const { project, flow } = startCase(t, host, "late collision", "unbuilt", "idea");
    flow.answer(rename, approved);
    fs.writeFileSync(path.join(project.root, labels), "Other work\n");
    flow.checkpoint();
    flow.guard(moveBrief(host), { permission: "deny" });
    flow.guard(unbuiltEdits(host).rename, { permission: "deny" });
  });

  test(host + " unbuilt withdrawal expires when progress appears", t => {
    const { project, flow } = startCase(t, host, "progress", "unbuilt", "idea");
    flow.answer(withdraw, approved);
    fs.writeFileSync(path.join(project.root, status), "## Open briefs\n" + tagsRow + "\n");
    flow.checkpoint();
    flow.guard(removeLink(host, tagsRow), { permission: "deny" });
  });

  test(host + " unbuilt withdrawal pauses on unexpected changes instead of undoing them", t => {
    const { project, flow } = startCase(t, host, "post-check", "unbuilt", "idea");
    flow.answer(withdraw, approved);
    const edit = unbuiltEdits(host).withdraw;
    flow.guard(edit);
    fs.writeFileSync(path.join(project.root, status), "# Status\n\n## Open briefs\n");
    fs.appendFileSync(path.join(project.root, tags), "Concurrent edit\n");
    flow.checkpoint();
    flow.after(edit, { pause: /Session paused.*tags\.md.*Nothing was undone/ });
    flow.guard(edit, { permission: "deny", reason: /Session paused/ });
  });

  test(host + " unbuilt decisions do not cross sessions or permit a different name", t => {
    const { project, flow } = startCase(t, host, "scope", "unbuilt", "idea");
    flow.answer({ ...withdraw, title: "Search (tags.md) geri çekilsin ve dosya kalsın mı?" }, refused);
    flow.answer({ ...withdraw, id: "confirmed" }, approved);
    project.store(host).writeRole("other", "idea");
    const other = replay(project, { host, name: "other", session: "other" });
    other.guard(unbuiltEdits(host).withdraw, blocked);
  });

  test(host + " unbuilt withdrawal cannot remove a duplicate link after a rejected choice", t => {
    const { project, flow } = startCase(t, host, "duplicate draft", "unbuilt", "idea");
    fs.appendFileSync(path.join(project.root, status), "- [ ] [Labels](briefs/tags.md)\n");
    flow.checkpoint();
    flow.answer(withdraw, { role: "idea", context: /Cannot verify.*unbuilt brief.*line \d+ "Tags" and line \d+ "Labels".*correct only that row's link/s });
    flow.guard(unbuiltEdits(host).withdraw, { permission: "deny", reason: /same file.*correct only that row's link/ });
  });

  test(host + " changing Search to a duplicate link invalidates clarification and blocks removal", t => {
    const { project, flow, remove } = duplicateLink(t, host);
    const text = project.snapshot(host, session).files[status];
    assert.ok(text.includes(tagsRow + "\n" + duplicateRow));
    flow.answer(clarify, { role: "build", context: /Cannot verify the reviewed brief/ });
    flow.guard(remove, repairOnly);
  });

  test(host + " losing one duplicate link during an opaque tool pauses the session", t => {
    const { project, flow } = duplicateLink(t, host);
    const tool = { tool_name: host === "claude" ? "Bash" : "exec_command", tool_use_id: "opaque", tool_input: { command: "node update.js" } };
    flow.guard(tool);
    const file = path.join(project.root, status);
    fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(duplicateRow + "\n", ""));
    flow.checkpoint();
    flow.after(tool, { pause: /without user acceptance/ });
  });

  test(host + " acceptance cannot grant two rows sharing a duplicate link", t => {
    const { flow, remove } = duplicateLink(t, host);
    flow.prompt("I accept: Tags", { context: repair });
    flow.answer({ ...review, id: "accept-duplicate", selection: "Accept and close brief" }, { context: repair });
    flow.guard(remove, repairOnly);
    flow.guard(removeLink(host, tagsRow), repairOnly);
  });

  test(host + " correcting a duplicate link cannot change anything else", t => {
    const { project, flow } = duplicateLink(t, host);
    fs.writeFileSync(path.join(project.root, "project/notes.md"), "# Notes\n");
    flow.checkpoint();
    const rows = {
      missing: searchRow.replace("search.md", "missing.md"),
      outside: searchRow.replace("briefs/search.md", "notes.md"),
      title: searchRow.replace("Search", "Find"),
      note: searchRow.replace("awaiting user acceptance", "phase 1 done"),
      extra: searchRow + "\n- [ ] [Extra](briefs/extra.md)",
      done: searchRow.replace("[ ]", "[x]"),
    };
    for (const [id, row] of Object.entries(rows)) flow.guard(changeLink(host, duplicateRow, row, id), repairOnly);
  });

  test(host + " only a duplicate link can be corrected without acceptance", t => {
    const { project, flow } = reviewed(t, host, "single link");
    fs.writeFileSync(path.join(project.root, "project/briefs/other.md"), "# Other\n");
    flow.checkpoint();
    flow.guard(changeLink(host, searchRow, searchRow.replace("search.md", "other.md"), "redirect"), blocked);
  });

  test(host + " a failed duplicate correction does not pause the session", t => {
    const { flow } = duplicateLink(t, host);
    const edit = changeLink(host, duplicateRow, searchRow, "failed");
    flow.guard(edit);
    flow.after(edit);
  });

  test(host + " a duplicate link never sends the wrong brief to review", t => {
    const { flow } = duplicateLink(t, host);
    flow.answer({ ...review, id: "review-duplicate" }, { role: "build", context: repair });
    flow.prompt("Ask Idea to review: Tags", { role: "build", context: repair });
  });

  test(host + " a review choice works after the agent corrects a duplicate link", t => {
    const { project, flow } = duplicateLink(t, host);
    flow.answer(clarify, { role: "build", context: repair });
    repairLink(project, flow, host);
    flow.prompt("Clarify decisions", { role: "idea", context: /Switched to Idea for "project\/briefs\/search.md"/ });
  });

  test(host + " the acceptance dialog works after the agent corrects a duplicate link", t => {
    const { project, flow } = duplicateLink(t, host);
    flow.newTurn();
    flow.prompt("Kabul ediyorum: Search", { context: repair });
    repairLink(project, flow, host);
    flow.guard(removeLink(host, searchRow), blocked);
    flow.answer({ ...review, id: "accept-corrected", selection: "Accept and close brief" }, { context: /accepted only "project\/briefs\/search.md"/, grant: search });
    flow.guard(removeLink(host, tagsRow), { ...blocked, grant: search });
    flow.guard(removeLink(host, searchRow), { grant: search });
  });

  test(host + " acceptance works after the agent corrects a duplicate link", t => {
    const { project, flow } = duplicateLink(t, host);
    flow.newTurn();
    flow.prompt("I accept: Search", { context: repair });
    repairLink(project, flow, host);
    flow.newTurn();
    flow.prompt("I accept: Search", { context: /accepted only "project\/briefs\/search.md"/, grant: search });
    flow.guard(removeLink(host, tagsRow), { ...blocked, grant: search });
    flow.guard(removeLink(host, searchRow), { grant: search });
  });

  test(host + " the clarified amendment changes Search alone and keeps the original open links", t => {
    const { project, flow, before, staged } = stagedAmendment(t, host);
    const { git, root, env } = project;
    assert.deepEqual(staged.staged, [search]);
    assert.equal(staged.head, before.head);
    flow.guard(offer(flow, "missing"), denied);
    const failed = spawnSync("git", ["commit", "-qm", ""], { cwd: root, env, timeout: 10000 });
    assert.equal(failed.status, 1);
    flow.guard(offer(flow, "failed"), denied);
    git("commit", "-qm", "test: clarify empty queries");
    const result = flow.checkpoint();
    assert.equal(git("rev-parse", "HEAD^"), before.head);
    assert.equal(git("diff", "--name-only", before.head, "HEAD"), search);
    assert.match(git("show", "HEAD:" + search), /An empty query returns all notes\.$/);
    assert.equal(result.role, "idea");
    assert.deepEqual(result.staged, []);
    assert.equal(result.files[status], before.files[status]);
    assert.equal(git("status", "--porcelain"), " M README.md");
    const check = spawnSync(process.execPath, [require.resolve("../core/verify-brief.js"), before.head, search],
      { cwd: root, env, encoding: "utf8", timeout: 10000 });
    assert.equal(check.status, 0);
    assert.ok(check.stdout.includes("Verified brief commit " + result.head));
    flow.guard(offer(flow, "amended"), { role: "idea" });
    flow.guard(sourceEdit(host), { permission: "deny", reason: /idea agent only writes/ });
    flow.answer(buildQuestion("amended"), { role: "build", context: /build agent/ });
    flow.guard(sourceEdit(host));
    flow.guard(removeLink(host, searchRow), blocked);
  });

  test(host + " leaving clarification does not bind a later new brief to Search", t => {
    const { project, flow } = reviewed(t, host, "leave clarification");
    flow.answer(clarify, { role: "idea", context: /Switched to Idea for/ });
    flow.prompt("build: list notes", { role: "build", context: /build agent/ });
    flow.prompt("idea: archive notes", { role: "idea", context: /idea agent/ });
    flow.answer(writeBrief("Archive"));
    commitArchive(project);
    flow.checkpoint();
    flow.guard(offer(flow, "archive"), { role: "idea" });
  });

  test(host + " an amendment to Tags cannot stand in for the reviewed Search brief", t => {
    const { project, flow } = stagedAmendment(t, host);
    fs.appendFileSync(path.join(project.root, tags), "Keep tag order.\n");
    project.git("commit", "-qm", "test: unrelated tag criterion", "--", tags);
    assert.deepEqual(flow.checkpoint().staged, [search]);
    flow.guard(offer(flow, "other-brief"), denied);
  });

  test(host + " a newly linked brief cannot replace the requested amendment", t => {
    const { project, flow } = stagedAmendment(t, host);
    commitArchive(project);
    assert.deepEqual(flow.checkpoint().staged, [search]);
    flow.guard(offer(flow, "other-new-brief"), denied);
  });

  test(host + " committing another file cannot authorize the Search handover", t => {
    const { project, flow, before } = stagedAmendment(t, host);
    const { git } = project;
    git("commit", "-qm", "test: record an unrelated sample change", "--", "README.md");
    assert.equal(git("diff", "--name-only", before.head, "HEAD"), "README.md");
    assert.deepEqual(flow.checkpoint().staged, [search]);
    flow.guard(offer(flow, "unrelated"), denied);
  });
}

test("claude typed clarification supersedes the Build button marker", t => {
  const { project, flow } = reviewed(t, "claude", "button", "build new");
  assert.deepEqual(project.store("claude").readRecord(session), { role: "build", isNew: true });
  const { output } = flow.prompt(clarify.selection, { role: "idea", context: /Switched to Idea for/ });
  assert.doesNotMatch(output.additionalContext, /You are the build agent/i);
  assert.deepEqual(project.store("claude").readRecord(session), { role: "idea", isNew: false });
  flow.guard(sourceEdit("claude"), { permission: "deny", reason: /idea agent only writes/ });
});

test("codex a two-turn reply carries the original question ID and the new turn ID", t => {
  const { project, flow } = reviewed(t, "codex", "old question");
  const next = replay(project, { host: "codex", name: "new reply", session, turn: "turn-2" });
  const { question, end, start, event, text } = lateReply(flow, next);
  assert.equal(question.payload.call_id, clarify.id);
  assert.equal(event.payload.turn_id, "turn-2");
  assert.ok(text.includes(clarify.id));
  flow.append(question, end, start);
  next.observeReply();
});

const askAgain = /could not be verified.*ask once for a fresh choice.*[Ss]kip/i;

for (const dialog of [clarify, fix, { ...review, id: "late_close", selection: "Accept and close brief" }]) {
  test("codex a late reply cannot act across turns — " + dialog.selection, t => {
    const { project, flow } = reviewed(t, "codex", "previous turn");
    const next = replay(project, { host: "codex", name: "late choice", session, turn: "turn-2" });
    const { question, end, start, event, text } = lateReply(flow, next, dialog);
    flow.append(question, end, start, event);
    next.prompt(text);
    const { output } = next.observeReply({ context: askAgain });
    assert.ok(!output.additionalContext.includes(dialog.title));
    assert.ok(!output.additionalContext.includes(dialog.selection));
    next.observeReply();
    next.stop({});
    next.guard(removeLink("codex", searchRow), { permission: "deny", reason: /Wait for a fresh brief choice/ });
    const typed = next.records(clarify).event;
    typed.payload.item.content[0].text = clarify.selection;
    next.append(typed);
    next.prompt(clarify.selection, { role: "idea", context: /Switched to Idea for .*search\.md/ });
    next.guard(sourceEdit("codex"), { permission: "deny", reason: /idea agent only writes/ });
  });
}

test("codex a late selection without a tool call gets one reminder at Stop", t => {
  const { project, flow } = reviewed(t, "codex", "late stop");
  const next = replay(project, { host: "codex", name: "stop", session, turn: "turn-2" });
  const { question, end, start, event } = lateReply(flow, next);
  flow.append(question, end, start, event);
  next.stop({}, { reminder: askAgain });
  next.stop({});
  next.observeReply();
  next.answer({ ...clarify, id: "fresh" }, { role: "idea", context: /Switched to Idea for .*search\.md/ });
});

test("codex a late fix cannot start editing before a fresh choice", t => {
  const { project, flow } = reviewed(t, "codex", "late edit");
  const next = replay(project, { host: "codex", name: "late fix", session, turn: "turn-2" });
  const { question, end, start, event } = lateReply(flow, next, fix);
  flow.append(question, end, start, event);
  next.guard(sourceEdit("codex"), { permission: "deny", reason: askAgain });
  next.guard(sourceEdit("codex"), { permission: "deny" });
  next.answer({ ...fix, id: "fresh" }, { context: /Fix only confirmed gaps/ });
  next.guard(sourceEdit("codex"));
});

test("codex a late withdrawal in Idea requires a new verified confirmation", t => {
  const { project, flow } = startCase(t, "codex", "late withdrawal", "unbuilt", "idea");
  const next = replay(project, { host: "codex", name: "withdraw", session, turn: "turn-2" });
  const { question, end, start, event } = lateReply(flow, next, withdraw);
  flow.append(question, end, start, event);
  next.observeReply({ context: askAgain });
  next.guard(unbuiltEdits("codex").withdraw, { permission: "deny" });
  next.answer({ ...withdraw, id: "fresh" }, approved);
});

test("codex Skip, empty replies and another session never request a fresh choice", t => {
  const { project, flow } = reviewed(t, "codex", "no choice");
  const next = replay(project, { host: "codex", name: "skip", session, turn: "turn-2" });
  const { question, end, start, event } = lateReply(flow, next);
  flow.append(question, end, start);
  for (const selection of [undefined, "Skip", ""]) {
    next.append(next.records({ ...clarify, selection }).event);
    next.observeReply();
    next.stop({});
  }
  event.payload.thread_id = "different";
  next.append(event);
  next.observeReply();
  next.stop({});
});

test("codex Skip on the replacement question does not revive the late selection", t => {
  const { project, flow } = reviewed(t, "codex", "replacement skipped");
  const next = replay(project, { host: "codex", name: "second question", session, turn: "turn-2" });
  const { question, end, start, event } = lateReply(flow, next, fix);
  flow.append(question, end, start, event);
  next.observeReply({ context: askAgain });
  const replacement = { ...clarify, id: "replacement" };
  next.guard(next.question(replacement));
  next.append(next.records(replacement).call);
  next.guard({ tool_name: "sleep", tool_input: { duration_ms: 120000 } });
  next.stop({});
  next.guard(sourceEdit("codex"), { permission: "deny", reason: /Wait for a fresh brief choice/ });
  next.append(next.records({ ...replacement, selection: undefined }).event);
  next.observeReply();
  next.stop({});
  next.guard(removeLink("codex", searchRow), blocked);
});
