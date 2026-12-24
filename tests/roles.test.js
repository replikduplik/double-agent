const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");

const hooks = path.join(__dirname, "..", "hooks");
let root;
let data;

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-"));
  root = path.join(tmp, "app");
  data = path.join(tmp, "data");
  fs.mkdirSync(path.join(root, "project"), { recursive: true });
  fs.writeFileSync(path.join(root, "project", "status.md"), "");
});

function run(script, input) {
  return spawnSync("node", [path.join(hooks, script)], {
    input: JSON.stringify({ session_id: "s1", cwd: root, ...input }),
    env: { ...process.env, CLAUDE_PLUGIN_DATA: data, CLAUDE_PROJECT_DIR: root },
    encoding: "utf8",
  });
}
const setRole = (role, session_id = "s1") =>
  assert.equal(run("set-role.js", { session_id, command_name: `double-agent:${role}` }).status, 0);
function denied(file, extra = {}) {
  const r = run("guard-area.js", { tool_input: { file_path: file }, ...extra });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout !== "" && JSON.parse(r.stdout).hookSpecificOutput.permissionDecision === "deny";
}

test("a new session is a build session", () => {
  assert.equal(denied("src/app.js"), false);
  assert.equal(denied("project/status.md"), false);
  assert.equal(denied("project/decisions/001-x.md"), true);
  assert.equal(denied("project/briefs/x.md"), true);
});

test("the idea role writes only under project/", () => {
  setRole("idea");
  assert.equal(denied("project/decisions/001-x.md"), false);
  assert.equal(denied("project/status.md"), false);
  assert.equal(denied("src/app.js"), true);
  assert.equal(denied("docs/plans/x.md"), true);
  assert.equal(denied("CLAUDE.md"), true);
});

test("the build command switches back", () => {
  setRole("idea");
  setRole("build");
  assert.equal(denied("src/app.js"), false);
});

test("roles belong to one session", () => {
  setRole("idea", "other");
  assert.equal(denied("src/app.js"), false);
});

test("paths cannot slip past the guard", () => {
  assert.equal(denied("src/../project/briefs/x.md"), true);
  assert.equal(denied(path.join(root, "project/briefs/x.md")), true);
  assert.equal(denied("Project/briefs/x.md"), true);
  assert.equal(denied("briefs/x.md", { cwd: path.join(root, "project") }), true);
  fs.symlinkSync(path.join(root, "project"), path.join(root, "link"));
  assert.equal(denied("link/briefs/x.md"), true);
  assert.equal(denied("projects/x.md"), false);
});

test("projects without the layout are left alone", () => {
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(denied("project/briefs/x.md"), false);
});

test("files outside the project are left to normal permissions", () => {
  setRole("idea");
  assert.equal(denied(path.join(root, "..", "note.md")), false);
});

test("a broken role file or unknown command fails instead of allowing", () => {
  setRole("idea");
  fs.writeFileSync(path.join(data, "roles", "s1"), "admin");
  assert.notEqual(run("guard-area.js", { tool_input: { file_path: "src/a.js" } }).status, 0);
  assert.notEqual(run("set-role.js", { command_name: "double-agent:setup" }).status, 0);
});

const say = (prompt) => {
  const r = run("role-from-prompt.js", { prompt });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
};

test("a prefix at the start of the message switches the role", () => {
  const out = JSON.parse(say("idea: should we add a filter to the search screen?"));
  assert.match(out.hookSpecificOutput.additionalContext, /You are now the idea agent/);
  assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /disable-model-invocation/);
  assert.equal(denied("src/app.js"), true);
  say("it should work on phones too");
  assert.equal(denied("src/app.js"), true);
  say("Build: write the filter");
  assert.equal(denied("src/app.js"), false);
  say("idea: next one");
  assert.equal(denied("src/app.js"), true);
});

test("Claude restores an invalid role only on an explicit prefix", () => {
  setRole("idea");
  const file = path.join(data, "roles", "s1");
  fs.writeFileSync(file, "admin");
  const session = run("session-start.js", { source: "resume" });
  assert.equal(session.status, 0, session.stderr);
  assert.match(session.stdout, /Writes are blocked/);
  const out = JSON.parse(say("build: error TS2304"));
  assert.match(out.systemMessage, /type idea: or build:/);
  assert.doesNotMatch(out.systemMessage, /admin/);
  assert.match(answer("Switch to build").stopReason, /type idea: or build:/);
  assert.notEqual(run("guard-area.js", { tool_input: { file_path: "src/a.js" } }).status, 0);
  assert.match(say("idea: next"), /You are now the idea agent/);
  assert.equal(fs.readFileSync(file, "utf8"), "idea");
  assert.equal(denied("src/a.js"), true);
  assert.equal(denied("project/briefs/a.md"), false);
});

test("talking about the roles does not switch them", () => {
  for (const prompt of [
    "idea agent cannot write, why?",
    "try this: idea: x",
    "first line\nidea: x",
    '<pasted_content id="1">\nidea: x\n</pasted_content id="1">',
    "constructor: x",
    "http://localhost",
  ]) {
    assert.equal(say(prompt), "", prompt);
  }
  assert.equal(denied("src/app.js"), false);
});

test("a prefix does nothing in a project without the layout", () => {
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(say("idea: x"), "");
});

const start = (source = "startup") => {
  const r = run("session-start.js", { source });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout === "" ? null : JSON.parse(r.stdout);
};
const status = (text) => fs.writeFileSync(path.join(root, "project", "status.md"), text);

test("a new session hears its role and the open briefs", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.writeFileSync(path.join(root, "project", "briefs", "a.md"), "");
  status("## Open briefs\n- [ ] [Search filter](briefs/a.md)\n- [x] [Old](briefs/a.md)\n- [ ] [Gone](briefs/b.md)\n");
  const out = start();
  assert.match(out.systemMessage, /^double-agent: 2 open brief\(s\): Search filter, Gone\n/);
  assert.match(out.systemMessage, /project\/status\.md links to a missing file: briefs\/b\.md/);
  const context = out.hookSpecificOutput.additionalContext;
  assert.match(context, /You are the build agent/);
  assert.match(context, /- Search filter: project\/briefs\/a\.md\n/);
  assert.doesNotMatch(context, /Old/);
});

test("without open briefs nothing is announced", () => {
  const out = start();
  assert.equal(out.systemMessage, undefined);
  assert.doesNotMatch(out.hookSpecificOutput.additionalContext, /Open briefs:/);
});

test("after compaction the session keeps its role and stays quiet", () => {
  status("- [ ] [Search filter](briefs/a.md)\n");
  setRole("idea");
  const out = start("compact");
  assert.equal(out.systemMessage, undefined);
  assert.match(out.hookSpecificOutput.additionalContext, /You are now the idea agent/);
});

test("a project without the layout hears nothing", () => {
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(start(), null);
});

const git = (...args) => {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
};
const commit = (file, message) => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.appendFileSync(path.join(root, file), "x\n");
  git("add", "-A");
  git("commit", "-qm", message);
};

test("status.md is stale only when other work was committed after it", () => {
  git("init", "-q");
  assert.equal(start().systemMessage, undefined, "no commits yet");
  commit("project/status.md", "chore: start");
  commit("project/briefs/a.md", "docs: brief");
  assert.equal(start().systemMessage, undefined);
  commit("src/a.js", "feat: one");
  commit("src/a.js", "feat: two");
  const out = start();
  assert.equal(out.systemMessage, "double-agent: project/status.md is 2 commit(s) behind");
  assert.match(out.hookSpecificOutput.additionalContext, /Latest commits:\n\w+ feat: two\n/);
  commit("project/status.md", "docs: status");
  assert.equal(start().systemMessage, undefined);
});

test("a brief listed and closed between two commits does not make status.md stale", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  commit("src/a.js", "feat: one\n\nBrief: 2026-12-14-one");
  assert.equal(start().systemMessage, undefined);
  commit("src/b.js", "fix: two");
  assert.equal(start().systemMessage, "double-agent: project/status.md is 1 commit(s) behind");
});

test("merging a branch counts its work, not the merge", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  git("switch", "-qc", "feat/x");
  commit("src/a.js", "feat: one");
  git("switch", "-q", "main");
  git("merge", "-q", "--no-ff", "-m", "Merge feat/x", "feat/x");
  assert.equal(start().systemMessage, "double-agent: project/status.md is 1 commit(s) behind");
});

