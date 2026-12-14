// Finds the files a bash command writes, moves or deletes. It knows the common forms only:
// a script that writes files by itself (npm run format, node build.js) is not seen.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { tokenize, splitCommand, resolveCd } = require("./shell.js");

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
  const { text } = expand(word, cwd, known);
  if (text === "" || /^[$`]/.test(text)) return null;
  if (text === "~" || text.startsWith("~/")) return path.join(os.homedir(), text.slice(1));
  if (path.isAbsolute(text)) return path.normalize(text);
  return cwd === null ? null : path.resolve(cwd, text);
}

module.exports = { writeTargets };
