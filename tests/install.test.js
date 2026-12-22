// install.js: the Codex copy, the merged hooks, the AGENTS.md line, and the refusal outside a terminal.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { AGENTS_LINE, installBoth, installCodex, mergeHooks, withAgentsLine } = require("../install.js");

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
  for (const file of ["core/guard.js", "core/commit-links.js", "core/git-calls.js", "skills/commit-scope.md", "skills/save-progress.md", "skills/save-choice.md", "core/save-progress.js", "core/brief-handover.js", "core/brief-change.js", "core/review-question.js", "core/verify-brief.js", "codex/guard.js", "codex/handover.js", "skills/handover.md", "skills/setup/SKILL.md", "skills/idea/SKILL.md", "skills/build/SKILL.md", "skills/build/plan.md", "skills/idea/delivery-review.md", "skills/idea/change-brief.md", "skills/idea/write.md"]) {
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
  assert.equal(hooks().PostToolUse[1].hooks[0].command, previous.PreToolUse[0].hooks[0].command);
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

test("outside a terminal it installs nothing and asks the user to run it", () => {
  const r = spawnSync("node", [installer], { cwd: root, input: "2\n", encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /your own terminal/);
  assert.ok(!fs.existsSync(path.join(root, ".codex")));
});

test("the packaged installer prints a usable retry command for npm and pnpm", () => {
  const copy = path.join(root, "node_modules", "double-agent", "install.js");
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.copyFileSync(installer, copy);
  for (const [agent, command] of [
    ["npm/12.0.1", "npx --allow-git=root"],
    ["pnpm/10.0.0", "pnpm dlx"],
  ]) {
    const result = spawnSync(process.execPath, [copy], {
      cwd: root, input: "", encoding: "utf8", env: { ...process.env, npm_config_user_agent: agent },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim().split("\n").at(-1).trim(), command + " github:replikduplik/double-agent");
    assert.ok(!fs.existsSync(path.join(root, ".codex")));
  }
});

// Exercise the installer without changing the developer's Claude profile or fetching a marketplace.
function fakeClaude({ existing, stale, active = true, failAt } = {}) {
  const calls = [];
  const id = "double-agent@double-agent";
  const run = (cmd, args, options) => {
    assert.equal(cmd, "claude");
    assert.equal(options.cwd, root);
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
