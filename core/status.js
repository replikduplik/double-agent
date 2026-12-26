// The one reading of project/status.md: which rows are open, where they link and what their note
// says. Session start, acceptance and the handover check all use it. hooks/register.tsx cannot
// import it, so it repeats the pattern; tests compare both.
const path = require("node:path");

// Lines such as "- [ ] [Title](briefs/file.md): phase 2 next".
const OPEN_ITEM = /^\s*- \[ \] \[([^\]]+)\]\(([^)\s]+\.md)\)(.*)$/gm;
const PENDING = /^(?:awaiting user acceptance|kullanıcı (?:kabulü|onayı) bekleniyor)[.!]?$/u;
// Work on a brief can only be reviewed, renamed or withdrawn under these headings.
const OPEN_SECTIONS = new Set(["## open briefs", "## açık işler"]);

const normalize = (text) => text.normalize("NFC").toLowerCase().replaceAll("i\u0307", "i").trim();

// Links are relative to project/. A malformed encoding is reported at session start; keep it as it is.
function linkedFile(link) {
  let name = link;
  try {
    name = decodeURI(link);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
  }
  return path.posix.join("project", name);
}

// line counts from 1. section is the normalized "## " heading above the row.
function openItems(text) {
  const items = [];
  let section = "";
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (/^##\s/.test(line)) section = normalize(line);
    const match = line.matchAll(OPEN_ITEM).next().value;
    if (!match) continue;
    const [, title, link, rest] = match;
    // The agent sometimes puts the whole note in brackets.
    const note = rest.replace(/^[\s:;,.–—-]+/, "").trim().replace(/^\((.+)\)$/, "$1");
    items.push({
      title, link, file: linkedFile(link), note, section, line: index + 1,
      pending: PENDING.test(normalize(note)),
      unstarted: !rest.trim() && OPEN_SECTIONS.has(section),
    });
  }
  return items;
}

const openBriefs = (text) => openItems(text).filter(({ file }) => file.startsWith("project/briefs/"));

module.exports = { OPEN_ITEM, OPEN_SECTIONS, normalize, openBriefs, openItems };
