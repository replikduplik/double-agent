#!/usr/bin/env node
// Installs double-agent into the project in the current folder, for Claude Code, Codex or both.
// The user runs it in their own terminal: it asks which tools, so an agent cannot pick for them,
// and it updates the Codex copy, which the guard does not let an agent change.
// Usage, in the project: pnpm dlx github:replikduplik/double-agent, npx --allow-git=root github:replikduplik/double-agent
// or node /path/to/double-agent/install.js
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");

const PLUGIN_DIR = __dirname;
// Named the way it was started, so "run this again" can be copied as it is.
const DLX = `${(process.env.npm_config_user_agent ?? "").startsWith("npm/") ? "npx --allow-git=root" : "pnpm dlx"} github:replikduplik/double-agent`;
// Run through pnpm dlx or npx, this file sits in a package cache that is deleted later.
const FROM_PACKAGE = PLUGIN_DIR.split(path.sep).includes("node_modules");
const SELF = FROM_PACKAGE ? DLX : `node "${path.join(PLUGIN_DIR, "install.js")}"`;
const COPY = ["core", "codex", "skills"];
// Also embedded in JSON as part of a shell command, so always use forward slashes.
const TARGET = ".codex/double-agent";
const CLAUDE_REPO = "replikduplik/double-agent";
const CLAUDE_PLUGIN = "double-agent@double-agent";
const LEGACY_LINE = "Read CLAUDE.md before anything else; it holds this project's instructions.";
const FALLBACK = LEGACY_LINE + " If project/status.md exists and no role instructions arrived, read .codex/double-agent/skills/build/SKILL.md before implementing work.";
const PREVIOUS_LINE = FALLBACK + " Keep briefs open until explicit user acceptance.";
const AGENTS_LINE = FALLBACK + " Keep delivered briefs open until explicit user acceptance. Idea needs separate approval to withdraw or rename an unstarted brief.";
// Where the Codex desktop app keeps its CLI, for users who have no `codex` on their PATH.
const BUNDLED_CODEX = "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex";

// The folder Codex's hooks start from: they find the copy through `git rev-parse --show-toplevel`.
function gitRoot(cwd) {
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { cwd, encoding: "utf8" });
  return r.status === 0 ? fs.realpathSync(r.stdout.trim()) : null;
}

// Every hook command that starts the project's copy belongs to double-agent.
const ownHook = (hook) => typeof hook.command === "string" && hook.command.includes(`/${TARGET}/codex/`);

// Adds the template's entries to the hooks Codex already has; an entry already there is kept once.
// Drops double-agent's own outdated commands, so an old guard never runs beside the new one.
function mergeHooks(existing, template) {
  const merged = { ...existing, hooks: { ...existing.hooks } };
  for (const [event, list] of Object.entries(merged.hooks)) {
    const current = new Set((template.hooks[event] ?? []).flatMap((e) => e.hooks.map((h) => h.command)));
    const kept = list.flatMap((entry) => {
      const hooks = entry.hooks?.filter((h) => !ownHook(h) || current.has(h.command));
      if (!hooks || hooks.length === entry.hooks.length) return [entry];
      return hooks.length ? [{ ...entry, hooks }] : [];
    });
    if (kept.length || !list.length) merged.hooks[event] = kept;
    else delete merged.hooks[event];
  }
  for (const [event, entries] of Object.entries(template.hooks)) {
    const list = [...(merged.hooks[event] ?? [])];
    for (const entry of entries) {
      const command = entry.hooks[0].command;
      if (!list.some((e) => (e.hooks ?? []).some((h) => h.command === command))) list.push(entry);
    }
    merged.hooks[event] = list;
  }
  return merged;
}

// Codex reads AGENTS.md, not CLAUDE.md: the line points it there.
function withAgentsLine(text) {
  if (text === null) return AGENTS_LINE + "\n";
  if (text.split(/\r?\n/).some((line) => line.trim() === AGENTS_LINE)) return text;
  const old = [LEGACY_LINE, PREVIOUS_LINE];
  const lines = text.split(/(?<=\n)/);
  const index = lines.findIndex(line => old.includes(line.trimEnd()));
  if (index >= 0) {
    lines[index] = AGENTS_LINE + lines[index].slice(lines[index].trimEnd().length);
    return lines.join("");
  }
  return AGENTS_LINE + "\n\n" + text;
}