test("a project folder outside git is not called stale", () => {
  git("init", "-q");
  fs.writeFileSync(path.join(root, ".gitignore"), "project/\n");
  commit("src/a.js", "feat: one");
  assert.equal(start().systemMessage, undefined);
});

test("a long status.md and broken links are reported", () => {
  status("line\n".repeat(31));
  fs.mkdirSync(path.join(root, "docs", "plans"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "docs", "plans", "p.md"),
    "[ok](../../project/status.md) [web](https://example.com/a.md) [bad](../../project/briefs/none.md)",
  );
  const message = start().systemMessage;
  assert.match(message, /has 31 lines, the limit is 30/);
  assert.match(message, /docs\/plans\/p\.md links to a missing file/);
  assert.equal(message.split("\n").length, 2);
});

function shellDenied(command, extra = {}) {
  const r = run("guard-area.js", { tool_name: "Bash", tool_input: { command }, ...extra });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout !== "";
}

test("the build role cannot write briefs and decisions from the shell", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.writeFileSync(path.join(root, "project", "briefs", "a.md"), "x");
  for (const command of [
    "echo 1 > $UNKNOWN",
    "echo 1 > project/decisions/001.md",
    "echo 1 >> project/briefs/a.md",
    "cat > project/briefs/b.md <<'EOF'\nit's text\nEOF",
    "echo 1 | tee -a project/briefs/a.md",
    "sed -i '' 's/x/y/' project/briefs/a.md",
    "sed -i 's/x/y/' project/briefs/*.md",
    "perl -pi -e 's/x/y/' project/briefs/a.md",
    "cp README.md project/briefs/",
    "cp -t project/briefs README.md",
    "mv project/briefs/a.md docs/",
    "rm -rf project",
    "rm -rf .",
    "git mv project/briefs/a.md project/briefs/c.md",
    "git rm project/briefs/a.md",
    "git checkout -- project/briefs/a.md",
    "git restore project/briefs/a.md",
    "dd if=/dev/zero of=project/briefs/a.md",
    "cd project && echo 1 > briefs/b.md",
    "npm test && touch project/briefs/b.md",
    'F=project/briefs/b.md; echo 1 > "$F"',
    'echo 1 > "$CLAUDE_PROJECT_DIR/project/briefs/b.md"',
    'echo 1 > "$PWD/project/briefs/b.md"',
    'echo 1 > "project/briefs/$NAME.md"',
    `bash -c "echo 1 > project/briefs/b.md"`,
    "echo $(touch project/briefs/b.md)",
  ]) {
    assert.equal(shellDenied(command), true, command);
  }
});

test("the build role keeps its normal commands", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  for (const command of [
    "npm test 2>&1 | tail -20",
    "cat project/briefs/a.md",
    "grep -rn 'x > y' project/ > /dev/null",
    "cp project/briefs/a.md /tmp/a.md",
    "cp project/briefs/a.md docs/copy.md",
    "echo 1 > src/a.js",
    "echo 1 > project/status.md",
    "sed -n 1,5p project/briefs/a.md",
    "git add project/briefs/a.md",
    "git checkout feat/x",
    "git restore --staged project/briefs/a.md",
    "git commit -m 'docs: explain > project/briefs/a.md'",
    "mkdir -p docs/plans",
  ]) {
    assert.equal(shellDenied(command), false, command);
  }
});

test("the idea role writes only under project/ from the shell too", () => {
  setRole("idea");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "a.js"), "");
  for (const command of ["echo 1 > src/a.js", "sed -i '' 's/a/b/' src/a.js", "sed -i '' 's/a.*/b/' src/*.js", "rm src/a.js", "mv src/a.js project/", "git mv src/a.js src/b.js"]) {
    assert.equal(shellDenied(command), true, command);
  }
  for (const command of [
    "mkdir -p project/decisions",
    "echo 1 > project/decisions/001.md",
    "sed -i '' 's/a/b/' project/status.md",
    "sed -i '' 's|^- \\[ \\] \\[A\\].*|&\\\n- [ ] [B](briefs/b.md)|' project/status.md",
    "cat src/a.js 2>/dev/null",
    "git log --oneline -5",
    "cd project && echo 1 > briefs.md",
    // The idea agent commits the files it wrote.
    "git add project/briefs/2026-12-17-a.md project/status.md",
    "git commit -m 'docs: brief for a'",
  ]) {
    assert.equal(shellDenied(command), false, command);
  }
});

test("git commands that change many files count the files they would touch", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  commit("src/a.js", "feat: a");
  commit("project/briefs/old.md", "docs: brief");

  // Only code is changed or new: the build role keeps its usual commands.
  fs.writeFileSync(path.join(root, "src", "a.js"), "changed");
  fs.writeFileSync(path.join(root, "src", "b.js"), "new");
  for (const command of ["git stash", "git stash -u", "git clean -fd", "git reset --hard", "git stash list", "git clean -n"]) {
    assert.equal(shellDenied(command), false, command);
  }

  // A new brief that is not committed yet would be swept away.
  fs.writeFileSync(path.join(root, "project", "briefs", "new.md"), "x");
  assert.equal(shellDenied("cd src && git stash -u"), true, "stash covers the repository from a subfolder");
  assert.equal(shellDenied("cd src && git stash push -u -- ."), false, "a path limits stash to that subfolder");
  assert.equal(shellDenied("cd src && git stash push -u -- ../project"), true, "paths start at the current folder");
  for (const command of ["git stash -u", "git stash --include-untracked", "git clean -fd", "git clean -f -d", "cd src && git clean -fd ..", "git clean -fd project"]) {
    assert.equal(shellDenied(command), true, command);
  }
  assert.equal(shellDenied("git stash"), false, "git stash leaves new files alone");

  // A change to a committed brief would be undone or put away.
  fs.writeFileSync(path.join(root, "project", "briefs", "old.md"), "edited");
  for (const command of ["git stash", "git reset --hard", "git reset --hard HEAD~1", "git stash push -- project"]) {
    assert.equal(shellDenied(command), true, command);
  }
  assert.equal(shellDenied("git stash push -- src"), false);

  // The idea role may not touch code this way either.
  setRole("idea");
  assert.equal(shellDenied("git stash push -- src"), true);
  assert.equal(shellDenied("cd $SOMEWHERE && git stash"), true, "an unknown folder blocks");
});

test("a patch applied with git counts its files", () => {
  git("init", "-q", "-b", "main");
  commit("project/briefs/a.md", "docs: brief");
  fs.writeFileSync(path.join(root, "project", "briefs", "a.md"), "x\ny\n");
  const diff = spawnSync("git", ["diff"], { cwd: root, encoding: "utf8" }).stdout;
  git("checkout", "--", "project/briefs/a.md");
  fs.writeFileSync(path.join(root, "change.patch"), diff);
  assert.equal(shellDenied("git apply change.patch"), true);
  assert.equal(shellDenied("git apply --check change.patch"), false);
  assert.equal(shellDenied("git apply < change.patch"), true, "a patch from the input cannot be read");
});

test("a patch the guard cannot read yet tells the agent how to go on, without asking the user", () => {
  const { shellTargets } = require("../core/guard.js");
  git("init", "-q", "-b", "main");
  commit("src/app.js", "feat: app");
  const file = path.join(root, "src", "app.js");
  const original = fs.readFileSync(file);
  fs.writeFileSync(file, "x\ny\n");
  const diff = spawnSync("git", ["diff"], { cwd: root, encoding: "utf8" }).stdout;
  fs.writeFileSync(file, original);
  const write = "cat > change.patch <<'EOF'\n" + diff + "EOF\n";
  const reason = command => shellTargets(command, root, root).reason;
  for (const command of [
    write + "git apply --cached change.patch", // the file is not there yet
    "git apply --cached <<'EOF'\n" + diff + "EOF",
    'git apply --cached "$PATCH_FILE"',
  ]) {
    assert.equal(shellDenied(command), true, command);
    assert.match(reason(command), /Write it to a file in an earlier command/, command);
    assert.doesNotMatch(reason(command), /ask the user/, command);
  }
  // The advised way works, and the guard still looks at what the patch touches.
  assert.equal(shellDenied(write), false);
  fs.writeFileSync(path.join(root, "change.patch"), diff);
  assert.equal(shellDenied("git apply --check change.patch"), false);
  assert.equal(shellDenied("git apply --cached change.patch"), false);
  setRole("idea");
  assert.equal(shellDenied("git apply --cached change.patch"), true);
  // Other commands the guard cannot read still go to the user.
  assert.match(reason("git reset --hard missing-revision"), /Stop and ask the user for explicit file paths/);
  assert.match(reason("cd $SOMEWHERE && git apply change.patch"), /Stop and ask the user for explicit file paths/);
});

