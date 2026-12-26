// The readers of project/status.md and the records kept outside the project.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { session, status, writeBrief, buildQuestion, offer, denied, removeLink, startCase } = require("./helpers/review-cases.js");
const { sessionContext } = require("../core/session-context.js");
const { recordAcceptance } = require("../core/acceptance.js");
const { openFiles } = require("../core/brief-handover.js");
const { roleText } = require("../core/role-text.js");

const list = fs.readFileSync(path.join(__dirname, "helpers", "status-examples.ts"), "utf8");
const examples = JSON.parse(list.slice(list.indexOf("examples = ") + "examples = ".length));
const page = (row, ending = "\n") => ["# Status", "", "## Open briefs", row, ""].join(ending);

examples.push({ name: "a note in brackets", row: "- [ ] [Counts](briefs/counts.md) (kullanıcı kabulü bekleniyor)", title: "Counts", file: "project/briefs/counts.md", pending: true });

for (const { name, row, title, file, pending } of examples) {
  test("all readers agree on a status row: " + name, t => {
    const { project } = startCase(t, "claude", "readers");
    const { root } = project;
    const store = project.store("claude");
    if (file) fs.writeFileSync(path.join(root, file), "# Tags\n");
    for (const ending of ["\n", "\r\n"]) {
      fs.writeFileSync(path.join(root, status), page(row, ending));
      const { context } = sessionContext({ root, source: "resume", sessionId: session, store });
      const listed = context.find(part => part.startsWith("Open briefs:"))?.split("\n")[1];
      const reply = recordAcceptance({ session_id: session, prompt: "I accept: " + (title ?? "Tags") }, root, store);
      assert.deepEqual(openFiles(page(row, ending)), file ? [file] : []);
      if (!file) {
        assert.equal(listed, undefined);
        assert.equal(reply, undefined);
        continue;
      }
      assert.ok(listed.startsWith("- " + title) && listed.endsWith(": " + file), listed);
      assert.match(reply, pending ? /accepted only/ : /not awaiting user acceptance/);
      assert.equal(reply.includes(JSON.stringify(file)), pending);
    }
  });
}

test("a brief whose link has an encoded space can be reviewed and is protected", t => {
  const { project, flow } = startCase(t, "claude", "encoded");
  const row = "- [ ] [Mine](briefs/my%20tags.md): awaiting user acceptance";
  fs.writeFileSync(path.join(project.root, "project/briefs/my tags.md"), "# Mine\n");
  fs.writeFileSync(path.join(project.root, status), page(row));
  flow.checkpoint();
  flow.prompt("Ask Idea to review", { context: /Idea review requested for "project\/briefs\/my tags\.md"/ });
  flow.guard(removeLink("claude", row), { permission: "deny" });
  flow.guard({ tool_name: "Bash", tool_use_id: "rm", tool_input: { command: 'rm "project/briefs/my tags.md"' } }, { permission: "deny" });
});

for (const host of ["claude", "codex"]) {
  const commitBrief = ({ root, git }) => {
    fs.writeFileSync(path.join(root, "project/briefs/archive.md"), "# Archive\n");
    fs.appendFileSync(path.join(root, status), "- [ ] [Archive](briefs/archive.md)\n");
    git("add", "--", "project");
    git("commit", "-qm", "docs: add archive");
  };

  test(host + " leaving Idea ends the brief commit check", t => {
    const { project, flow } = startCase(t, host, "leave Idea", "multiple", "idea");
    flow.answer(writeBrief("Archive"));
    commitBrief(project);
    flow.checkpoint();
    // The user types the switch, so no dialog ever verified that commit.
    flow.newTurn();
    flow.prompt("build: list notes", { role: "build", context: /build agent/ });
    fs.writeFileSync(path.join(project.root, "src/list.js"), "\n");
    project.git("add", "--", "src/list.js");
    project.git("commit", "-qm", "feat: list notes");
    flow.checkpoint();
    flow.prompt("idea: tag colours", { role: "idea", context: /idea agent/ });
    flow.guard(offer(flow, "later"), { role: "idea" });
  });

  test(host + " staying in Idea keeps the brief commit check across messages", t => {
    const { project, flow } = startCase(t, host, "stay in Idea", "multiple", "idea");
    flow.answer(writeBrief("Archive"));
    flow.prompt("What about colours?");
    flow.guard(offer(flow, "early"), denied);
    flow.prompt("idea: go on", {});
    flow.guard(offer(flow, "still early"), denied);
    commitBrief(project);
    flow.checkpoint();
    flow.guard(offer(flow, "committed"), { role: "idea" });
    flow.answer(buildQuestion("committed"), { role: "build", context: /build agent/ });
  });
}

test("a role command typed as the reply to a pause resumes the session", t => {
  const { project, flow } = startCase(t, "claude", "resume by command");
  const tool = { tool_name: "Bash", tool_use_id: "opaque", tool_input: { command: "node update.js" } };
  flow.guard(tool);
  fs.appendFileSync(path.join(project.root, "project/briefs/tags.md"), "More.\n");
  flow.checkpoint();
  flow.after(tool, { pause: /Session paused/ });
  flow.command("idea", { role: "idea" });
  flow.guard({ ...tool, tool_use_id: "next" });
});