function readOrNull(file) {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

function validHooks(config) {
  const object = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  return object(config) && (config.hooks === undefined || (object(config.hooks) &&
    Object.values(config.hooks).every((entries) => Array.isArray(entries) && entries.every((entry) =>
      object(entry) && (entry.hooks === undefined || (Array.isArray(entry.hooks) && entry.hooks.every(object)))))));
}

// The version in the project's copy: null without a copy, "unknown" in copies from before it was recorded.
function copyVersion(target) {
  if (!fs.existsSync(target)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8")).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

// Validate the project configuration before changing either installation.
function prepareCodex(root, pluginDir) {
  const hooksFile = path.join(root, ".codex", "hooks.json");
  const oldHooks = readOrNull(hooksFile);
  let existing = {};
  if (oldHooks !== null) {
    try {
      existing = JSON.parse(oldHooks);
    } catch {
      throw new Error(`.codex/hooks.json is not valid JSON. Fix or remove it, then run this again.`);
    }
  }
  if (!validHooks(existing)) throw new Error(".codex/hooks.json does not have the structure Codex expects. Fix or remove it, then run this again.");
  const template = JSON.parse(fs.readFileSync(path.join(pluginDir, "codex", "hooks.template.json"), "utf8").replaceAll("{{plugin}}", TARGET));

  const newHooks = JSON.stringify(mergeHooks(existing, template), null, 2) + "\n";
  return { hooksFile, oldHooks, newHooks };
}

// Copies the rules into the project, writes the hooks and the AGENTS.md line.
function installCodex(root, pluginDir = PLUGIN_DIR) {
  const { hooksFile, oldHooks, newHooks } = prepareCodex(root, pluginDir);
  const target = path.join(root, TARGET);
  const previousVersion = copyVersion(target);
  let codexVersion;
  replaceCopy(target, (next) => {
    for (const dir of COPY) {
      fs.cpSync(path.join(pluginDir, dir), path.join(next, dir), { recursive: true, filter: (src) => path.basename(src) !== ".DS_Store" });
    }
    codexVersion = JSON.parse(fs.readFileSync(path.join(pluginDir, "package.json"), "utf8")).version;
    // Without its own type, the copy would load as ES modules in a project with "type": "module".
    fs.writeFileSync(path.join(next, "package.json"), JSON.stringify({ name: "double-agent", version: codexVersion, private: true, type: "commonjs" }, null, 2) + "\n");
  });
  fs.writeFileSync(hooksFile, newHooks);

  const agentsFile = path.join(root, "AGENTS.md");
  const agents = readOrNull(agentsFile);
  const newAgents = withAgentsLine(agents);
  if (newAgents !== agents) fs.writeFileSync(agentsFile, newAgents);

  const written = [path.join(".codex", "hooks.json"), "AGENTS.md", ...listFiles(target).map((f) => path.relative(root, f))];
  return { written, previousVersion, codexVersion, ignored: ignoredFiles(root, written), hooksChanged: oldHooks !== fs.readFileSync(hooksFile, "utf8") };
}

// Fill a folder beside the copy and swap them, so a stopped install leaves a complete copy:
// the old one, or after a stop between the renames, one the next run puts back.
function replaceCopy(target, fill) {
  const next = target + ".new";
  const old = target + ".old";
  const remove = (dir) => fs.rmSync(dir, { recursive: true, force: true });
  const exists = (file) => !!fs.lstatSync(file, { throwIfNoEntry: false });
  if (exists(old) && !exists(target)) fs.renameSync(old, target);
  remove(old);
  remove(next);
  try {
    fs.mkdirSync(next, { recursive: true });
    fill(next);
    if (exists(target)) fs.renameSync(target, old);
    fs.renameSync(next, target);
  } catch (err) {
    if (exists(old) && !exists(target)) fs.renameSync(old, target);
    remove(next);
    throw err;
  }
  remove(old);
}

function listFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full) : [full];
  });
}