test("a patch that the same command changes is blocked, also when the file already exists", () => {
  const { shellTargets } = require("../core/guard.js");
  git("init", "-q", "-b", "main");
  commit("src/app.js", "feat: app");
  commit("project/briefs/a.md", "docs: brief");
  const diffOf = name => {
    const file = path.join(root, name);
    const original = fs.readFileSync(file);
    fs.appendFileSync(file, "changed\n");
    const { stdout } = spawnSync("git", ["diff"], { cwd: root, encoding: "utf8" });
    fs.writeFileSync(file, original);
    return stdout;
  };
  const code = diffOf("src/app.js");
  const brief = diffOf("project/briefs/a.md");
  // What is on disk only touches code. What the command puts there touches a brief.
  fs.mkdirSync(path.join(root, "patches"));
  fs.mkdirSync(path.join(root, "new"));
  fs.writeFileSync(path.join(root, "patches", "a.patch"), code);
  fs.writeFileSync(path.join(root, "new", "a.patch"), brief);
  fs.linkSync(path.join(root, "patches", "a.patch"), path.join(root, "same.patch"));
  // box/link leads to patches/deep, so a write to either parent folder can change the patch.
  fs.mkdirSync(path.join(root, "patches", "deep"));
  fs.mkdirSync(path.join(root, "box"));
  fs.writeFileSync(path.join(root, "patches", "deep", "a.patch"), code);
  fs.symlinkSync(path.join(root, "patches", "deep"), path.join(root, "box", "link"),
    process.platform === "win32" ? "junction" : "dir");
  const apply = "git apply patches/a.patch";
  const write = "cat > patches/a.patch <<'EOF'\n" + brief + "EOF\n";
  assert.equal(shellDenied(apply), false);
  assert.equal(shellDenied("git apply box/link/a.patch"), false);

  const blocked = [
    write + apply,
    "cat new/a.patch >> patches/a.patch && " + apply,
    "cat new/a.patch | tee patches/a.patch; " + apply,
    "cp new/a.patch patches/a.patch && " + apply,
    "cp new/a.patch patches && " + apply,
    "mv new/a.patch patches/ && " + apply,
    "sed -i.bak s/app/b/ patches/a.patch && " + apply,
    "P=patches/a.patch; cp new/a.patch $P; git apply $P",
    "cd patches && cp ../new/a.patch a.patch && cd .. && " + apply,
    "cp new/a.patch patches/a.patch && git -C patches apply a.patch",
    "cp new/a.patch patches/a.patch && git apply new/a.patch patches/a.patch",
    "cp new/a.patch patches/a.patch && git apply --check patches/a.patch && " + apply,
    "cp new/a.patch patches/a.patch && bash -c '" + apply + "'",
    "bash -c 'cp new/a.patch patches/a.patch' && " + apply,
    "cp new/a.patch same.patch && " + apply, // another name of the same file
    "cp -R new/. patches && git apply box/link/a.patch",
    "cp -R new/. box && git apply box/link/a.patch",
  ];
  if (fs.existsSync(path.join(root, "PATCHES"))) blocked.push("cp new/a.patch PATCHES/A.patch && " + apply);
  for (const command of blocked) {
    assert.equal(shellDenied(command), true, command);
    const { reason } = shellTargets(command, root, root);
    assert.match(reason, /the same command changes the patch/, command);
    assert.match(reason, /Write it to a file in an earlier command/, command);
    assert.doesNotMatch(reason, /ask the user/, command);
  }

  for (const command of [
    write + "git apply --check patches/a.patch",
    "git apply --check patches/a.patch && " + apply,
    apply + " && rm patches/a.patch",
    apply + " && cp new/a.patch patches/a.patch",
    "mkdir -p src/lib && echo x > src/lib/b.js && " + apply,
    apply + " 2>/dev/null",
  ]) {
    assert.equal(shellDenied(command), false, command);
  }
});

test("Git Bash drive paths are read as Windows paths", () => {
  const { nativePath } = require("../core/shell.js");
  assert.equal(nativePath("/c/Users/me/app/src/a.js", "win32"), "C:\\Users\\me\\app\\src\\a.js");
  assert.equal(nativePath("/d", "win32"), "D:\\");
  assert.equal(nativePath("/tmp/a.md", "win32"), "/tmp/a.md");
  assert.equal(nativePath("/c/Users/me", "darwin"), "/c/Users/me");
});

