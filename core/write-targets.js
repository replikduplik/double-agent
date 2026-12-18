// Finds the files a bash command writes, moves or deletes. It knows the common forms only:
// a script that writes files by itself (npm run format, node build.js) is not seen.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ParseError, tokenize, splitCommand, resolveCd, nativePath } = require("./shell.js");

const EVERY_OPERAND = new Set(["rm", "rmdir", "unlink", "shred", "touch", "mkdir", "truncate", "tee", "mv"]);
const LAST_OPERAND = new Set(["cp", "install", "ln", "rsync"]);
const IN_PLACE_EDITORS = new Set(["sed", "gsed", "perl"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);

// Returns absolute paths. Throws ParseError when the command cannot be read.
function writeTargets(command, cwd, vars = {}) {
  const ctx = { cwd, home: os.homedir() };
  const known = { HOME: os.homedir(), ...vars };
  const targets = [];

  const add = (words) => {
    for (const word of words) {
      const file = resolveWord(word, ctx.cwd, known);
      if (file) targets.push(file);
    }
  };

  for (const words of tokenize(command)) {
    add(words.redirects);
    const parts = splitCommand(words);
    if (!parts) {
      for (const { text, dynamic } of words) {
        const [, name, value] = /^(\w+)=(.*)$/s.exec(text) ?? [];
        if (name && !dynamic) known[name] = value;
      }
      continue;
    }
    const name = path.basename(parts.cmd.text);
    const { args } = parts;

    if (name === "cd" || name === "pushd") {
      resolveCd(ctx, args.map((word) => expand(word, ctx.cwd, known)));
    } else if (SHELLS.has(name)) {
      const flag = args.findIndex((word) => /^-\w*c$/.test(word.text));
      const script = args[flag + 1];
      if (flag !== -1 && script && ctx.cwd) targets.push(...writeTargets(script.text, ctx.cwd, known));
    } else if (EVERY_OPERAND.has(name)) {
      add(operands(args));
    } else if (LAST_OPERAND.has(name)) {
      const t = args.findIndex((word) => word.text === "-t" || word.text === "--target-directory");
      add(t === -1 ? operands(args).slice(-1) : args.slice(t + 1, t + 2));
    } else if (IN_PLACE_EDITORS.has(name)) {
      // Operands also hold the edit script and the backup suffix; the files are the ones that exist
      // or have an unquoted wildcard; a quoted one, as in 's/a.*/b/', belongs to the script.
      if (args.some((word) => /^(-\w*i|--in-place)/.test(word.text))) {
        add(operands(args).filter((word) => {
          const file = resolveWord(word, ctx.cwd, known);
          return file !== null && (fs.existsSync(file) || word.glob);
        }));
      }
    } else if (name === "dd") {
      add(args.filter((w) => w.text.startsWith("of=")).map((w) => ({ ...w, text: w.text.slice(3) })));
    } else if (name === "git") {
      add(gitOperands(args));
      targets.push(...wholeTreeTargets(args.map((word) => word.text), ctx.cwd));
    }
  }
  return targets;
}

function gitOperands(args) {
  const sub = args.findIndex((word) => /^(mv|rm|restore|checkout)$/.test(word.text));
  // Global options such as "-C dir" change where paths start; those are rare enough to skip.
  if (sub !== 0) return [];
  const rest = args.slice(1);
  const has = (option) => rest.some((word) => word.text === option);
  switch (args[0].text) {
    case "mv":
      return operands(rest);
    case "rm":
      return has("--cached") ? [] : operands(rest);
    case "restore":
      return has("--staged") && !has("--worktree") ? [] : operands(rest);
    default: {
      // "git checkout name" switches branches; only paths after "--" are files.
      const dashes = rest.findIndex((word) => word.text === "--");
      return dashes === -1 ? [] : rest.slice(dashes + 1);
    }
  }
}

// git commands that change many files at once: stash, clean, reset --hard and apply. Git itself
// is asked which files they would touch, so ordinary use stays open and only those files count.
function wholeTreeTargets(args, cwd) {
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
        found.push(...run(cwd, "ls-files", "-z", "--others", "--exclude-standard", "--full-name", "--", ...where));
      }
    } else {
      return [];
    }
  } else if (sub === "reset" && has("--hard", "--merge", "--keep")) {
    const commit = rest.find((arg) => !arg.startsWith("-"));
    found = run(cwd, "diff", "--name-only", "-z", commit ?? "HEAD", "--");
  } else if (sub === "apply") {
    found = patchPreview(cwd, rest);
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

function patchPreview(cwd, args) {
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
  if (!patches.length || patches.includes("-")) throw new ParseError("give git apply a patch file");
  return run(cwd, "apply", "--numstat", "-z", ...flags, "--", ...patches).map((entry) => {
    const file = /^(?:\d+|-)\t(?:\d+|-)\t(.+)$/s.exec(entry)?.[1];
    if (!file) throw new ParseError("unexpected git apply output");
    return file;
  });
}

// An unsuccessful inspection is never evidence that no files would change.
function run(cwd, ...args) {
  if (cwd === null) throw new ParseError("the folder of this git command is not known");
  const result = spawnSync("git", ["--no-optional-locks", "-c", "core.quotePath=false", ...args], {
    cwd, encoding: "utf8", env: { ...process.env, LC_ALL: "C" },
  });
  if (result.error || result.status !== 0) throw new ParseError(`git ${args[0]} inspection failed`);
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
  return { text, dynamic: /[$`]/.test(text) };
}

// null when the path cannot be known, such as "$FILE" or a relative path after "cd $DIR".
function resolveWord(word, cwd, known) {
  const text = nativePath(expand(word, cwd, known).text);
  if (text === "" || /^[$`]/.test(text)) return null;
  if (text === "~" || text.startsWith("~/")) return path.join(os.homedir(), text.slice(1));
  if (path.isAbsolute(text)) return path.normalize(text);
  return cwd === null ? null : path.resolve(cwd, text);
}

module.exports = { writeTargets };