// A `build/` line in .gitignore, for example, leaves out skills/build/.
function ignoredFiles(root, files) {
  const input = files.map((file) => file.split(path.sep).join("/")).join("\0") + "\0";
  const r = spawnSync("git", ["check-ignore", "--stdin", "-z"], { cwd: root, input, encoding: "utf8" });
  return r.stdout.split("\0").filter(Boolean).map((file) => path.normalize(file));
}

function findCodex() {
  const r = spawnSync("sh", ["-c", "command -v codex"], { encoding: "utf8" });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  return fs.existsSync(BUNDLED_CODEX) ? BUNDLED_CODEX : null;
}

// Let Claude manage its own project settings and cache. Never accept a
// marketplace command on the user's behalf or fall back to a user install.
function claudePlugin(root, args, run) {
  const result = run("claude", ["plugin", ...args, "--json"], {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  });
  if (result.error?.code === "ENOENT") throw new Error("Claude Code CLI not found. Install it or add claude to PATH.");
  const step = "claude plugin " + args.join(" ");
  if (result.error) throw new Error(`${step} failed: ${result.error.message}`);
  let data;
  try {
    data = JSON.parse(result.stdout);
  } catch {
    throw new Error(`${step} returned no usable JSON. ${result.stderr.trim() || "Check your Claude Code CLI version."}`);
  }
  if (result.status !== 0 || (data.outcome && data.outcome !== "ok")) {
    throw new Error(`${step} failed: ${data.message || result.stderr.trim() || "Check Claude Code."}`);
  }
  return data;
}

function installClaude(root, run = spawnSync) {
  const plugin = (...args) => claudePlugin(root, args, run);
  const existing = plugin("marketplace", "list").find(m => m.name === "double-agent");
  if (existing && (existing.source !== "github" || existing.repo !== CLAUDE_REPO)) {
    throw new Error("A different marketplace already uses the name double-agent. Check /plugin before retrying.");
  }
  // Declare the GitHub source in the project even when another project already uses it.
  plugin("marketplace", "add", CLAUDE_REPO, "--scope", "project");
  if (existing) plugin("marketplace", "update", "double-agent");
  const installed = plugin("install", CLAUDE_PLUGIN, "--scope", "project");
  if (installed.installedVersion && installed.availableVersion && installed.installedVersion !== installed.availableVersion) {
    plugin("update", CLAUDE_PLUGIN, "--scope", "project");
  }
  const active = plugin("list").find(p => p.id === CLAUDE_PLUGIN && p.scope === "project" &&
    p.projectPath && path.resolve(p.projectPath) === root && p.enabled && p.projectEnabled !== false);
  if (!active || (installed.availableVersion && active.version !== installed.availableVersion)) {
    throw new Error("Could not verify the current project plugin. Check /plugin and .claude/settings.json.");
  }
  return active.version;
}

function installBoth(root, run = spawnSync) {
  prepareCodex(root, PLUGIN_DIR);
  let version;
  try {
    version = installClaude(root, run);
  } catch (err) {
    throw new Error(`Claude Code: ${err.message}\nCodex was left unchanged. Check any partial Claude setup, then retry Both.`);
  }
  try {
    // Read the Codex settings again in case they changed during the download.
    return { ...installCodex(root), version };
  } catch (err) {
    throw new Error(`Claude Code is installed for this project. Codex setup failed: ${err.message}\nFix the problem and retry Codex.`);
  }
}

