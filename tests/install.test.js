// install.js: the one question, the Claude plugin, the Codex copy, the merged hooks and the project's first files.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { AGENTS_LINE, checkLayout, installBoth, installClaude, installCodex, mergeHooks, withAgentsLine, writeLayout } = require("../install.js");
const { sessionContext } = require("../core/session-context.js");
const { openItems } = require("../core/status.js");

const installer = path.join(__dirname, "..", "install.js");
let root;

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-install-")));
  spawnSync("git", ["init", "-q"], { cwd: root });
});

const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const hooks = () => JSON.parse(read(".codex/hooks.json")).hooks;

test("a fresh install copies the rules, writes the hooks and AGENTS.md", () => {
  const { written, ignored, hooksChanged } = installCodex(root);
  for (const file of ["core/guard.js", "core/commit-links.js", "core/git-calls.js", "skills/commit-scope.md", "skills/save-progress.md", "skills/save-choice.md", "skills/codex-dialogs.md", "skills/build/accept.md", "skills/build/questions.md", "skills/idea/summary.md", "core/save-progress.js", "core/brief-handover.js", "core/brief-change.js", "core/review-question.js", "core/verify-brief.js", "codex/guard.js", "codex/handover.js", "skills/handover.md", "skills/setup/SKILL.md", "skills/idea/SKILL.md", "skills/build/SKILL.md", "skills/build/plan.md", "skills/idea/delivery-review.md", "skills/idea/change-brief.md", "skills/idea/write.md"]) {
    assert.ok(fs.existsSync(path.join(root, ".codex/double-agent", file)), file);
  }
  assert.ok(!fs.existsSync(path.join(root, ".codex/double-agent/hooks")), "Claude's hooks are not copied");
  assert.deepEqual(Object.keys(hooks()), ["SessionStart", "UserPromptSubmit", "PreToolUse", "Stop", "PostToolUse"]);
  assert.match(hooks().PreToolUse[0].hooks[0].command, /\.codex\/double-agent\/codex\/guard\.js/);
  assert.doesNotMatch(read(".codex/hooks.json"), /\{\{plugin\}\}/);
  assert.equal(read("AGENTS.md"), AGENTS_LINE + "\n");
  assert.ok(written.includes(path.join(".codex", "double-agent", "codex", "guard.js")));
  assert.deepEqual(ignored, []);
  assert.equal(hooksChanged, true);
});

test("running it again replaces the copy and leaves the hooks as they are", () => {
  installCodex(root);
  const stale = path.join(root, ".codex/double-agent/core/old-rule.js");
  fs.writeFileSync(stale, "");
  const before = read(".codex/hooks.json");
  const { hooksChanged } = installCodex(root);
  assert.ok(!fs.existsSync(stale), "files the plugin no longer has are removed");
  assert.equal(read(".codex/hooks.json"), before);
  assert.equal(hooksChanged, false, "Codex does not ask to trust them again");
  assert.equal(read("AGENTS.md"), AGENTS_LINE + "\n");
});

test("upgrading adds the post check once alongside existing project hooks", () => {
  installCodex(root);
  const previous = hooks();
  const own = { hooks: [{ type: "command", command: "echo done" }] };
  previous.PostToolUse = [own];
  fs.writeFileSync(path.join(root, ".codex/hooks.json"), JSON.stringify({ hooks: previous }));
  assert.equal(installCodex(root).hooksChanged, true);
  assert.deepEqual(hooks().PreToolUse, previous.PreToolUse);
  assert.deepEqual(hooks().PostToolUse[0], own);
  assert.equal(hooks().PostToolUse.length, 2);
  assert.equal(hooks().PostToolUse[1].hooks[0].command + " || exit 2", previous.PreToolUse[0].hooks[0].command);
  assert.equal(installCodex(root).hooksChanged, false);
  for (const file of ["change-check.js", "patch-targets.js", "glob-targets.js"]) {
    assert.ok(read(".codex/double-agent/core/" + file));
  }
});