test("on Windows a brief named with a Git Bash path is still guarded", { skip: process.platform !== "win32" }, () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  const gitBash = root.replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`).replaceAll("\\", "/");
  assert.equal(shellDenied(`echo x > ${gitBash}/project/briefs/a.md`), true);
  assert.equal(shellDenied(`cd ${gitBash}/project && echo x > briefs/a.md`), true);
  assert.equal(shellDenied(`echo x > ${gitBash}/src/a.js`), false);
});

test("an unreadable command is blocked with a reason", () => {
  assert.equal(shellDenied("echo 'open"), true);
});

test("old sessions retain their role while temporary files expire", () => {
  setRole("idea", "old");
  setRole("idea", "recent");
  const past = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
  const switched = session => "switched-" + createHash("sha256").update(session).digest("hex");
  for (const name of ["old", switched("old"), "before-" + "a".repeat(64), "paused-" + "b".repeat(64), "handover-" + "c".repeat(64)]) {
    const file = path.join(data, "roles", name);
    if (name !== "old") fs.writeFileSync(file, "temporary");
    fs.utimesSync(file, past, past);
  }
  start();
  assert.deepEqual(fs.readdirSync(path.join(data, "roles")).sort(), ["old", "recent", switched("recent")]);
  assert.equal(denied("app.js", { session_id: "old" }), true);
  assert.equal(denied("app.js", { session_id: "fresh" }), false);
});

test("session start announces where a brief stands", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.writeFileSync(path.join(root, "project", "briefs", "a.md"), "");
  fs.writeFileSync(path.join(root, "project", "briefs", "b.md"), "");
  fs.writeFileSync(
    path.join(root, "project", "status.md"),
    "## Open briefs\n- [ ] [Shelves](briefs/a.md): phase 1 done, phase 2 next\n- [ ] [Tags](briefs/b.md)\n",
  );
  const out = start();
  assert.match(out.systemMessage, /2 open brief\(s\): Shelves \(phase 1 done, phase 2 next\), Tags$/m);
  assert.match(out.hookSpecificOutput.additionalContext, /- Shelves \(phase 1 done, phase 2 next\): project\/briefs\/a\.md/);
  assert.match(out.hookSpecificOutput.additionalContext, /- Tags: project\/briefs\/b\.md/);
});

test("session start counts the checks waiting to be tested", () => {
  fs.writeFileSync(
    path.join(root, "project", "status.md"),
    "# Status\n\n## Waiting to be tested\n- [Filter](briefs/a.md): offline on a phone\n- [Filter](briefs/a.md): with the real key\n\n## Open briefs\nNone.\n",
  );
  const out = start();
  assert.match(out.systemMessage, /2 check\(s\) waiting to be tested/);
  assert.match(out.hookSpecificOutput.additionalContext, /2 check\(s\) of accepted work/);
  assert.doesNotMatch(out.systemMessage, /open brief/);

  fs.writeFileSync(path.join(root, "project", "status.md"), "# Status\n\n## Waiting to be tested\nNone.\n");
  assert.doesNotMatch(JSON.stringify(start()), /waiting to be tested/);
});

test("session start announces open questions next to open briefs", () => {
  fs.mkdirSync(path.join(root, "project", "briefs"));
  fs.mkdirSync(path.join(root, "docs", "questions"), { recursive: true });
  fs.writeFileSync(path.join(root, "project", "briefs", "a.md"), "");
  fs.writeFileSync(path.join(root, "docs", "questions", "q.md"), "");
  fs.writeFileSync(
    path.join(root, "project", "status.md"),
    "## Open briefs\n- [ ] [Filter](briefs/a.md)\n\n## Open questions\n- [ ] [Trash limit](../docs/questions/q.md)\n- [x] [Answered](../docs/questions/q.md)\n" +
      "- [ ] [Outside](../../docs/questions/o.md)\n- [ ] [Above](../../../project/briefs/x.md)\n",
  );
  const out = start();
  assert.match(out.systemMessage, /1 open brief\(s\): Filter$/m);
  assert.match(out.systemMessage, /1 open question\(s\): Trash limit$/m);
  assert.match(out.hookSpecificOutput.additionalContext, /- Trash limit: docs\/questions\/q\.md/);
  assert.match(out.hookSpecificOutput.additionalContext, /- Filter: project\/briefs\/a\.md/);
  assert.match(start("compact").hookSpecificOutput.additionalContext, /Trash limit/);
});

test("after the button, the next message brings the new role's instructions once", () => {
  const file = path.join(data, "roles", "s1");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "idea new");
  assert.equal(denied("src/app.js"), true);
  const out = JSON.parse(say("add a filter"));
  assert.match(out.hookSpecificOutput.additionalContext, /with the button above the prompt/);
  assert.match(out.hookSpecificOutput.additionalContext, /You are now the idea agent/);
  assert.equal(say("and sorting"), "");
  assert.equal(denied("src/app.js"), true);
});

test("Claude cannot change the role by writing the role file", () => {
  setRole("build");
  const file = path.join(data, "roles", "s1");
  assert.equal(denied(file), true);
  assert.equal(shellDenied(`echo idea > "${file}"`), true);
  assert.equal(shellDenied(`rm -rf "${path.dirname(file)}"`), true);
});

test("both roles may write wiki pages", () => {
  assert.equal(denied("project/wiki/search.md"), false);
  assert.equal(shellDenied("mkdir -p project/wiki && echo x > project/wiki/search.md"), false);
  assert.equal(shellDenied("mkdir -p project/briefs"), true);
  assert.equal(denied("project/wikipedia.md"), true);
  setRole("idea");
  assert.equal(denied("project/wiki/search.md"), false);
});

test("a new session gets the list of wiki pages, also after compaction", () => {
  const wiki = path.join(root, "project", "wiki");
  assert.doesNotMatch(start().hookSpecificOutput.additionalContext, /Wiki pages/);
  fs.mkdirSync(wiki);
  fs.writeFileSync(path.join(wiki, "search.md"), "# Arama\n\n- text\n");
  fs.writeFileSync(path.join(wiki, "adding.md"), "no title");
  for (const source of ["startup", "compact"]) {
    const out = start(source);
    assert.match(out.hookSpecificOutput.additionalContext, /today:\n- adding: project\/wiki\/adding\.md\n- Arama: project\/wiki\/search\.md/);
    assert.equal(out.systemMessage, undefined);
  }
});

const COMMIT = "git commit -q -F - <<'E'\nfeat: x\n\nBrief: 2026-12-14-search\nE";
function reminded(command, session_id = "s1") {
  const r = run("wiki-reminder.js", { tool_name: "Bash", tool_input: { command }, session_id });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout !== "";
}
const stage = (file, text = "x") => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
  git("add", file);
};

test("a commit that forgets the wiki is stopped once", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  stage("src/a.js");
  assert.equal(reminded("git status"), false);
  assert.equal(reminded("git commit -m 'fix: no brief'"), false);
  assert.equal(reminded(COMMIT), true);
  assert.equal(reminded(COMMIT), false);
  assert.equal(reminded(COMMIT, "s2"), true);
  assert.equal(reminded(COMMIT.replace("12-14-search", "12-15-other")), true);
});

test("a commit with a wiki page or without code is left alone", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  stage("docs/plans/a.md");
  stage("CLAUDE.md");
  assert.equal(reminded(COMMIT), false);
  stage("src/a.js");
  stage("project/wiki/search.md");
  assert.equal(reminded(COMMIT), false);
});

test("a project in a subfolder of the repository gets the same reminder", () => {
  const top = path.dirname(root);
  const inTop = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: top, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  inTop("init", "-q", "-b", "main");
  inTop("add", "app");
  inTop("commit", "-qm", "chore: start");
  fs.mkdirSync(path.join(top, "other"));
  fs.writeFileSync(path.join(top, "other", "x.js"), "x");
  inTop("add", "other");
  stage("project/wiki/search.md");
  stage("src/a.js");
  assert.equal(reminded(COMMIT), false);
  // A commit that names its file, run from a folder inside the project.
  fs.writeFileSync(path.join(root, "src", "a.js"), "y");
  const r = run("wiki-reminder.js", { tool_name: "Bash", tool_input: { command: COMMIT.replace(" -F -", " -F - -- a.js") }, cwd: path.join(root, "src") });
  assert.equal(r.stdout, "");
  // Only the project's own files are uncommitted ones; other/x.js is outside it.
  assert.doesNotMatch(start().hookSpecificOutput.additionalContext, /other\/x\.js/);
});

test("files that the command itself adds count too", () => {
  git("init", "-q", "-b", "main");
  commit("project/status.md", "chore: start");
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src", "a.js"), "x");
  assert.equal(reminded(COMMIT), false);
  assert.equal(reminded(`git add . && ${COMMIT}`), true);
  assert.equal(reminded("git add . && git commit -m 'feat: y' -m 'Brief: 2026-12-14-two'"), true);
});

test("no wiki reminder when project/ is kept out of git or the layout is missing", () => {
  git("init", "-q", "-b", "main");
  fs.writeFileSync(path.join(root, ".gitignore"), "project/\n");
  stage("src/a.js");
  assert.equal(reminded(COMMIT), false);
  fs.rmSync(path.join(root, ".gitignore"));
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(reminded(COMMIT), false);
});

test("a new session hears what was left unfinished", () => {
  const text = "# Status\n\n## In progress\n- Search (idea): notes too.\n  Next: brief.\n\n## Open briefs\nNone.\n";
  status(text.replaceAll("\n", "\r\n"));
  const out = start("clear");
  assert.match(out.systemMessage, /unfinished work was saved/);
  assert.match(out.hookSpecificOutput.additionalContext, /is committed:\n- Search \(idea\): notes too\.\n  Next: brief\.(\n\n|$)/);
  assert.doesNotMatch(start("compact").hookSpecificOutput.additionalContext, /Left unfinished/);
  status("# Status\n\n## Open briefs\nNone.\n\n## In progress\n- Last\n");
  assert.match(start("clear").hookSpecificOutput.additionalContext, /is committed:\n- Last/);
  status("# Status\n\n## In progress\n");
  assert.doesNotMatch(start("clear").hookSpecificOutput.additionalContext, /Left unfinished/);
});

test("a new session hears about uncommitted files, a resumed one does not", () => {
  git("init", "-q", "-b", "main");
  commit("src/a.js", "chore: start");
  assert.doesNotMatch(start("clear").hookSpecificOutput.additionalContext, /Uncommitted/);
  fs.appendFileSync(path.join(root, "src", "a.js"), "y");
  fs.writeFileSync(path.join(root, "src", "ölçü.js"), "x");
  const context = start("clear").hookSpecificOutput.additionalContext;
  assert.match(context, /belong to:\n- src\/a\.js\n- src\/ölçü\.js/);
  assert.doesNotMatch(start("resume").hookSpecificOutput.additionalContext, /Uncommitted/);
});

function saveRole(role) {
  fs.mkdirSync(path.join(data, "saved"), { recursive: true });
  fs.writeFileSync(path.join(data, "saved", encodeURIComponent(root).slice(-200)), role);
}
const UNFINISHED = "# Status\n\n## In progress\n- Rating (idea)\n";
const openSession = (session_id, source = "startup") => {
  const r = run("session-start.js", { session_id, source });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};

test("the first new session after saving goes on in the saved role, the next one is build again", () => {
  status(UNFINISHED);
  saveRole("idea");
  openSession("s1", "resume");
  openSession("s1", "compact");
  assert.equal(denied("src/app.js"), false);
  assert.match(openSession("s2").hookSpecificOutput.additionalContext, /starts in the idea role/);
  assert.equal(denied("src/app.js", { session_id: "s2" }), true);
  openSession("s3");
  assert.equal(denied("src/app.js", { session_id: "s3" }), false);
});

test("a saved role is dropped once nothing is unfinished", () => {
  status("# Status\n");
  saveRole("idea");
  openSession("s2");
  assert.equal(denied("src/app.js", { session_id: "s2" }), false);
  status(UNFINISHED);
  openSession("s3");
  assert.equal(denied("src/app.js", { session_id: "s3" }), false);
});

test("work saved as build goes on as build", () => {
  status(UNFINISHED);
  saveRole("build");
  assert.doesNotMatch(openSession("s2").hookSpecificOutput.additionalContext, /starts in the idea role/);
  assert.equal(denied("src/app.js", { session_id: "s2" }), false);
});

function answer(text, extra = {}) {
  const r = run("role-from-answer.js", { tool_name: "AskUserQuestion", tool_response: { answers: { "How shall we go on?": text } }, ...extra });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout === "" ? null : JSON.parse(r.stdout);
}

test("Claude delivers the Idea dialog separately from Build acceptance and handover", () => {
  const role = JSON.parse(say("idea: edit a task")).hookSpecificOutput.additionalContext;
  const instructions = fs.readFileSync(/`([^`]+summary\.md)`/.exec(role)[1], "utf8");
  assert.match(instructions, /AskUserQuestion/);
  const question = "Write the edit task brief?";
  const labels = ["Write and commit the brief", "Write the brief only", "Keep editing"];
  assert.ok(instructions.includes(labels.map(label => "`" + label + "`").join(", ")));
  const options = labels.map(label => ({ label }));
  for (const { label } of options) {
    assert.ok(instructions.includes(label));
    assert.equal(answer(label, {
      tool_use_id: "idea-summary", tool_input: { questions: [{ question, options }] },
      tool_response: { answers: { [question]: label } },
    }), null);
    assert.equal(denied("todo.js"), true);
  }
});