async function main() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error("Run this in your own terminal, in your project: it asks which tools to install.\n");
    console.error(`  ${SELF}`);
    process.exit(1);
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const root = gitRoot(process.cwd());
    if (!root) return fail("This folder is not in a git repository. Codex finds the hooks through git; run `git init` first.");
    if (root === fs.realpathSync(PLUGIN_DIR)) return fail("This is the double-agent repository itself. Run it in your project.");
    console.log(`Project: ${root}\n`);

    const choice = (await rl.question("Which tools do you use here?\n  1) Claude Code\n  2) Codex\n  3) Both (install Claude Code plugin from GitHub for this project and copy Codex rules)\nChoose 1, 2 or 3: ")).trim();
    if (!["1", "2", "3"].includes(choice)) return fail("Nothing installed.");
    console.log();

    if (choice !== "1") {
      let result;
      try {
        if (choice === "3") console.log("Installing the Claude Code plugin for this project from GitHub...");
        result = choice === "3" ? installBoth(root) : installCodex(root);
      } catch (err) {
        return fail(err.message);
      }
      if (choice === "3") {
        console.log(`Claude Code: double-agent ${result.version} enabled in .claude/settings.json. Start a new session or run /reload-plugins.`);
      }
      const { written, ignored, hooksChanged, previousVersion, codexVersion } = result;
      console.log(`Codex: copied the rules to ${TARGET}/, wrote .codex/hooks.json and AGENTS.md (${written.length} files).`);
      const from = previousVersion === null || previousVersion === codexVersion ? ""
        : previousVersion === "unknown" ? " Replaced an older copy without a recorded version." : ` It was ${previousVersion}.`;
      console.log(`Codex: the project now has double-agent ${codexVersion}.${from}`);
      if (ignored.length > 0) {
        console.log("\n.gitignore leaves out these files, which everyone who clones the project needs:");
        for (const f of ignored) console.log(`  ${f}`);
        console.log("Add them with `git add -f` when you commit.");
      }
      if (hooksChanged) await trust(rl, root);
      else console.log("The hooks did not change, so Codex will not ask to trust them again.");
    }
    // An update of a project that is set up needs no setup chat.
    const setUp = fs.existsSync(path.join(root, "project", "status.md"));
    if (choice === "1") {
      console.log(`\nClaude Code: ${FROM_PACKAGE ? "install the plugin for this project" : "start it in this folder with the plugin"}${setUp ? "" : ", then write /double-agent:setup in Claude Code"}:\n`);
      if (FROM_PACKAGE) console.log("  claude plugin install double-agent --marketplace replikduplik/double-agent --scope project\n\n  Install it in the project, not for your whole account: a global install runs its hooks in every project.");
      else console.log(`  claude --plugin-dir "${PLUGIN_DIR}"`);
    }
    if (setUp) {
      console.log("\nProject layout already exists. Skip the setup chat.");
      return;
    }
    if (choice === "3") console.log("\nSet up the shared project once. Use /double-agent:setup in Claude Code or the Codex message below.");
    if (choice !== "1") {
      console.log("\nCodex: in this folder, write in a chat:\n");
      console.log(`  Follow ${path.join(TARGET, "skills", "setup", "SKILL.md")}`);
    }
    console.log("\nIf setup is already waiting in a chat, just say it is done there. Setup goes on with project/status.md and CLAUDE.md.");
  } finally {
    rl.close();
  }
}

// Codex runs the hooks only after the user trusts them. This opens Codex so they can; it never writes the trust itself.
async function trust(rl, root) {
  const codex = findCodex();
  console.log("\nCodex runs the hooks only after you trust them, on the screen Codex shows when it starts here.");
  if (!codex) {
    console.log("Codex was not found. Start `codex` in this folder and pick the option that trusts the hooks.");
    return;
  }
  const answer = (await rl.question("Open Codex now? Quit it once you have trusted them. [Y/n] ")).trim().toLowerCase();
  if (answer !== "" && answer !== "y" && answer !== "yes") {
    console.log(`Later, start it in this folder:\n\n  "${codex}"`);
    return;
  }
  rl.pause();
  spawnSync(codex, [], { cwd: root, stdio: "inherit" });
  rl.resume();
}

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

if (require.main === module) {
  main().catch((err) => {
    // Ctrl+C or Ctrl+D at a question closes the input: stop quietly.
    if (err.code !== "ABORT_ERR") throw err;
    console.error("\nNothing more installed.");
    process.exitCode = 1;
  });
}

module.exports = { installBoth, installCodex, mergeHooks, withAgentsLine, gitRoot, AGENTS_LINE };