test("hooks the project already has are kept", () => {
  fs.mkdirSync(path.join(root, ".codex"));
  const own = { hooks: [{ type: "command", command: "echo mine" }] };
  fs.writeFileSync(path.join(root, ".codex/hooks.json"), JSON.stringify({ other: 1, hooks: { PreToolUse: [own], Stop: [own] } }));
  installCodex(root);
  const result = JSON.parse(read(".codex/hooks.json"));
  assert.equal(result.other, 1);
  assert.deepEqual(result.hooks.Stop[0], own);
  assert.match(result.hooks.Stop[1].hooks[0].command, /stop\.js/);
  assert.equal(result.hooks.PreToolUse.length, 2);
  assert.deepEqual(result.hooks.PreToolUse[0], own);
});

test("a broken hooks.json stops the install before anything is written", () => {
  fs.mkdirSync(path.join(root, ".codex"));
  fs.writeFileSync(path.join(root, ".codex/hooks.json"), "{ not json");
  assert.throws(() => installCodex(root), /not valid JSON/);
  assert.ok(!fs.existsSync(path.join(root, ".codex/double-agent")));
  assert.ok(!fs.existsSync(path.join(root, "AGENTS.md")));
});

test("an existing AGENTS.md gets the line at the top, once", () => {
  assert.equal(withAgentsLine("# Rules\n"), `${AGENTS_LINE}\n\n# Rules\n`);
  assert.equal(withAgentsLine(`${AGENTS_LINE}\n\n# Rules\n`), `${AGENTS_LINE}\n\n# Rules\n`);
  assert.equal(withAgentsLine(null), `${AGENTS_LINE}\n`);
});

test("merging the same template twice adds nothing", () => {
  const template = { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "node guard.js" }] }] } };
  assert.deepEqual(mergeHooks(mergeHooks({}, template), template), template);
});

test("files that .gitignore leaves out are named", () => {
  fs.writeFileSync(path.join(root, ".gitignore"), "build/\n");
  const { ignored } = installCodex(root);
  assert.ok(ignored.length > 0);
  assert.ok(ignored.every((f) => f.includes(path.join("skills", "build"))), ignored.join(", "));
});

const install = (args = [], env = {}) =>
  spawnSync(process.execPath, [installer, ...args], { cwd: root, input: "2\n", encoding: "utf8", env: { ...process.env, ...env } });

test("in a chat it installs nothing until the user has named the tools", () => {
  for (const args of [[], ["everything"]]) {
    const r = install(args);
    assert.equal(r.status, 1);
    assert.deepEqual(fs.readdirSync(root), [".git"]);
  }
  const { stderr } = install();
  assert.match(stderr, /Ask the user which tools.*Do not choose for them/);
  for (const tool of ["claude", "codex", "both"]) assert.ok(stderr.includes(`install.js" ${tool}\n`), tool);
});

test("one run with the user's answer leaves a Codex project ready to use", () => {
  const r = install(["codex"]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /only after you trust them[\s\S]*After that, start a new Codex session[\s\S]*idea: I want to restore deleted tasks/);
  assert.ok(!fs.existsSync(path.join(root, ".claude")));
  const store = { dropOldFiles() {}, readRole: () => "build", takeSavedRole() {}, writeRole() {} };
  const { context, notices } = sessionContext({ root, source: "startup", sessionId: "s1", store });
  assert.match(context[0], /build agent/);
  assert.deepEqual(notices, []);
  assert.equal(verdict(installedGuard("printf x > project/briefs/x.md")), "deny");
});

test("in a chat an agent cannot update the Codex rules", () => {
  installCodex(root);
  const marker = path.join(root, ".codex/double-agent/core/installed-before.js");
  fs.writeFileSync(marker, "");
  for (const tool of ["codex", "both"]) {
    const r = install([tool]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /only the user updates them/);
  }
  assert.ok(fs.existsSync(marker));
});

