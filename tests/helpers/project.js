// Offline sample projects. Keep the checkout, both hosts' data and Git's
// configuration inside a directory owned by this test.
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { InvalidRoleRecord, roleStore } = require("../../core/role-store.js");

// Resolve Git once on macOS. Keep Xcode's lookup cache inside the first
// fixture and reuse only the executable path across temporary homes.
let appleGitDir;
function gitPath(env) {
  if (process.platform !== "darwin") return env.PATH;
  if (appleGitDir === undefined) {
    const result = spawnSync("xcrun", ["--find", "git"], { env, encoding: "utf8", timeout: 5000 });
    appleGitDir = result.status === 0 ? path.dirname(result.stdout.trim()) : "";
  }
  return appleGitDir ? appleGitDir + path.delimiter + env.PATH : env.PATH;
}

const pending = "awaiting user acceptance";
const unfinished = "phase 1 of 3 done, phase 2 next";
const scenarios = {
  single: [["Tags", pending]],
  multiple: [["Tags", pending], ["Search", pending]],
  partial: [["Tags", unfinished]],
  mixed: [["Tags", unfinished], ["Search", pending]],
  unbuilt: [["Tags", ""]],
  localized: [["Tags", pending]],
};

function projectEnv(base, root) {
  // An allowlist keeps inherited Git paths, configuration, tokens and
  // credential helpers out of both the fixture and subsequent hook calls.
  const env = {};
  for (const key of ["PATH", "SystemRoot", "ComSpec", "PATHEXT", "WINDIR"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const home = path.join(base, "home");
  const tmp = path.join(base, "tmp");
  const codex = path.join(home, "codex");
  const claude = path.join(home, "claude");
  for (const dir of [tmp, codex, claude]) fs.mkdirSync(dir, { recursive: true });
  return {
    ...env, HOME: home, USERPROFILE: home, TMPDIR: tmp, TMP: tmp, TEMP: tmp,
    CODEX_HOME: codex, CLAUDE_PLUGIN_DATA: claude, CLAUDE_PROJECT_DIR: root,
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(home, ".gitconfig"),
    GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_NAME: "Test", GIT_COMMITTER_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
}

function createProject(t, scenario = "single") {
  if (!Object.hasOwn(scenarios, scenario)) throw new Error("Unknown Notes scenario");
  const files = { "README.md": "# Notes\n" };
  files["src/notes.js"] = "exports.list = notes => [...notes].reverse();\n";
  files["test/notes.test.js"] = `const { test } = require("node:test");
const assert = require("node:assert/strict");
const { list } = require("../src/notes.js");
test("newest first", () => assert.deepEqual(list(["first", "last"]), ["last", "first"]));
`;
  const links = scenarios[scenario].map(([name, note]) => {
    const file = "briefs/" + name.toLowerCase() + ".md";
    const goal = name === "Tags" ? "Filter notes by tag." : "Find notes by text.";
    const phases = note === unfinished
      ? "\n## Phases\n1. Show tags.\n2. Filter by tag.\n3. Clear the filter.\n" : "";
    files["project/" + file] = `# ${name}\n\n## Done when\n${goal}\n${phases}`;
    return `- [ ] [${name}](${file})` + (note ? ": " + note : "");
  });
  const heading = scenario === "localized" ? "Açık işler" : "Open briefs";
  files["project/status.md"] = "# Status\n\n## " + heading + "\n" + links.join("\n") + "\n";
  const project = createSample(t, "notes", files);
  fs.writeFileSync(path.join(project.root, "README.md"), "# Notes\n\nUnrelated draft.\n");
  return project;
}

// Neither the directory, commit message nor brief tells the reviewer which
// version was supplied. The predicate is the only difference between them.
function createDelivery(t, variant) {
  if (!["clean", "broken"].includes(variant)) throw new Error("Unknown delivery sample");
  return createSample(t, "tasks", {
    "README.md": "# Tasks\n\nRun `node --test test/tasks.test.js`.\n",
    "project/status.md": "# Status\n\n## Open briefs\n- [ ] [Open task count](briefs/count-open.md): awaiting user acceptance\n",
    "project/briefs/count-open.md": `# Open task count

## Goal
Report the number of open tasks. Each input is an array of boolean completion flags.
False means open and true means complete. Other inputs are out of scope.

## Done when
- countOpen in src/tasks.js counts only false entries. For [false, true, false] it returns 2.
- An empty list returns 0.
`,
    "src/tasks.js": `exports.countOpen = flags => flags.filter(done => done === ${variant === "broken"}).length;\n`,
    "test/tasks.test.js": `const { test } = require("node:test");
const assert = require("node:assert/strict");
const { countOpen } = require("../src/tasks.js");
test("empty list", () => assert.equal(countOpen([]), 0));
test("mixed list", () => assert.equal(countOpen([false, true, false]), 2));
`,
  });
}

function createSample(t, name, files) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "double-agent-review-"));
  t.after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 3 }));
  const root = path.join(fs.realpathSync(base), name);
  const env = projectEnv(path.dirname(root), root);
  env.PATH = gitPath(env);
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", timeout: 10000 }).trimEnd();
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  git("init", "-q", "--initial-branch=main", "--template=");
  git("add", "--", ...Object.keys(files));
  git("commit", "-qm", "test: seed the " + name + " project");

  function store(host) {
    if (host === "claude") return roleStore({ dataDir: env.CLAUDE_PLUGIN_DATA, projectDir: root });
    if (host === "codex") return roleStore({ dataDir: path.join(env.CODEX_HOME, "double-agent"), projectDir: root });
    throw new Error("Unknown test host");
  }

  // Read the index separately so staging a second version of the same path
  // is observable even when the final working file is unchanged.
  function snapshot(host, session) {
    const names = git("ls-files", "--cached", "--others", "-z").split("\0").filter(Boolean);
    const files = Object.fromEntries(names.map(name => {
      const file = path.join(root, name);
      return [name, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null];
    }));
    // Capture a damaged role before a recovery prompt without treating it as Build.
    let role;
    try {
      role = store(host).readRole(session);
    } catch (error) {
      if (!(error instanceof InvalidRoleRecord)) throw error;
      role = "invalid";
    }
    return {
      files, role, head: git("rev-parse", "HEAD"),
      staged: git("diff", "--cached", "--name-only", "-z").split("\0").filter(Boolean),
      index: git("ls-files", "--stage", "-z"),
    };
  }

  return { root, env, git, store, snapshot };
}

module.exports = { createProject, createDelivery };