test("Claude keeps the current role when multiple switch answers arrive together", () => {
  const batch = answers => answer("", { tool_response: { answers } });
  assert.equal(batch({ first: "Switch to idea", second: "Switch to build" }), null);
  assert.equal(batch({ first: "Switch to idea", second: "Switch to idea" }), null);
  assert.equal(denied("app.js"), false);
  assert.ok(batch({ first: "Approved", second: "Switch to idea" }));
  assert.equal(denied("app.js"), true);
});

test("picking the switch in a question changes the role and brings its instructions", () => {
  const toIdea = answer("Switch to idea");
  assert.match(toIdea.hookSpecificOutput.additionalContext, /You are now the idea agent/);
  assert.equal(denied("src/app.js"), true);
  assert.equal(answer("Switch to idea"), null);
  for (const label of ["Switch to build (yes, continue)", "Switch to build ()", "Switch to build (Recommended) later", ["Switch to build"]]) {
    assert.equal(answer(label), null);
  }
  assert.equal(denied("src/app.js"), true);
  assert.match(answer("Switch to build (Recommended)").hookSpecificOutput.additionalContext, /You are the build agent/);
  assert.equal(denied("src/app.js"), false);
  assert.ok(answer("Switch to idea (Önerim)"));
});

test("other answers leave the role alone", () => {
  for (const text of ["Build a simple version", "Do not switch to idea", "Switch to idea later", ""]) assert.equal(answer(text), null);
  assert.equal(answer("", { tool_response: "dismissed" }), null);
  assert.equal(denied("src/app.js"), false);
  fs.rmSync(path.join(root, "project", "status.md"));
  assert.equal(answer("Switch to idea"), null);
});

test("a Claude handover keeps the original guard until the user switches here", () => {
  for (const [target, file] of [["idea", "project/decisions/001-lists.md"], ["build", "todo.js"]]) {
    assert.equal(denied(file), true);
    assert.equal(answer("Open a new session"), null);
    assert.equal(denied(file), true);
    const session_id = "other-" + target;
    const other = run("role-from-prompt.js", { session_id, prompt: target + ": continue" });
    assert.equal(other.status, 0, other.stderr);
    assert.equal(denied(file, { session_id }), false);
    assert.equal(denied(file), true);
    assert.ok(answer("Switch to " + target));
    assert.equal(denied(file), false);
  }
});

test("malformed links warn without losing the role, open work or later checks", () => {
  status("## Open briefs\n- [ ] [Tags](briefs/tags.md)\n");
  fs.mkdirSync(path.join(root, "docs", "plans"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "plans", "100%.md"), "");
  fs.writeFileSync(path.join(root, "docs", "plans", "plan.md"),
    "[bad](100%.md) [encoded](100%25.md) [missing](later.md)");
  const out = start();
  assert.match(out.systemMessage, /docs\/plans\/plan.md has a malformed link: 100%\.md/);
  assert.doesNotMatch(out.systemMessage, /100%25/);
  assert.match(out.systemMessage, /missing file: later.md/);
  assert.match(out.hookSpecificOutput.additionalContext, /You are the build agent/);
  assert.match(out.hookSpecificOutput.additionalContext, /Tags: project\/briefs\/tags.md/);
});

test("Git previews leave both the working file and the index untouched", () => {
  git("init", "-q");
  commit("project/briefs/sample.md", "docs: sample");
  const file = path.join(root, "project", "briefs", "sample.md");
  const original = fs.readFileSync(file);
  fs.appendFileSync(file, "change\n");
  const diff = spawnSync("git", ["diff"], { cwd: root });
  assert.equal(diff.status, 0);
  fs.writeFileSync(file, original);
  fs.writeFileSync(path.join(root, "sample.patch"), diff.stdout);
  const index = path.join(root, ".git", "index");
  const before = fs.readFileSync(index);
  for (const flags of ["--apply", "--stat --apply", "--index --apply", "--build-fake-ancestor=extra"]) {
    assert.equal(shellDenied("git apply " + flags + " sample.patch"), true, flags);
    assert.deepEqual(fs.readFileSync(file), original);
    assert.deepEqual(fs.readFileSync(index), before);
    assert.equal(fs.existsSync(path.join(root, "extra")), false);
  }
  setRole("idea");
  assert.equal(shellDenied("git apply sample.patch"), false);
  assert.deepEqual(fs.readFileSync(file), original);
  assert.deepEqual(fs.readFileSync(index), before);
});

test("a failed Git inspection blocks while an empty successful inspection allows", () => {
  git("init", "-q");
  commit("project/status.md", "docs: status");
  assert.equal(shellDenied("git stash"), false);
  assert.equal(shellDenied("git reset --hard missing-revision"), true);
  assert.equal(shellDenied("git stash pop"), true);
  assert.equal(shellDenied("git apply missing.patch"), true);
  fs.writeFileSync(path.join(root, "project", "note.md"), "draft");
  assert.equal(shellDenied("git clean -qfd"), true);
  assert.equal(shellDenied("git clean --no-dry-run -fd"), true);
  assert.equal(fs.readFileSync(path.join(root, "project", "note.md"), "utf8"), "draft");
});

test("Claude's build pause shows the draft path and clears the prompt warning on reply", () => {
  const call = { tool_name: "Bash", tool_use_id: "wait", tool_input: { command: "sleep 20" } };
  const marker = path.join(data, "roles", "paused-fe10cf2b755008ff185213842d28f7c124fac19f5c2e08ff978db6f42a71198e");
  const draft = path.join(root, "project", "briefs", "guard-test.md");
  fs.mkdirSync(path.dirname(draft));
  fs.writeFileSync(draft, "original");
  const pre = run("guard-area.js", { ...call, hook_event_name: "PreToolUse" });
  assert.equal(pre.status, 0, pre.stderr);
  fs.appendFileSync(draft, " user edit");
  const post = run("guard-area.js", { ...call, hook_event_name: "PostToolUse" });
  assert.equal(post.status, 0, post.stderr);
  const result = JSON.parse(post.stdout);
  assert.equal(result.continue, false);
  const notice = fs.readFileSync(marker, "utf8").split("\n")[0];
  assert.equal(result.systemMessage, "double-agent: " + notice);
  assert.match(notice, /Session paused.*guard-test\.md.*Nothing was undone/);
  assert.doesNotMatch(notice, /original|user edit|tool calls/);
  say("Keep my edits.");
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.readFileSync(draft, "utf8"), "original user edit");
});