test("one run installs the Claude plugin, also without git", { skip: process.platform === "win32" }, () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-bin-"));
  fs.writeFileSync(path.join(bin, "claude"), `#!/bin/sh
case "$*" in
  --version) echo "2.1.358 (Claude Code)" ;;
  "plugin marketplace list --json") echo "[]" ;;
  "plugin list --json") echo '[{"id":"double-agent@double-agent","version":"0.1.2","scope":"project","projectPath":"${root}","enabled":true}]' ;;
  *) echo '{"outcome":"ok"}' ;;
esac
`, { mode: 0o755 });
  fs.rmSync(path.join(root, ".git"), { recursive: true });
  const env = { PATH: bin + path.delimiter + process.env.PATH };
  const r = install(["claude"], env);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /double-agent 0\.1\.2 is on for this project/);
  assert.deepEqual(fs.readdirSync(root).sort(), ["CLAUDE.md", "project"]);
  assert.match(install(["both"], env).stderr, /git init/);
  // A second run only updates the plugin.
  fs.writeFileSync(path.join(root, "CLAUDE.md"), "mine");
  assert.equal(install(["claude"], env).status, 0);
  assert.equal(read("CLAUDE.md"), "mine");
});

test("the home folder is not a project, however its path is spelled", () => {
  // Windows and macOS take the path in capitals as the same folder.
  for (const home of [root, root.toUpperCase()].filter((folder) => fs.existsSync(folder))) {
    const r = install(["codex"], { HOME: home, USERPROFILE: home });
    assert.equal(r.status, 1, home);
    assert.match(r.stderr, /home folder/);
  }
  assert.deepEqual(fs.readdirSync(root), [".git"]);
});

