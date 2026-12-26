// In Claude Code, text the agent writes before a dialog can reach the user cut short. What they must
// read before choosing therefore ends the agent's message, with the question and its numbered
// options below it. This finds that question and the option a typed reply picks.
const { fileTail } = require("./file-tail.js");
const { normalize } = require("./status.js");

const OPTION = /^(\d+)[.)]\s+(.+)$/;

// Returns { question, options, id } if nothing but this reply followed the agent's question.
function lastQuestion({ transcript_path: file, prompt }) {
  if (!file || typeof prompt !== "string") return;
  let text;
  try {
    text = fileTail(file);
  } catch {
    // Without the record a number means nothing, and the agent asks again.
    return;
  }
  const said = [];
  let id, own = false;
  for (const line of text.trimEnd().split("\n").reverse()) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      // The tail can start in the middle of a line.
      break;
    }
    if (row.isSidechain || row.isMeta) continue;
    if (row.type === "assistant") {
      if (id && row.message.id !== id) break;
      id = row.message.id;
      said.unshift(...texts(row));
    } else if (row.type === "user") {
      if (id) break;
      // The reply itself may already be in the record.
      if (own || texts(row).join("\n").trim() !== prompt.trim()) return;
      own = true;
    }
  }
  const asked = numberedQuestion(said.join("\n"));
  return asked && id && { ...asked, id };
}

function texts({ message }) {
  const content = message?.content;
  if (typeof content === "string") return [content];
  return Array.isArray(content) ? content.filter(b => b.type === "text").map(b => b.text) : [];
}

function numberedQuestion(text) {
  const lines = text.split("\n").map(line => line.trim()).filter(Boolean);
  const last = lines.findLastIndex(line => OPTION.test(line));
  let first = last;
  while (first > 0 && OPTION.test(lines[first - 1])) first--;
  if (last - first < 1 || first < 1) return;
  const rows = lines.slice(first, last + 1).map(line => OPTION.exec(line));
  if (rows.some(([, number], i) => Number(number) !== i + 1)) return;
  return { question: lines[first - 1].replace(/^\*\*(.+)\*\*$/, "$1"), options: rows.map(([, , label]) => plain(label)) };
}

// A label may stand in code or bold type, with an explanation after it.
function plain(label) {
  return (/^`([^`]+)`/.exec(label) ?? /^\*\*(.+?)\*\*/.exec(label))?.[1].replace(/^`(.+)`$/, "$1") ?? label;
}

function pickOption({ options }, reply) {
  const same = text => normalize(text).replaceAll("’", "'").replace(/[.!)]+$/, "");
  const wanted = same(reply);
  return /^\d+$/.test(wanted) ? options[Number(wanted) - 1] : options.find(label => same(label) === wanted);
}

module.exports = { lastQuestion, pickOption };