test("Claude reports a protected change even after a failed command and leaves the file alone", () => {
  setRole("idea");
  const input = { tool_name: "Bash", tool_use_id: "sample", tool_input: { command: "npm test" } };
  const invoke = hook_event_name => {
    const r = run("guard-area.js", { ...input, hook_event_name });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout && JSON.parse(r.stdout);
  };
  assert.equal(invoke("PreToolUse"), "");
  fs.writeFileSync(path.join(root, "project", "notes.md"), "allowed");
  assert.equal(invoke("PostToolUse"), "");
  assert.equal(invoke("PreToolUse"), "");
  const file = path.join(root, "app.js");
  fs.writeFileSync(file, "changed");
  const result = invoke("PostToolUseFailure");
  assert.equal(result.continue, false);
  assert.match(result.stopReason, /app.js/);
  assert.equal(result.systemMessage, result.stopReason);
  assert.match(result.systemMessage, /Session paused.*app\.js.*Review the changes/);
  assert.doesNotMatch(result.systemMessage, /tool calls|final reply|role switch/);
  const retry = run("guard-area.js", { ...input, tool_input: { command: "touch app.js" } });
  const deniedReason = JSON.parse(retry.stdout).hookSpecificOutput.permissionDecisionReason;
  assert.equal(deniedReason.split("\n")[0], result.stopReason);
  assert.match(deniedReason, /no more tool calls, including reads/);
  say("<task-notification>Review complete</task-notification>");
  assert.equal(shellDenied("cat project/status.md"), true);
  say("I will review it.");
  assert.equal(shellDenied("cat project/status.md"), false);
  assert.equal(fs.readFileSync(file, "utf8"), "changed");
});

test("staging and committing an existing file do not count as edits to it", () => {
  git("init", "-q");
  commit("project/status.md", "docs: status");
  status("existing edits\n");
  fs.writeFileSync(path.join(root, "project", "draft.md"), "preserve me");
  const call = { tool_name: "Bash", tool_use_id: "staging", tool_input: { command: "git add project/status.md" } };
  for (const hook_event_name of ["PreToolUse", "PostToolUse"]) {
    if (hook_event_name === "PostToolUse") {
      git("add", "project/status.md");
      git("commit", "-qm", "docs: update status");
    }
    const r = run("guard-area.js", { ...call, hook_event_name });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "");
  }
});

test("idea reports both sides of a rename while ignoring Git output and existing edits", () => {
  git("init", "-q");
  commit("app.js", "feat: start");
  setRole("idea");
  fs.writeFileSync(path.join(root, ".gitignore"), "output.log\n");
  fs.writeFileSync(path.join(root, "app.js"), "unfinished");
  const call = { tool_name: "Bash", tool_use_id: "rename", tool_input: { command: "npm test" } };
  const invoke = hook_event_name => {
    const result = run("guard-area.js", { ...call, hook_event_name });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout && JSON.parse(result.stdout);
  };
  assert.equal(invoke("PreToolUse"), "");
  fs.writeFileSync(path.join(root, "output.log"), "test output");
  assert.equal(invoke("PostToolUse"), "");
  assert.equal(invoke("PreToolUse"), "");
  fs.renameSync(path.join(root, "app.js"), path.join(root, "new.js"));
  const result = invoke("PostToolUse");
  assert.equal(result.continue, false);
  assert.match(result.stopReason, /app\.js/);
  assert.match(result.stopReason, /new\.js/);
  assert.equal(result.systemMessage, result.stopReason);
  assert.doesNotMatch(result.systemMessage, /unfinished/);
  assert.equal(fs.readFileSync(path.join(root, "new.js"), "utf8"), "unfinished");
});

test("stash --all includes ignored drafts in the preview", () => {
  git("init", "-q");
  commit("project/status.md", "docs: status");
  fs.writeFileSync(path.join(root, ".gitignore"), "project/draft.md\n");
  fs.writeFileSync(path.join(root, "project", "draft.md"), "draft");
  assert.equal(shellDenied("git stash -u"), false);
  assert.equal(shellDenied("git stash --all"), true);
});

test("Claude explains diagnostics in the current role but accepts ordinary role requests", () => {
  say("idea: review");
  for (const line of ["build: error TS2304: missing name", "build: error ts2304", "build: Warn cS0103", "Build: [ERROR] failed", "build: app.ts(2,3): error TS1101", "build: src/a.c:1:2: warning: unused"]) {
    const notice = JSON.parse(say(line));
    assert.equal(notice.systemMessage, undefined);
    assert.match(notice.hookSpecificOutput.additionalContext, /diagnostic.*Stay in the idea role/);
    assert.match(notice.hookSpecificOutput.additionalContext, /Explain the error or warning/);
  }
  assert.equal(denied("app.js"), true);
  assert.match(say("build: fix TS2304"), /switched to the build agent/);
  assert.match(say("idea: warning: unexpected token"), /Stay in the build role/);
  assert.match(say("idea: error CS0103 in Program.cs"), /Stay in the build role/);
  assert.equal(denied("app.js"), false);
  // Words that merely look like log levels still switch.
  assert.match(say("idea: debug v2 endpoint"), /switched to the idea agent/);
  assert.match(say("build: trace http2 timeouts"), /switched to the build agent/);
  assert.match(say("idea: info page1 layout"), /switched to the idea agent/);
  assert.match(say("build: error handling for v2"), /switched to the build agent/);
});

test("the row above the prompt repeats the rules of core word for word", () => {
  const { ROLE_RECORD, savedName } = require("../core/role-store.js");
  const { OPEN_ITEM } = require("../core/status.js");
  const source = fs.readFileSync(path.join(hooks, "register.tsx"), "utf8");
  const body = String(savedName).split("=>")[1].trim();
  for (const ending of ["\n", "\r\n"]) {
    const mod = source.replace(/\r?\n/g, ending);
    const lines = mod.split(/\r?\n/);
    assert.ok(mod.includes(`/${ROLE_RECORD.source}/${ROLE_RECORD.flags}.test(role)`), "ROLE_RECORD from core/role-store.js");
    assert.ok(lines.includes(`const OPEN_ITEM = /${OPEN_ITEM.source}/${OPEN_ITEM.flags}`), "OPEN_ITEM from core/status.js");
    assert.ok(lines.includes(`const savedName = (projectDir: string) => ${body}`), "savedName from core/role-store.js");
  }
});