test("a session start in a large project arrives whole", t => {
  const { project } = startCase(t, "claude", "large");
  const { root } = project;
  const store = project.store("claude");
  fs.mkdirSync(path.join(root, "project/wiki"), { recursive: true });
  for (let i = 0; i < 150; i++) fs.writeFileSync(path.join(root, `project/wiki/a-rather-long-topic-name-${i}.md`), "# T\n");
  const topics = Array.from({ length: 12 }, (_, i) => `- Topic ${i}: ${"decided and proposed ".repeat(20)}`).join("\n");
  const rows = page("- [ ] [Tags](briefs/tags.md)") + "\n## In progress\n" + topics + "\n";
  fs.writeFileSync(path.join(root, status), rows);
  const { context } = sessionContext({ root, source: "startup", sessionId: session, store });
  const text = context.join("\n\n");
  assert.ok(text.length <= 9500, String(text.length));
  assert.equal(context[0], roleText("build"));
  assert.match(text, /Open briefs:\n- Tags: project\/briefs\/tags\.md/);
  assert.match(text, /a-rather-long-topic-name-0\.md[\s\S]*\(Shortened\. Read the rest in the project\.\)/);
  assert.match(text, /Left unfinished by an earlier session[\s\S]*Topic 0:/);
});

test("every temporary record expires", () => {
  const root = path.join(__dirname, "..");
  const source = ["core", "codex", "hooks"].flatMap(dir => fs.readdirSync(path.join(root, dir))
    .filter(name => name.endsWith(".js")).map(name => fs.readFileSync(path.join(root, dir, name), "utf8"))).join("\n");
  const kinds = new Set([...source.matchAll(/sessionFile\("roles", "([a-z]+)-"/g), ...source.matchAll(/stateFile\(store, [\w.]+, "([a-z]+)"/g)].map(m => m[1]));
  const cleaned = /\(\?:([a-z|]+)\)-\[a-f0-9\]/.exec(source)[1].split("|");
  assert.deepEqual([...kinds].sort(), cleaned.sort());
});

// Sessions that started before an update still show the earlier questions.
const olderDialogs = [
  { title: "Tags işini kabul ediyor musun?", options: ["Kabul et ve brief’i kapat", "Düzenlemeye devam et"] },
  { title: "Tags — accept this work?", options: ["Accept and close brief", "Keep editing"] },
  { title: "Tags tamamlandı. Nasıl devam edelim?", options: ["Kabul et ve brief’i kapat", "Düzenlemeye devam et", "Daha sonra deneyeceğim"] },
  { title: "Tags is ready. How should we proceed?", options: ["Accept and close brief", "Keep editing", "I'll test later"] },
];
for (const host of ["claude", "codex"]) {
  for (const { title, options } of olderDialogs) {
    test(host + " an older acceptance question still closes one brief, once: " + title, t => {
      const { project, flow } = startCase(t, host, "older dialog", "multiple");
      const tags = "project/briefs/tags.md";
      const row = "- [ ] [Tags](briefs/tags.md): awaiting user acceptance";
      const dialog = { id: "older", title, options, selection: options[0] };
      flow.answer(dialog, { context: /accepted only "project\/briefs\/tags\.md"/, grant: tags });
      const close = removeLink(host, row);
      flow.guard(close, { grant: tags });
      const file = path.join(project.root, status);
      const before = fs.readFileSync(file, "utf8");
      fs.writeFileSync(file, before.replace(row + "\n", ""));
      flow.checkpoint();
      flow.after(close);
      // The same delivery again, with the row back in place, grants nothing.
      fs.writeFileSync(file, before);
      flow.checkpoint();
      if (host === "codex") flow.observeReply();
      else flow.answer(dialog);
      flow.guard({ ...close, tool_use_id: "again" }, { permission: "deny" });
    });
  }

  test(host + " records written before an update stay readable", t => {
    const { project, flow } = startCase(t, host, "older records", "multiple", "idea");
    const store = project.store(host);
    // A tool that was already running has a snapshot without the switch mark.
    const tool = { tool_name: host === "claude" ? "Bash" : "exec_command", tool_use_id: "running", tool_input: { command: "npm test" } };
    flow.guard(tool);
    const [name] = fs.readdirSync(store.rolesDir()).filter(file => file.startsWith("before-"));
    const snapshot = JSON.parse(fs.readFileSync(path.join(store.rolesDir(), name), "utf8"));
    delete snapshot.switched;
    fs.writeFileSync(path.join(store.rolesDir(), name), JSON.stringify(snapshot));
    flow.after(tool);
    // A brief commit was requested and the user went on in Build before the update.
    fs.writeFileSync(store.briefChoiceFile(session), JSON.stringify({ id: "old", before: "0".repeat(40), open: [] }));
    flow.guard(offer(flow, "blocked"), denied);
    flow.prompt("build: list notes", { role: "build", context: /build agent/ });
    flow.prompt("idea: next", { role: "idea", context: /idea agent/ });
    flow.guard(offer(flow, "free"), { role: "idea" });
  });
}
