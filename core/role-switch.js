// How the user switches roles in words. Only the user's own message or answer counts: the agent
// may offer a switch but never make it.

// A message that starts with "idea:" or "build:". Only the very start counts, so a question
// about the roles never switches them. Returns { role, word } or undefined.
function roleFromPrefix(prompt) {
  const word = /^\s*(\p{L}+):/u.exec(prompt)?.[1].toLowerCase();
  return word === "idea" || word === "build" ? { role: word, word } : undefined;
}

// The option "Switch to idea" or "Switch to build" picked in a question. The agent may add a
// mark such as "(Recommended)" to the option.
function roleFromAnswer(answer) {
  return /^switch to (idea|build)(\s*\([^)]*\))?$/i.exec(String(answer).trim())?.[1].toLowerCase();
}

module.exports = { roleFromAnswer, roleFromPrefix };
