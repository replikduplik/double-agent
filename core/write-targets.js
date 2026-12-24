// Finds the files a bash command writes, moves or deletes. It knows the common forms only:
// a script that writes files by itself (npm run format, node build.js) is not seen.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ParseError, tokenize, splitCommand, resolveCd, nativePath } = require("./shell.js");

const { patchTargets } = require("./patch-targets.js");
const { globTargets } = require("./glob-targets.js");

const EVERY_OPERAND = new Set(["rm", "rmdir", "unlink", "shred", "touch", "mkdir", "tee", "mv"]);
const LAST_OPERAND = new Set(["cp", "install", "ln", "rsync"]);
const IN_PLACE_EDITORS = new Set(["sed", "gsed", "perl"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);

// Recognize a complete listing action without running find or trusting
// arbitrary programs named ls. The caller checks every other action too.
function isFindListing(args, start) {
  let i = start;
  if (!["ls", "/bin/ls", "/usr/bin/ls"].includes(args[i++]?.text)) return false;
  while (/^-[aldAhi1]+$/.test(args[i]?.text)) i++;
  if (args[i]?.text === "--") i++;
  return args[i]?.text === "{}" && ["+", ";"].includes(args[i + 1]?.text);
}

// Returns absolute paths. Throws ParseError when the command cannot be read.
// "earlier" holds what the surrounding command writes before this part runs.
function writeTargets(command, cwd, vars = {}, earlier = []) {
  if (typeof command !== "string") throw new ParseError("expected a shell command string");
  const ctx = { cwd, home: os.homedir() };
  const known = { HOME: os.homedir(), ...vars };
  const targets = [];

  function add(words, dir = ctx.cwd, git = false) {
    for (const word of words) {
      const file = resolveWord(word, dir, known);
      if (!file) throw new ParseError("unknown write target");
      if (git && word.text.startsWith(":")) throw new ParseError("unsupported Git pathspec");
      if (word.glob || ((git || (word.dynamic && !word.quoted)) && /[[*?]/.test(file))) {
        const matches = globTargets(file);
        if (!matches.length) throw new ParseError("unresolved write pattern");
        targets.push(...matches);
      } else targets.push(file);
    }
  }

  for (const words of tokenize(command)) {
    add(words.redirects);
    const docs = words.heredocs ?? [];
    for (const doc of docs) {
      if (!doc.quoted && doc.lines.some(line => /\$\(|`/.test(line))) {
        throw new ParseError("command substitution in a heredoc");
      }
    }
    let parts = splitCommand(words);
    if (!parts) {
      for (const { text, dynamic } of words) {
        const [, name, value] = /^(\w+)=(.*)$/s.exec(text) ?? [];
        if (name && !dynamic) known[name] = value;
        else if (name) delete known[name];
      }
      continue;
    }
    while (parts && path.basename(parts.cmd.text) === "timeout") {
      let duration = 0;
      while (parts.args[duration]?.text.startsWith("-")) {
        if (["-s", "-k", "--signal", "--kill-after"].includes(parts.args[duration++].text)) duration++;
      }
      if (!/^\d+(\.\d+)?[smhd]?$/.test(parts.args[duration]?.text)) throw new ParseError("unknown timeout command");
      parts = splitCommand(parts.args.slice(duration + 1));
    }
    if (!parts) continue;
    const name = path.basename(parts.cmd.text);
    const { args } = parts;
    const body = docs.at(-1)?.lines.join("\n");

    if (name === "cd" || name === "pushd") {
      resolveCd(ctx, args.map((word) => expand(word, ctx.cwd, known)));
    } else if (SHELLS.has(name)) {
      const flag = args.findIndex((word) => /^-\w*c$/.test(word.text));
      const script = flag === -1 ? body : args[flag + 1]?.text;
      if (script) targets.push(...writeTargets(script, ctx.cwd, known, earlier.concat(targets)));
    } else if (name === "apply_patch") {
      const patch = body ?? args[0]?.text;
      if (!ctx.cwd || !patch || (body ? !docs.at(-1).quoted && body.includes("$") : args[0]?.dynamic)) {
        throw new ParseError("unresolved patch input");
      }
      try {
        targets.push(...patchTargets(patch, ctx.cwd));
      } catch {
        throw new ParseError("invalid patch input");
      }
    } else if (name === "find") {
      if (args.some((arg, i) => arg.text === "-exec"
        ? !isFindListing(args, i + 1)
        : ["-delete", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"].includes(arg.text))) {
        throw new ParseError("find selects targets at runtime");
      }
    } else if (name === "xargs") {
      const tool = args.find(arg => !arg.text.startsWith("-") && !/^\d+$/.test(arg.text));
      if (tool && !["echo", "cat", "printf", "ls", "wc"].includes(path.basename(tool.text))) {
        throw new ParseError("xargs selects targets at runtime");
      }
    } else if (name === "truncate") {
      add(operands(withoutValues(args, ["-s", "--size", "-r", "--reference"])));
    } else if (EVERY_OPERAND.has(name)) {
      add(operands(args));
    } else if (LAST_OPERAND.has(name)) {
      const t = args.findIndex((word) => word.text === "-t" || word.text === "--target-directory");
      add(t === -1 ? operands(args).slice(-1) : args.slice(t + 1, t + 2));
    } else if (IN_PLACE_EDITORS.has(name)) {
      if (args.some((word) => /^(-\w*i|--in-place)/.test(word.text))) {
        add(operands(args).filter((word) => {
          const file = resolveWord(word, ctx.cwd, known);
          return !file || fs.existsSync(file) || word.glob;
        }));
      }
    } else if (name === "dd") {
      add(args.filter((w) => w.text.startsWith("of=")).map((w) => ({ ...w, text: w.text.slice(3) })));
    } else if (name === "git") {
      const git = gitCommand(args, ctx.cwd, known);
      add(gitOperands(git.args, git.cwd), git.cwd, true);
      const params = git.args.map(word => expand(word, git.cwd, known));
      if (["stash", "clean", "reset", "apply"].includes(params[0]?.text) && params.some(arg => arg.dynamic)) {
        throw new ParseError("unresolved Git arguments", params[0].text === "apply" ? PATCH_ADVICE : undefined);
      }
      targets.push(...wholeTreeTargets(params.map(word => word.text), git.cwd, earlier.concat(targets)));
    }
  }
  return targets;
}

function withoutValues(args, options) {
  const result = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i].text === "--") return result.concat(args.slice(i));
    if (options.includes(args[i].text)) i++;
    else result.push(args[i]);
  }
  return result;
}

// Git's -C affects this command only, including repeated relative changes.
function gitCommand(args, cwd, known) {
  let i = 0;
  while (i < args.length && args[i].text.startsWith("-")) {
    const flag = args[i++];
    if (flag.text.startsWith("-C")) {
      const dir = flag.text === "-C" ? args[i++] : { ...flag, text: flag.text.slice(2) };
      if (dir?.text !== "") cwd = dir && !dir.glob ? resolveWord(dir, cwd, known) : null;
    } else if (flag.text === "-c" || flag.text === "--config-env") i++;
  }
  return { args: args.slice(i), cwd };
}

function gitOperands(args, cwd) {
  const rest = args.slice(1);
  const has = (option) => rest.some((word) => word.text === option);
  switch (args[0]?.text) {
    case "mv":
      return operands(rest);
    case "rm":
      return has("--cached") ? [] : operands(rest);
    case "restore":
      if ((has("--staged") || has("-S")) && !has("--worktree") && !has("-W")) return [];
      if (rest.some(w => w.text.startsWith("--pathspec-from-file"))) throw new ParseError("indirect Git paths");
      return operands(withoutValues(rest, ["-s", "--source"]));
    case "checkout": {
      if (rest.some(w => w.text.startsWith("--pathspec-from-file"))) throw new ParseError("indirect Git paths");
      const dashes = rest.findIndex((word) => word.text === "--");
      if (dashes !== -1) return rest.slice(dashes + 1);
      if (has("-b") || has("-B") || has("--orphan")) return [];
      const files = operands(rest);
      if (files.length > 1 && files[0].text === "HEAD") return files.slice(1);
      if (files.length === 1 && cwd && !files[0].dynamic && !files[0].glob &&
          !fs.existsSync(path.resolve(cwd, files[0].text))) return [];
      return files;
    }
    default: return [];
  }
}

// A patch is read before the command runs, so one written by the same command is not there yet
// or still has its old content. The agent can solve that alone. The guard still checks the files
// the patch touches.
const PATCH_ADVICE = "The guard reads a patch before the command runs. Write it to a file in an earlier command, " +
  "check it with git apply --check, then run git apply with that literal path.";

// git commands that change many files at once: stash, clean, reset --hard and apply. Git itself
// is asked which files they would touch, so ordinary use stays open and only those files count.
function wholeTreeTargets(args, cwd, earlier) {
  const [sub, ...rest] = args;
  const has = (...options) => rest.some((arg) => options.includes(arg));
  let found;
  if (sub === "clean") {
    found = cleanPreview(cwd, rest);
    return found.map((file) => path.resolve(cwd, file));
  }
  if (sub === "stash") {
    const [action = "push", ...more] = rest;
    if (action === "pop" || action === "apply") {
      const ref = more.find((arg) => !arg.startsWith("-"));
      found = run(cwd, "stash", "show", "--name-only", "-z", "--include-untracked", ...(ref ? [ref] : []));
    } else if (action === "push" || action === "save" || action.startsWith("-")) {
      const dashes = rest.indexOf("--");
      const paths = dashes === -1 ? [] : rest.slice(dashes + 1);
      // Let Git resolve paths from cwd. An unrestricted stash includes the whole
      // repository (:/), even from a subfolder, without a Windows drive prefix.
      found = run(cwd, "diff", "--name-only", "-z", "HEAD", "--", ...paths);
      if (has("-u", "--include-untracked", "-a", "--all")) {
        const where = paths.length > 0 ? paths : [":/"];
        const excludes = has("-a", "--all") ? [] : ["--exclude-standard"];
        found.push(...run(cwd, "ls-files", "-z", "--others", ...excludes, "--full-name", "--", ...where));
      }
    } else {
      return [];
    }
  } else if (sub === "reset" && has("--hard", "--merge", "--keep")) {
    const commit = rest.find((arg) => !arg.startsWith("-"));
    found = run(cwd, "diff", "--name-only", "-z", commit ?? "HEAD", "--");
  } else if (sub === "apply") {
    found = patchPreview(cwd, rest, earlier);
  } else {
    return [];
  }
  // Git reports names from the repository root. Walk up from cwd so Git and
  // Node cannot disagree on the short and long forms of a Windows folder.
  if (found.length === 0) return [];
  const root = path.resolve(cwd, run(cwd, "rev-parse", "--show-cdup")[0] ?? ".");
  return found.map((file) => path.join(root, file));
}

// Construct previews from known options. Never let caller flags turn a
// preview into a write, silence the file list or create an auxiliary file.
function cleanPreview(cwd, args) {
  const flags = [], paths = [];
  let dryRun = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      paths.push(...args.slice(i + 1));
      break;
    }
    if (!arg.startsWith("-")) paths.push(arg);
    else if (arg === "--dry-run") dryRun = true;
    else if (["--force", "--interactive", "--quiet"].includes(arg)) continue;
    else if (/^-[dfinqxX]+$/.test(arg)) {
      if (arg.includes("n")) dryRun = true;
      for (const flag of arg.slice(1)) if ("dxX".includes(flag)) flags.push("-" + flag);
    } else if ((arg === "-e" || arg === "--exclude") && i + 1 < args.length) {
      flags.push("--exclude=" + args[++i]);
    } else if (arg.startsWith("--exclude=")) flags.push(arg);
    else throw new ParseError("unsupported git clean option");
  }
  if (dryRun) return [];
  return run(cwd, "clean", "-n", ...flags, "--", ...paths).map((line) => {
    const file = /^Would (?:remove|skip repository) (.+)$/.exec(line)?.[1];
    if (!file || file.startsWith('"')) throw new ParseError("unexpected git clean output");
    return file;
  });
}

function patchPreview(cwd, args, earlier) {
  const flags = [], patches = [];
  let preview = false, apply = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") {
      patches.push(...args.slice(i + 1));
      break;
    }
    if (!arg.startsWith("-")) patches.push(arg);
    else if (arg === "--apply") apply = true;
    else if (["--check", "--stat", "--numstat", "--summary"].includes(arg)) preview = true;
    else if (["--cached", "--index", "-3", "--3way", "-v", "--verbose", "-q", "--quiet"].includes(arg)) continue;
    else if (["-R", "--reverse", "--recount", "--unidiff-zero", "--binary"].includes(arg) ||
             /^-p\d+$/.test(arg) || /^--(directory|include|exclude|whitespace)=/.test(arg)) flags.push(arg);
    else throw new ParseError("unsupported git apply option");
  }
  if (preview && !apply) return [];
  if (!patches.length || patches.includes("-")) throw new ParseError("git apply has no patch file", PATCH_ADVICE);
  if (cwd !== null && patches.some((patch) => isWritten(path.resolve(cwd, nativePath(patch)), earlier))) {
    throw new ParseError("the same command changes the patch before applying it", PATCH_ADVICE);
  }
  return run(cwd, "apply", "--numstat", "-z", ...flags, "--", ...patches).map((entry) => {
    const file = /^(?:\d+|-)\t(?:\d+|-)\t(.+)$/s.exec(entry)?.[1];
    if (!file) throw new ParseError("unexpected git apply output");
    return file;
  });
}

// Whether one of the written paths is this file or a folder above it. File numbers are compared,
// so links and names that differ only in letter case count as the same file.
function isWritten(file, written) {
  if (!fileId(file)) return false;
  const ids = new Set(written.map(fileId).filter(Boolean));
  return [file, fs.realpathSync(file)].some((start) => {
    for (let p = start; ; p = path.dirname(p)) {
      if (ids.has(fileId(p))) return true;
      if (p === path.dirname(p)) return false;
    }
  });
}

function fileId(p) {
  try {
    const { dev, ino } = fs.statSync(p, { bigint: true });
    return `${dev}:${ino}`;
  } catch {
    return null;
  }
}

// An unsuccessful inspection is never evidence that no files would change.
function run(cwd, ...args) {
  if (cwd === null) throw new ParseError("the folder of this git command is not known");
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.quotePath=false", ...args], {
    cwd, encoding: "utf8", env: { ...process.env, LC_ALL: "C" }, timeout: 5000,
  });
  if (result.error || result.status !== 0) {
    throw new ParseError(`git ${args[0]} inspection failed`, args[0] === "apply" ? PATCH_ADVICE : undefined);
  }
  if (args[0] === "clean" || args[0] === "rev-parse") return result.stdout.split(/\r?\n/).filter(Boolean);
  if (result.stdout && !result.stdout.endsWith("\0")) throw new ParseError("incomplete Git file list");
  return result.stdout.split("\0").filter(Boolean);
}

function operands(args) {
  const dashes = args.findIndex((word) => word.text === "--");
  if (dashes !== -1) return [...operands(args.slice(0, dashes)), ...args.slice(dashes + 1)];
  return args.filter((word) => word.text !== "" && !word.text.startsWith("-"));
}

function expand(word, cwd, known) {
  if (!word.dynamic) return word;
  const text = word.text.replace(/\$(?:\{(\w+)\}|(\w+))/g, (whole, braced, plain) => {
    const name = braced ?? plain;
    if (name === "PWD") return cwd ?? whole;
    return Object.hasOwn(known, name) ? known[name] : whole;
  });
  return { ...word, text, dynamic: /[$`]/.test(text) };
}

// null when the path cannot be known, such as "$FILE" or a relative path after "cd $DIR".
function resolveWord(word, cwd, known) {
  const resolved = expand(word, cwd, known);
  if (resolved.dynamic || !resolved.text) return null;
  const text = nativePath(resolved.text);
  if (text === "~" || text.startsWith("~/")) return path.join(os.homedir(), text.slice(1));
  if (path.isAbsolute(text)) return path.normalize(text);
  return cwd === null ? null : path.resolve(cwd, text);
}

module.exports = { writeTargets };
