// Bash command parsing: splits a command into words, redirections and nested commands.
const path = require("node:path");

// ---------------------------------------------------------------------------
// Shell tokenizer
// ---------------------------------------------------------------------------
// Splits a bash command into segments (simple commands) made of words.
// Handles quotes, escapes, comments, operators, redirections, heredocs and
// command substitution. Commands inside $(...), `...`, <(...) are returned as
// extra segments. Not handled: sh -c "...", eval, aliases.

// advice says what the agent should do instead, when the general advice in guard.js does not fit.
class ParseError extends Error {
  constructor(message, advice) {
    super(message);
    this.advice = advice;
  }
}

function tokenize(src) {
  const segments = [];
  parse(src, 0, false, segments);
  return segments;
}

// Returns the index right after the closing ')' when stopAtParen is true.
function parse(src, start, stopAtParen, segments) {
  const n = src.length;
  let words = [];
  let cur = null; // { text, dynamic, glob }; glob: has an unquoted wildcard
  let expect = null; // null | 'redirect' | 'heredoc' | 'heredoc-strip'
  // Output redirect targets of the current segment (> file, >> file, &> file),
  // exposed as segment.redirects. fd duplications like 2>&1 are not targets.
  let redirects = [];
  let redirectOut = false;
  let redirectDup = false;
  let pendingHeredocs = [];
  let depth = 0;
  let i = start;

  const startWord = () => {
    if (!cur) cur = { text: "", dynamic: false };
  };
  const endWord = () => {
    if (!cur) return;
    if (expect === "redirect") {
      if (redirectOut && !(redirectDup && /^(\d+|-)$/.test(cur.text))) redirects.push(cur);
      expect = null;
    } else if (expect === "heredoc" || expect === "heredoc-strip") {
      const doc = { delim: cur.text, strip: expect === "heredoc-strip", quoted: cur.quoted, lines: [] };
      (words.heredocs ??= []).push(doc);
      pendingHeredocs.push(doc);
      expect = null;
    } else {
      words.push(cur);
    }
    cur = null;
  };
  const endSegment = () => {
    endWord();
    if (words.length || redirects.length) {
      words.redirects = redirects;
      segments.push(words);
    }
    words = [];
    redirects = [];
  };
  const consumeHeredocs = () => {
    // i points at the newline that ends the command line.
    for (const h of pendingHeredocs) {
      for (;;) {
        if (i >= n) throw new ParseError("unterminated heredoc");
        const lineStart = i + 1;
        let lineEnd = src.indexOf("\n", lineStart);
        if (lineEnd === -1) lineEnd = n;
        let line = src.slice(lineStart, lineEnd);
        if (h.strip) line = line.replace(/^\t+/, "");
        i = lineEnd;
        if (line === h.delim) break;
        h.lines.push(line);
      }
    }
    pendingHeredocs = [];
  };
  // Parses a nested command ($(...), <(...)) starting after '('.
  const nested = (from) => parse(src, from, true, segments);

  while (i < n) {
    const c = src[i];

    if (c === " " || c === "\t") {
      endWord();
      i++;
      continue;
    }
    if (c === "\n") {
      endSegment();
      consumeHeredocs();
      i++;
      continue;
    }
    if (c === "\\") {
      if (src[i + 1] === "\n") {
        i += 2;
        continue;
      }
      startWord();
      cur.quoted = true;
      if (i + 1 < n) cur.text += src[i + 1];
      i += 2;
      continue;
    }
    if (c === "'") {
      startWord();
      cur.quoted = true;
      const end = src.indexOf("'", i + 1);
      if (end === -1) throw new ParseError("unterminated single quote");
      cur.text += src.slice(i + 1, end);
      i = end + 1;
      continue;
    }
    if (c === "\"") {
      startWord();
      cur.quoted = true;
      i++;
      for (;;) {
        if (i >= n) throw new ParseError("unterminated double quote");
        const d = src[i];
        if (d === "\"") {
          i++;
          break;
        }
        if (d === "\\") {
          const e = src[i + 1];
          if (e === "\n") {
            i += 2;
          } else if (e === "$" || e === "`" || e === "\"" || e === "\\") {
            cur.text += e;
            i += 2;
          } else {
            cur.text += d;
            i++;
          }
          continue;
        }
        if (d === "$" && src[i + 1] === "(") {
          cur.dynamic = true;
          cur.text += "$(...)";
          i = nested(i + 2);
          continue;
        }
        if (d === "`") {
          cur.dynamic = true;
          cur.text += "`...`";
          i = backtick(src, i, segments);
          continue;
        }
        if (d === "$") cur.dynamic = true;
        cur.text += d;
        i++;
      }
      continue;
    }
    if (c === "$") {
      startWord();
      if (src[i + 1] === "'") {
        // ANSI-C quoting: $'...'
        let j = i + 2;
        while (j < n && src[j] !== "'") j += src[j] === "\\" ? 2 : 1;
        if (j >= n) throw new ParseError("unterminated $' quote");
        cur.text += src.slice(i + 2, j);
        i = j + 1;
        continue;
      }
      cur.dynamic = true;
      if (src[i + 1] === "(") {
        cur.text += "$(...)";
        i = nested(i + 2);
        continue;
      }
      cur.text += "$";
      i++;
      continue;
    }
    if (c === "`") {
      startWord();
      cur.dynamic = true;
      cur.text += "`...`";
      i = backtick(src, i, segments);
      continue;
    }
    if (c === "#" && !cur) {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === ";") {
      endSegment();
      i++;
      continue;
    }
    if (c === "&") {
      if (src[i + 1] === ">") {
        // &> or &>> redirect
        endWord();
        i += src[i + 2] === ">" ? 3 : 2;
        expect = "redirect";
        redirectOut = true;
        redirectDup = false;
        continue;
      }
      endSegment();
      i += src[i + 1] === "&" ? 2 : 1;
      continue;
    }
    if (c === "|") {
      endSegment();
      i += src[i + 1] === "|" || src[i + 1] === "&" ? 2 : 1;
      continue;
    }
    if (c === "<" || c === ">") {
      if (src[i + 1] === "(") {
        // process substitution
        endWord();
        i = nested(i + 2);
        continue;
      }
      if (cur && /^\d+$/.test(cur.text) && !cur.dynamic) cur = null; // fd number
      else endWord();
      if (c === "<" && src[i + 1] === "<") {
        if (src[i + 2] === "<") {
          i += 3;
          expect = "redirect"; // here-string
          redirectOut = false;
        } else if (src[i + 2] === "-") {
          i += 3;
          expect = "heredoc-strip";
        } else {
          i += 2;
          expect = "heredoc";
        }
        continue;
      }
      i++;
      redirectDup = src[i] === "&";
      if (src[i] === ">" || src[i] === "&" || src[i] === "|") i++;
      expect = "redirect";
      redirectOut = c === ">";
      continue;
    }
    if (c === "(") {
      endSegment();
      depth++;
      i++;
      continue;
    }
    if (c === ")") {
      endSegment();
      i++;
      if (depth > 0) {
        depth--;
        continue;
      }
      if (stopAtParen) return i;
      continue;
    }
    startWord();
    if ("*?{[".includes(c)) cur.glob = true;
    cur.text += c;
    i++;
  }

  if (stopAtParen) throw new ParseError("unterminated $(");
  endSegment();
  if (pendingHeredocs.length) throw new ParseError("missing heredoc body");
  return i;
}