test("Claude keeps a brief unchecked until accepted and consumes acceptance on closure", () => {
  const row = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  const title = "## Open briefs\n";
  status(title + row + "\n");
  const edit = { tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" } };
  const blocked = () => denied("project/status.md", edit);
  say("commit it");
  assert.equal(blocked(), true);
  assert.equal(denied("project/status.md", { tool_name: "Write", tool_input: { file_path: "project/status.md", content: title + row } }), false);
  assert.equal(denied("project/status.md", { tool_name: "Write", tool_input: { file_path: "project/status.md", content: title + "## Done\n" + row } }), true);
  assert.match(say("I tested it, it works."), /counts\.md/);
  const call = { ...edit, tool_use_id: "close" };
  assert.equal(run("guard-area.js", { ...call, hook_event_name: "PreToolUse" }).stdout, "");
  status(title);
  assert.equal(run("guard-area.js", { ...call, hook_event_name: "PostToolUse" }).stdout, "");
  status(title + row);
  assert.equal(blocked(), true);
});

test("Claude checks the actual pending title and selection before closing a brief", () => {
  const one = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  const two = "- [ ] [Tags](briefs/tags.md)";
  const options = ["Accept and close brief", "Keep editing"].map(label => ({ label }));
  const question = "Counts — accept this work?";
  const ask = (label, id, title = question) => answer("", {
    tool_use_id: id,
    tool_input: { questions: [{ question: title, options }] },
    tool_response: { answers: { [title]: label } },
  });
  const close = row => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  status("## Open briefs\n" + one + "\n" + two);
  say("Looks great!");
  assert.equal(close(one), true);
  ask(options[0].label, "mismatch", "Tags — accept this work?");
  assert.equal(close(two), true);
  ask(options[1].label, "edit");
  assert.equal(close(one), true);
  assert.match(ask(options[0].label, "accept").hookSpecificOutput.additionalContext, /accepted only/);
  assert.equal(close(one), false);
  assert.equal(close(two), true);
  ask(options[1].label, "changed");
  assert.equal(close(one), true);
});

test("Claude blocks the handover offer before the requested brief commit", () => {
  const config = JSON.parse(fs.readFileSync(path.join(hooks, "hooks.json"), "utf8"));
  assert.ok(config.hooks.PreToolUse.some(h => h.matcher.includes("AskUserQuestion") && h.hooks[0].args[0].endsWith("/guard-area.js")));
  git("init", "-q");
  setRole("idea");
  const question = "Write Counts?";
  const options = ["Write and commit the brief", "Write the brief only", "Keep editing"].map(label => ({ label }));
  answer(options[0].label, {
    tool_use_id: "commit", tool_input: { questions: [{ question, options }] },
    tool_response: { answers: { [question]: options[0].label } },
  });
  status("## Open briefs\n- [ ] [Counts](briefs/counts.md)\n");
  const ask = () => run("guard-area.js", {
    tool_name: "AskUserQuestion", hook_event_name: "PreToolUse", tool_use_id: "build",
    tool_input: { questions: [{ question: "Next?", options: [{ label: "Switch to build" }, { label: "New session" }] }] },
  });
  const blocked = JSON.parse(ask().stdout).hookSpecificOutput;
  assert.equal(blocked.permissionDecision, "deny");
  assert.match(blocked.permissionDecisionReason, /Stay in Idea/);
  commit("project/briefs/counts.md", "brief");
  const ready = ask();
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(ready.stdout, "");
});

test("localized headings and malformed rows match the Claude status row", () => {
  const status = '## Açık işler\r\n- [ ] [Search](./briefs/search.md)\r\n- [x] [Done](briefs/old.md)\r\n- [ ] [Broken](briefs/b.md\r\n## Sorular\r\n- [ ] [Limit](../docs/questions/limit.md)\r\n';
  fs.writeFileSync(path.join(root, "project/status.md"), status);
  const { systemMessage } = start();
  assert.match(systemMessage, /1 open brief\(s\): Search/);
  assert.match(systemMessage, /1 open question\(s\): Limit/);
  assert.doesNotMatch(systemMessage, /Done|Broken/);
});

test("Claude completion dialog distinguishes deferral from editing and acceptance", () => {
  const row = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  status("## Open briefs\n" + row);
  const question = "Counts is ready. How should we proceed?";
  const options = ["Accept and close brief", "Keep editing", "I'll test later"].map(label => ({ label }));
  const ask = (index, id, labels = options) => answer("", {
    tool_use_id: id,
    tool_input: { questions: [{ question, options: labels }] },
    tool_response: { answers: { [question]: options[index].label } },
  });
  const blocked = () => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  ask(0, "incomplete", options.slice(0, 2));
  assert.equal(blocked(), true);
  assert.match(ask(1, "edit").hookSpecificOutput.additionalContext, /Ask what needs to change/);
  assert.equal(blocked(), true);
  assert.match(ask(0, "accept").hookSpecificOutput.additionalContext, /accepted only/);
  assert.equal(blocked(), false);
  assert.match(ask(2, "later").hookSpecificOutput.additionalContext, /Stop without asking again or committing/);
  assert.equal(blocked(), true);
});

test("Claude Commit changes keeps the prior scope before any inspection", () => {
  const shortcut = "Commit the working tree changes with a sensible message.";
  for (const role of ["build", "idea"]) {
    setRole(role);
    const context = JSON.parse(say(shortcut)).hookSpecificOutput.additionalContext;
    assert.match(context, /last explicit commit scope/);
    assert.match(context, /ask which files to include before staging/);
    assert.match(context, /first commit/);
    assert.ok(context.includes(path.posix.join("skills", role, role === "build" ? "commit.md" : "write.md")));
    assert.equal(say("Explain the button: " + shortcut), "");
  }
});

test("Claude can inspect a first commit with find and ls without allowing writes", () => {
  const inspect = "cat CLAUDE.md; git status --short -uall; git config user.email; git remote -v; " +
    "cat .gitignore project/status.md; find .agents -exec ls -ld {} +; " +
    "grep -rnIE 'token|secret' .agents project CLAUDE.md tasks.js tasks.test.js | cut -c1-200 | head -40";
  const blocked = command => denied(null, { tool_name: "Bash", tool_input: { command } });
  assert.equal(blocked(inspect), false);
  assert.equal(blocked(inspect.replace("ls -ld", "touch")), true);
});

test("both roles receive brief order and notes without loading deferred ideas at startup", () => {
  const project = path.join(root, "project");
  fs.mkdirSync(path.join(project, "briefs"));
  for (const file of ["tags", "search", "archive"]) {
    fs.writeFileSync(path.join(project, "briefs", file + ".md"), "# " + file);
  }
  fs.writeFileSync(path.join(project, "ideas.md"), "- Voice notes for later\n");
  const rows = [
    "- [ ] [Tags](briefs/tags.md): awaiting user acceptance",
    "- [ ] [Search](briefs/search.md): phase 2 next",
    "- [ ] [Archive](briefs/archive.md)",
  ];
  for (const role of ["idea", "build"]) {
    setRole(role);
    for (const order of [rows, [rows[2], rows[0], rows[1]]]) {
      status("## Open briefs\n" + order.join("\n") + "\n");
      const out = start();
      const context = out.hookSpecificOutput.additionalContext;
      assert.doesNotMatch(JSON.stringify(out), /Voice notes for later/);
      const lines = context.split("Open briefs:\n")[1].split("\n").slice(0, 3);
      assert.deepEqual(lines, order.map(row => {
        const [, title, file, note] = row.match(/\[([^\]]+)\]\(([^)]+)\)(?:: (.+))?$/);
        return "- " + title + (note ? " (" + note + ")" : "") + ": project/" + file;
      }));
    }
  }
});

test("Claude review leaves Build active, revokes an old grant and requires a unique pending brief", () => {
  const row = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  status("## Open briefs\n" + row);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  const question = "Counts is ready. How should we proceed?";
  const options = ["Accept and close brief", "Keep editing", "I'll test later", "Ask Idea to review"].map(label => ({ label }));
  const ask = (index, id, labels = options) => answer("", {
    tool_use_id: id,
    tool_input: { questions: [{ question, options: labels }] },
    tool_response: { answers: { [question]: options[index].label } },
  });
  const blocked = () => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  assert.equal(ask(3, "wrong", options.slice(1)), null);
  assert.match(ask(0, "close").hookSpecificOutput.additionalContext, /accepted only/);
  assert.equal(blocked(), false);
  const context = ask(3, "review").hookSpecificOutput.additionalContext;
  assert.match(context, /Idea review requested for "project\/briefs\/counts.md"/);
  assert.match(context, /Stay in Build/);
  assert.equal(blocked(), true);
  assert.equal(denied("src/app.js"), false);
  assert.equal(ask(3, "review"), null);
  status("## Open briefs\n" + row + "\n" + row.replace("counts.md", "other.md"));
  assert.match(ask(3, "duplicate").hookSpecificOutput.additionalContext, /which pending brief/);
  assert.equal(blocked(), true);
});

test("Claude can request an Idea review after a warning without relaxing acceptance", () => {
  const row = "- [ ] [Tags on notes](briefs/tags.md): awaiting user acceptance";
  const other = "- [ ] [Search notes](briefs/search.md): awaiting user acceptance";
  status("## Open briefs\n" + row + "\n" + other);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/tags.md"), "# Tags on notes");
  const question = "Tags on notes, status.md'de kabul bekliyor görünüyor, ama kodu bu dalda yok. Nasıl devam edelim?";
  const options = ["Kabul et ve brief’i kapat", "Düzenlemeye devam et", "Daha sonra deneyeceğim", "Idea incelesin"].map(label => ({ label }));
  const ask = (id, title = question, index = 3, labels = options) => answer("", {
    tool_use_id: id,
    tool_input: { questions: [{ question: title, options: labels }] },
    tool_response: { answers: { [title]: options[index].label } },
  });
  const blocked = () => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  assert.equal(ask("close", question, 0), null);
  assert.equal(blocked(), true);
  assert.equal(ask("partial", question, 3, options.slice(1)), null);
  const context = ask("review")?.hookSpecificOutput.additionalContext;
  assert.match(context, /Idea review requested for "project\/briefs\/tags.md"/);
  assert.equal(blocked(), true);
  assert.equal(ask("review"), null);
  for (const title of ["Tags on notes export, devam mı?", "Tags on notes, Search notes ile birlikte incelensin mi?", "Başka bir iş?"]) {
    assert.doesNotMatch(ask(title, title)?.hookSpecificOutput.additionalContext ?? "", /Idea review requested/);
  }
  status("## Open briefs\n" + row.replace(": awaiting user acceptance", ""));
  assert.doesNotMatch(ask("not-pending")?.hookSpecificOutput.additionalContext ?? "", /Idea review requested/);
});

