// install.js: the Codex copy, the merged hooks, the AGENTS.md line, and the refusal outside a terminal.
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { beforeEach, test } = require("node:test");
const { AGENTS_LINE, installCodex, mergeHooks, withAgentsLine } = require("../install.js");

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
  for (const file of ["core/guard.js", "codex/guard.js", "codex/handover.js", "skills/handover.md", "skills/build/SKILL.md", "skills/build/plan.md", "skills/idea/write.md"]) {
    assert.ok(fs.existsSync(path.join(root, ".codex/double-agent", file)), file);
  }
  assert.ok(!fs.existsSync(path.join(root, ".codex/double-agent/hooks")), "Claude's hooks are not copied");
  assert.deepEqual(Object.keys(hooks()), ["SessionStart", "UserPromptSubmit", "PreToolUse", "PostToolUse"]);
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
  assert.deepEqual(result.hooks.Stop, [own]);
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