function backtick(src, i, segments) {
  let j = i + 1;
  let inner = "";
  while (j < src.length && src[j] !== "`") {
    if (src[j] === "\\" && j + 1 < src.length) {
      inner += src[j + 1];
      j += 2;
    } else {
      inner += src[j];
      j++;
    }
  }
  if (j >= src.length) throw new ParseError("unterminated backtick");
  parse(inner, 0, false, segments);
  return j + 1;
}

// ---------------------------------------------------------------------------
// Command splitting and cd tracking
// ---------------------------------------------------------------------------

const PREFIX_WORDS = new Set([
  "{", "!", "then", "do", "else", "elif", "if", "while", "until",
  "time", "command", "builtin", "exec", "nohup", "env", "sudo",
]);
const OPTION_TAKING_PREFIX = new Set(["env", "sudo", "command", "time"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

// Splits a segment into env assignments, the command name and its args.
function splitCommand(words) {
  const env = {};
  let i = 0;
  let prev = null;
  while (i < words.length) {
    const w = words[i];
    if (ASSIGNMENT.test(w.text)) {
      const eq = w.text.indexOf("=");
      env[w.text.slice(0, eq)] = w;
    } else if (PREFIX_WORDS.has(w.text)) {
      prev = w.text;
    } else if (prev && OPTION_TAKING_PREFIX.has(prev) && w.text.startsWith("-")) {
      // option of env/sudo/command/time
    } else {
      break;
    }
    i++;
  }
  if (i >= words.length) return null;
  return { env, cmd: words[i], args: words.slice(i + 1) };
}

// Updates ctx.cwd (null = unknown) for a cd/pushd with the given args.
function resolveCd(ctx, args) {
  const rest = args.filter((w) => !(w.text.startsWith("-") && w.text !== "-"));
  if (rest.length === 0) {
    ctx.cwd = ctx.home || null;
    return;
  }
  const t = rest[0];
  if (t.dynamic || t.glob || t.text === "-") {
    ctx.cwd = null;
    return;
  }
  let target = t.text;
  if (target === "~" || target.startsWith("~/")) {
    if (!ctx.home) {
      ctx.cwd = null;
      return;
    }
    target = ctx.home + target.slice(1);
  } else if (target.startsWith("~")) {
    ctx.cwd = null;
    return;
  }
  target = nativePath(target);
  if (path.isAbsolute(target)) ctx.cwd = target;
  else ctx.cwd = ctx.cwd === null ? null : path.resolve(ctx.cwd, target);
}

// On Windows the shell is Git Bash, which names C:\Users as /c/Users. Node would read that as a
// folder on the current drive, outside the project, and the guard would let the write through.
function nativePath(text, platform = process.platform) {
  const drive = platform === "win32" && /^\/([a-zA-Z])(\/|$)/.exec(text);
  return drive ? `${drive[1].toUpperCase()}:\\${text.slice(3).replaceAll("/", "\\")}` : text;
}

module.exports = { tokenize, splitCommand, resolveCd, nativePath, ParseError };