test("Claude keeps the review across a background hand-back and switches only after the user's choice", () => {
  const row = "- [ ] [Search notes](briefs/search.md): awaiting user acceptance";
  status("## Open briefs\n- [ ] [Tags](briefs/tags.md): awaiting user acceptance\n" + row);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/search.md"), "# Search notes");
  const question = "Search notes — Idea incelemesi bitti. Nasıl devam edelim?";
  const labels = ["Eksikleri düzelt", "Kararları netleştir", "Şimdilik bekle"];
  const clarify = id => answer("", {
    tool_use_id: id,
    tool_input: { questions: [{ question, options: labels.map(label => ({ label })) }] },
    tool_response: { answers: { [question]: labels[1] } },
  }).hookSpecificOutput.additionalContext;
  const blocked = () => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  const request = "Idea incelesin: Search notes";
  assert.match(say(request), /Idea review requested/);
  say("Let's discuss something else");
  assert.match(clarify("stale"), /Cannot verify/);
  say("I accept: Search notes");
  assert.equal(blocked(), false);
  say("<task-notification>Review complete</task-notification>");
  assert.equal(blocked(), true);
  assert.match(say(request), /Idea review requested/);
  assert.equal(run("role-from-prompt.js", { isMeta: true, prompt: "Kararları netleştir" }).stdout, "");
  say("<system-reminder>\n<tools-used-before-summary>Bash</tools-used-before-summary>\n</system-reminder>");
  say('Another Claude session sent a message:\n<agent-message from="agent1">\n[Subagent hand-back] Kararları netleştir\n</agent-message>');
  assert.equal(denied("src/app.js"), false);
  assert.equal(blocked(), true);
  assert.match(clarify("follow-up"), /Switched to Idea for "project\/briefs\/search.md"/);
  assert.equal(denied("src/app.js"), true);
  assert.equal(denied("src/app.js", { session_id: "other" }), false);
});

test("Claude review choices require the reviewed title and never accept a brief", () => {
  const row = "- [ ] [Counts](briefs/counts.md): awaiting user acceptance";
  status("## Open briefs\n" + row);
  fs.mkdirSync(path.join(root, "project/briefs"));
  fs.writeFileSync(path.join(root, "project/briefs/counts.md"), "# Counts");
  const labels = ["Fix the gaps", "Clarify decisions", "Wait for now"];
  const pick = (index, id, title = "Counts", options = labels) => {
    const question = title + " — Idea review complete. What next?";
    return answer("", {
      tool_use_id: id,
      tool_input: { questions: [{ question, options: options.map(label => ({ label })) }] },
      tool_response: { answers: { [question]: labels[index] } },
    })?.hookSpecificOutput.additionalContext;
  };
  const blocked = () => denied("project/status.md", {
    tool_name: "Edit", tool_input: { file_path: "project/status.md", old_string: row, new_string: "" },
  });
  assert.match(pick(1, "unrelated"), /Cannot verify/);
  say("Ask Idea to review");
  assert.match(pick(1, "wrong", "Count"), /Cannot verify/);
  say("Ask Idea to review");
  assert.match(pick(2, "wait"), /Stop without editing/);
  assert.equal(blocked(), true);
  assert.match(pick(1, "late"), /Cannot verify/);
  say("Ask Idea to review");
  assert.match(pick(0, "fix"), /only confirmed gaps.*usual acceptance dialog/);
  assert.equal(pick(0, "fix"), undefined);
  assert.equal(blocked(), true);
  assert.equal(denied("src/app.js"), false);
  const question = "Counts is ready. How should we proceed?";
  const options = ["Accept and close brief", "Keep editing", "I'll test later", "Ask Idea to review"];
  const review = answer("", {
    tool_use_id: "review",
    tool_input: { questions: [{ question, options: options.map(label => ({ label })) }] },
    tool_response: { answers: { [question]: options[3] } },
  });
  assert.match(review.hookSpecificOutput.additionalContext, /Fix the gaps/);
  assert.equal(pick(1, "partial", "Counts", labels.slice(0, 2)), undefined);
  assert.equal(denied("src/app.js"), false);
  assert.match(pick(1, "clarify"), /You are now the idea agent/);
  assert.equal(denied("src/app.js"), true);
});

test("a role changed by a tool is put back and pauses the session", () => {
  const record = path.join(data, "roles", "s1");
  for (const [before, change, readable] of [
    ["idea", () => fs.writeFileSync(record, "build"), "build"],
    ["idea", () => fs.writeFileSync(record, "build new"), "build"],
    ["idea", () => fs.rmSync(record), "build"],
    ["idea", () => fs.writeFileSync(record, "admin"), "an invalid value"],
    ["build", () => fs.writeFileSync(record, "idea"), "idea"],
  ]) {
    setRole(before);
    const call = { tool_name: "Bash", tool_use_id: "forge", tool_input: { command: "node update.js" } };
    assert.equal(run("guard-area.js", { ...call, hook_event_name: "PreToolUse" }).stdout, "");
    change();
    const post = run("guard-area.js", { ...call, hook_event_name: "PostToolUse" });
    assert.equal(post.status, 0, post.stderr);
    const result = JSON.parse(post.stdout);
    assert.equal(result.continue, false);
    assert.match(result.systemMessage, new RegExp(`role changed from ${before} to ${readable} while a tool ran.*It is ${before} again.*No files were undone`));
    assert.equal(fs.readFileSync(record, "utf8"), before);
    assert.equal(denied("src/a.js"), true, "paused");
    say("go on");
    assert.equal(denied("src/a.js"), before === "idea");
  }
});

test("a role the user switches while a tool runs stays", () => {
  const call = { tool_name: "Bash", tool_use_id: "long", tool_input: { command: "npm test" } };
  setRole("build");
  setRole("idea");
  for (const [change, role] of [[() => say("build: fix it"), "build"], [() => setRole("idea"), "idea"]]) {
    assert.equal(run("guard-area.js", { ...call, hook_event_name: "PreToolUse" }).stdout, "");
    change();
    assert.equal(run("guard-area.js", { ...call, hook_event_name: "PostToolUse" }).stdout, "");
    assert.equal(fs.readFileSync(path.join(data, "roles", "s1"), "utf8"), role);
  }
});

test("Markdown that cannot be read does not cost a session its role", { skip: process.platform === "win32" }, () => {
  status("# Status\n\n## Open briefs\n- [ ] [Tags](briefs/tags.md)\n");
  fs.mkdirSync(path.join(root, "project/briefs"), { recursive: true });
  fs.writeFileSync(path.join(root, "project/briefs/tags.md"), "# Tags\n");
  fs.mkdirSync(path.join(root, "project/wiki/folder.md"), { recursive: true });
  fs.symlinkSync("nowhere.md", path.join(root, "project/wiki/dangling.md"));
  fs.writeFileSync(path.join(root, "project/wiki/locked.md"), "# Locked\n", { mode: 0 });
  const { additionalContext } = openSession("s1").hookSpecificOutput;
  assert.match(additionalContext, /build agent/);
  assert.match(additionalContext, /Tags: project\/briefs\/tags\.md/);
  assert.match(additionalContext, /cannot be read: project\/wiki\/dangling\.md/);
  if (process.getuid() !== 0) assert.match(additionalContext, /cannot be read: project\/wiki\/locked\.md/);
  assert.doesNotMatch(additionalContext, /folder\.md/);
});

test("a session keeps its role when the status file cannot be read", () => {
  fs.rmSync(path.join(root, "project/status.md"));
  fs.mkdirSync(path.join(root, "project/status.md"));
  setRole("idea");
  const out = openSession("s1", "resume");
  assert.match(out.hookSpecificOutput.additionalContext, /idea agent[\s\S]*could not read the state of this project/);
  assert.match(out.systemMessage, /could not read the state of this project/);
});