test("the project's first files hold an empty status page and the rules, below the project's own", () => {
  fs.writeFileSync(path.join(root, "CLAUDE.md"), "# Rules\r\nUse tabs.\r\n");
  assert.deepEqual(writeLayout(root), ["CLAUDE.md", path.join("project", "status.md")]);
  const rules = read("CLAUDE.md");
  assert.ok(rules.startsWith("# Rules\r\nUse tabs.\r\n\r\n## How this project is run\r\n"));
  assert.doesNotMatch(rules, /[^\r]\n/);
  assert.deepEqual(openItems(read("project/status.md")), []);
  assert.match(read("project/status.md"), /^## Open briefs\nNone\.$/m);

  // A project that is set up keeps its files.
  fs.writeFileSync(path.join(root, "project/status.md"), "# Mine\n");
  assert.deepEqual(writeLayout(root), []);
  assert.equal(read("project/status.md"), "# Mine\n");
  // Rules that are there already are not added twice.
  fs.rmSync(path.join(root, "project/status.md"));
  assert.deepEqual(writeLayout(root), [path.join("project", "status.md")]);
  assert.equal(read("CLAUDE.md"), rules);
});

test("a project/ folder with another use stops the install before anything is written", () => {
  fs.mkdirSync(path.join(root, "project"));
  assert.doesNotThrow(() => checkLayout(root), "an empty folder");
  fs.mkdirSync(path.join(root, "project/briefs"));
  assert.doesNotThrow(() => checkLayout(root), "a clone without the status page");
  fs.writeFileSync(path.join(root, "project/build.sbt"), "");
  const r = install(["codex"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /project\/ for something else/);
  assert.deepEqual(fs.readdirSync(root).sort(), [".git", "project"]);
});

test("the packaged installer prints usable commands for npm and pnpm", () => {
  const copy = path.join(root, "node_modules", "double-agent", "install.js");
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(installer, copy);
  for (const [agent, command] of [
    ["npm/12.0.1", "npx -y --allow-git=root"],
    ["pnpm/10.0.0", "pnpm dlx"],
  ]) {
    const result = spawnSync(process.execPath, [copy], {
      cwd: root, input: "", encoding: "utf8", env: { ...process.env, npm_config_user_agent: agent },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim().split("\n").at(-1).trim(), command + " github:replikduplik/double-agent both");
    assert.ok(!fs.existsSync(path.join(root, ".codex")));
  }
});

// Exercise the installer without changing the developer's Claude profile or fetching a marketplace.
function fakeClaude({ existing, stale, active = true, failAt, claude = "2.1.346 (Claude Code)" } = {}) {
  const calls = [];
  const id = "double-agent@double-agent";
  const run = (cmd, args, options) => {
    assert.equal(cmd, "claude");
    assert.equal(options.cwd, root);
    if (args[0] === "--version") return { status: 0, stdout: claude + "\n", stderr: "" };
    assert.equal(args.at(-1), "--json");
    const action = args.slice(1, -1).join(" ");
    calls.push(action);
    const json = data => ({ status: 0, stdout: JSON.stringify(data), stderr: "" });
    if (action === failAt) return { status: 1, stdout: '{"outcome":"failed","message":"offline"}', stderr: "" };
    if (action === "marketplace list") return json(existing ? [existing] : []);
    if (action === "marketplace add replikduplik/double-agent --scope project" ||
        action === "marketplace update double-agent" ||
        action === "update " + id + " --scope project") return json({ outcome: "ok" });
    if (action === "install " + id + " --scope project") {
      return json(stale ? { outcome: "ok", installedVersion: "0.1.0", availableVersion: "0.1.2" } : { outcome: "ok" });
    }
    if (action === "list") return json([
      { id, version: "0.1.0", scope: "project", projectPath: path.join(root, "other"), enabled: true },
      { id, version: "0.1.2", scope: "project", projectPath: root, enabled: active },
    ]);
    throw new Error("Unexpected Claude command " + action);
  };
  return { calls, run };
}

test("Both installs Claude from GitHub at project scope and copies Codex without trusting hooks", () => {
  const { calls, run } = fakeClaude();
  const result = installBoth(root, run);
  assert.equal(result.version, "0.1.2");
  assert.deepEqual(calls, ["marketplace list", "marketplace add replikduplik/double-agent --scope project",
    "install double-agent@double-agent --scope project", "list"]);
  assert.equal(result.hooksChanged, true);
  assert.equal(hooks().PostToolUse.length, 1);
  assert.equal(read("AGENTS.md"), AGENTS_LINE + "\n");
  assert.ok(read(".codex/double-agent/core/role-switch.js"));
});

test("Both refreshes the named catalog and upgrades an older project plugin", () => {
  const existing = { name: "double-agent", source: "github", repo: "replikduplik/double-agent" };
  const { calls, run } = fakeClaude({ existing, stale: true });
  installCodex(root);
  assert.equal(installBoth(root, run).hooksChanged, false);
  assert.deepEqual(calls.slice(2), ["marketplace update double-agent", "install double-agent@double-agent --scope project",
    "update double-agent@double-agent --scope project", "list"]);
});

test("Both stops before Codex when Claude is missing, fails or is enabled only elsewhere", () => {
  const missing = () => ({ error: { code: "ENOENT" } });
  assert.throws(() => installBoth(root, missing), /CLI not found/);
  assert.throws(() => installBoth(root, fakeClaude({ failAt: "install double-agent@double-agent --scope project" }).run), /offline/);
  assert.throws(() => installBoth(root, fakeClaude({ active: false }).run), /Could not verify/);
  assert.equal(fs.existsSync(path.join(root, ".codex")), false);
  assert.equal(fs.existsSync(path.join(root, "AGENTS.md")), false);
});

test("a Claude Code that is too old is named before the plugin is installed", () => {
  for (const old of ["2.1.345 (Claude Code)", "2.0.999", "1.9.400"]) {
    const { calls, run } = fakeClaude({ claude: old });
    assert.throws(() => installClaude(root, run), /too old.*2\.1\.346 or later/);
    assert.deepEqual(calls, []);
  }
  for (const good of ["2.1.346", "2.2.0 (Claude Code)", "3.0.1", "unreadable"]) {
    assert.equal(installClaude(root, fakeClaude({ claude: good }).run), "0.1.2", good);
  }
});

test("Both refuses a conflicting marketplace and leaves the existing Codex copy intact", () => {
  installCodex(root);
  const existing = { name: "double-agent", source: "directory" };
  const { calls, run } = fakeClaude({ existing });
  const original = read(".codex/hooks.json");
  assert.throws(() => installBoth(root, run), /different marketplace/);
  assert.deepEqual(calls, ["marketplace list"]);
  assert.equal(read(".codex/hooks.json"), original);
});

test("Both checks existing hooks before starting Claude and reports partial installation", () => {
  fs.mkdirSync(path.join(root, ".codex"));
  const file = path.join(root, ".codex/hooks.json");
  fs.writeFileSync(file, "{");
  const { calls, run } = fakeClaude();
  assert.throws(() => installBoth(root, run), /not valid JSON/);
  assert.deepEqual(calls, []);
  fs.writeFileSync(file, "{}");
  assert.throws(() => installBoth(root, (...args) => {
    fs.writeFileSync(file, "{");
    return run(...args);
  }), /Claude Code is installed.*Codex setup failed/);
  assert.equal(read(".codex/hooks.json"), "{");
});

test("existing Codex projects gain the fallback once without losing project rules", () => {
  const previous = "Read CLAUDE.md before anything else; it holds this project's instructions.";
  const fallback = previous + " If project/status.md exists and no role instructions arrived, read .codex/double-agent/skills/build/SKILL.md before implementing work. Keep briefs open until explicit user acceptance.";
  for (const old of [previous, fallback]) {
    const updated = withAgentsLine(old + "\r\n# Rules\r\n");
    assert.equal(updated, AGENTS_LINE + "\r\n# Rules\r\n");
    assert.equal(withAgentsLine(updated), updated);
    assert.match(updated, /skills\/build\/SKILL.md/);
    assert.match(updated, /separate approval.*unstarted brief/);
    assert.equal(withAgentsLine(old + " Custom rule."), AGENTS_LINE + "\n\n" + old + " Custom rule.");
  }
});

// Run the installed PreToolUse command the way Codex does, through a shell.
function installedGuard(command = "printf x > notes.txt", env = {}) {
  return spawnSync("sh", ["-c", hooks().PreToolUse.at(-1).hooks[0].command], {
    cwd: root, encoding: "utf8", timeout: 25000, env: { ...process.env, CODEX_HOME: path.join(root, "codex-home"), ...env },
    input: JSON.stringify({ hook_event_name: "PreToolUse", session_id: "s1", turn_id: "t1", cwd: root, tool_name: "Bash", tool_use_id: "u1", tool_input: { command } }),
  });
}

function withLayout() {
  fs.mkdirSync(path.join(root, "project"), { recursive: true });
  fs.writeFileSync(path.join(root, "project/status.md"), "");
}

test("a guard that cannot load blocks the tool in Codex", () => {
  withLayout();
  const copy = path.join(root, ".codex/double-agent");
  const breaks = {
    "missing core module": () => fs.rmSync(path.join(copy, "core/shell.js")),
    "broken core module": () => fs.writeFileSync(path.join(copy, "core/guard.js"), "const = 1;"),
    "broken guard": () => fs.writeFileSync(path.join(copy, "codex/guard.js"), "const = 1;"),
    "missing copy": () => fs.rmSync(copy, { recursive: true }),
  };
  for (const [name, damage] of Object.entries(breaks)) {
    installCodex(root);
    assert.equal(installedGuard().status, 0, "working guard before " + name);
    damage();
    assert.equal(installedGuard().status, 2, name);
  }
});

test("the guard itself blocks when a module is missing, for hooks from an older install", () => {
  withLayout();
  installCodex(root);
  fs.rmSync(path.join(root, ".codex/double-agent/core/shell.js"));
  const r = spawnSync(process.execPath, [path.join(root, ".codex/double-agent/codex/guard.js")], { cwd: root, input: "{}", encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /double-agent: the guard failed, so the call was blocked/);
});

test("a hanging git blocks the call before the hook times out", { skip: process.platform === "win32" }, () => {
  withLayout();
  installCodex(root);
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  // Only the first lookup, which finds the guard, may answer.
  fs.writeFileSync(path.join(bin, "git"), `#!/bin/sh\n[ "$1" = rev-parse ] && [ "$2" = --show-toplevel ] && { echo "${root}"; exit 0; }\nexec sleep 28\n`, { mode: 0o755 });
  const started = Date.now();
  const r = installedGuard("git clean -f", { PATH: bin + path.delimiter + process.env.PATH });
  assert.ok(Date.now() - started < 20000, "finishes within the 30-second hook limit");
  assert.ok(r.status === 2 || /"permissionDecision":"deny"/.test(r.stdout), "blocks the call");
});

test("upgrading replaces an outdated guard command and keeps the user's hooks", () => {
  installCodex(root);
  const config = JSON.parse(read(".codex/hooks.json"));
  const old = config.hooks.PreToolUse[0].hooks[0].command.replace(" || exit 2", "");
  const mine = { type: "command", command: "echo mine" };
  config.hooks.PreToolUse = [{ hooks: [mine] }, { matcher: "Bash", hooks: [mine, { type: "command", command: old, timeout: 30 }] }];
  config.hooks.Notification = [{ hooks: [{ type: "command", command: old }] }];
  fs.writeFileSync(path.join(root, ".codex/hooks.json"), JSON.stringify(config));
  assert.equal(installCodex(root).hooksChanged, true);
  const { PreToolUse, Notification } = hooks();
  assert.deepEqual(PreToolUse.slice(0, 2), [{ hooks: [mine] }, { matcher: "Bash", hooks: [mine] }]);
  assert.equal(PreToolUse.length, 3);
  assert.match(PreToolUse[2].hooks[0].command, /guard\.js" \|\| exit 2$/);
  assert.equal(Notification, undefined);
  assert.equal(installCodex(root).hooksChanged, false);
});

test("a changed timeout on a current hook survives an upgrade", () => {
  installCodex(root);
  const config = JSON.parse(read(".codex/hooks.json"));
  config.hooks.PreToolUse[0].hooks[0].timeout = 60;
  fs.writeFileSync(path.join(root, ".codex/hooks.json"), JSON.stringify(config, null, 2) + "\n");
  assert.equal(installCodex(root).hooksChanged, false);
  assert.equal(hooks().PreToolUse[0].hooks[0].timeout, 60);
});

test("a copy that fails halfway keeps the working installation", () => {
  withLayout();
  installCodex(root);
  const marker = path.join(root, ".codex/double-agent/core/installed-before.js");
  fs.writeFileSync(marker, "");
  // The plugin folder lacks skills, so copying stops after core and codex.
  const partial = path.join(root, "partial");
  for (const dir of ["core", "codex"]) fs.cpSync(path.join(__dirname, "..", dir), path.join(partial, dir), { recursive: true });
  assert.throws(() => installCodex(root, partial));
  assert.ok(fs.existsSync(marker));
  assert.equal(installedGuard().status, 0);
  installCodex(root);
  assert.ok(!fs.existsSync(marker));
  assert.deepEqual(fs.readdirSync(path.join(root, ".codex")).sort(), ["double-agent", "hooks.json"]);
});

test("an install stopped between the two renames is recovered by the next one", () => {
  withLayout();
  installCodex(root);
  const dir = path.join(root, ".codex");
  fs.renameSync(path.join(dir, "double-agent"), path.join(dir, "double-agent.old"));
  fs.mkdirSync(path.join(dir, "double-agent.new"));
  assert.equal(installedGuard().status, 2, "blocked until the next install");
  assert.throws(() => installCodex(root, path.join(root, "nowhere")));
  installCodex(root);
  assert.equal(installedGuard().status, 0);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["double-agent", "hooks.json"]);
});

const verdict = (r) => r.status === 0 && /"permissionDecision":"deny"/.test(r.stdout) ? "deny" : r.status === 0 ? "allow" : "blocked";
const version = require("../package.json").version;

test("the guard works in a project whose own JavaScript uses ES modules", () => {
  withLayout();
  fs.writeFileSync(path.join(root, "package.json"), '{"type":"module"}');
  installCodex(root);
  assert.equal(verdict(installedGuard()), "allow");
  assert.equal(verdict(installedGuard("printf x > project/briefs/x.md")), "deny");
});

test("a project path with spaces and shell characters keeps the guard working", { skip: process.platform === "win32" }, () => {
  root = path.join(root, "my app $HOME `x` çığ");
  fs.mkdirSync(root);
  spawnSync("git", ["init", "-q"], { cwd: root });
  withLayout();
  installCodex(root);
  assert.equal(verdict(installedGuard()), "allow");
  assert.equal(verdict(installedGuard("printf x > project/briefs/x.md")), "deny");
});

test("a linked .codex folder keeps its link and still protects the guard", { skip: process.platform === "win32" }, () => {
  withLayout();
  const shared = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-shared-")));
  fs.symlinkSync(shared, path.join(root, ".codex"));
  installCodex(root);
  installCodex(root);
  assert.ok(fs.lstatSync(path.join(root, ".codex")).isSymbolicLink());
  assert.equal(verdict(installedGuard()), "allow");
  for (const target of [".codex/hooks.json", ".codex/double-agent/core/guard.js", path.join(shared, "hooks.json")]) {
    assert.equal(verdict(installedGuard(`printf x > "${target}"`)), "deny", target);
  }
  for (const folder of [".codex", shared]) assert.equal(verdict(installedGuard(`rm -r "${folder}"`)), "deny", folder);
  assert.equal(verdict(installedGuard(`printf x > "${path.join(path.dirname(root), "elsewhere.txt")}"`)), "allow");
});

test("a linked copy is replaced without touching the folder it points to", { skip: process.platform === "win32" }, () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-outside-"));
  fs.writeFileSync(path.join(outside, "keep"), "");
  fs.mkdirSync(path.join(root, ".codex"));
  fs.symlinkSync(outside, path.join(root, ".codex/double-agent"));
  installCodex(root);
  assert.ok(!fs.lstatSync(path.join(root, ".codex/double-agent")).isSymbolicLink());
  assert.deepEqual(fs.readdirSync(outside), ["keep"]);
});

test("a hooks.json with an unexpected shape stops the install with a clear message", () => {
  fs.mkdirSync(path.join(root, ".codex"));
  for (const text of ["null", "[]", '{"hooks":[]}', '{"hooks":{"PreToolUse":null}}', '{"hooks":{"PreToolUse":{}}}', '{"hooks":{"PreToolUse":[null]}}', '{"hooks":{"Stop":[{"hooks":[null]}]}}']) {
    fs.writeFileSync(path.join(root, ".codex/hooks.json"), text);
    assert.throws(() => installCodex(root), /hooks\.json does not have the structure Codex expects/, text);
    assert.equal(read(".codex/hooks.json"), text);
    assert.ok(!fs.existsSync(path.join(root, ".codex/double-agent")));
  }
});

test("the copy records its version and an update reports the old one", () => {
  const first = installCodex(root);
  assert.deepEqual([first.previousVersion, first.codexVersion], [null, version]);
  const file = path.join(root, ".codex/double-agent/package.json");
  assert.equal(JSON.parse(fs.readFileSync(file)).version, version);
  fs.writeFileSync(file, '{"version":"0.0.9"}');
  assert.equal(installCodex(root).previousVersion, "0.0.9");
  // Copies from before the version was recorded.
  fs.rmSync(file);
  assert.equal(installCodex(root).previousVersion, "unknown");
});
