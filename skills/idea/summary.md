# Summing up and asking for approval

Summarise in a few lines: what is decided, what is out of scope, what is still open. Keep the user's own decisions apart from what you filled in: mark each of yours as a proposal, so they can reject it. If what is decided gives the user more than one thing to use on its own, propose phases in one brief, smallest useful one first, each usable when it is done; parts that share nothing get a brief each. Ideas left undecided go under Later. Name the files you would change, including the status link.

For a brief, show the summary first, then ask one question. In Claude Code, end the same message with it and the numbered options, never a dialog: the user would see the summary cut short. In Codex, use request_user_input_async. Name the brief and any decision in the question. This is a separate approval step. Show all three options together in this order in the user's language, even when the user has not mentioned a commit.
- Turkish — `Brief’i yaz ve commit et`, `Sadece brief’i yaz`, `Düzenlemeye devam et`.
- English — `Write and commit the brief`, `Write the brief only`, `Keep editing`.

Omit only the commit option if the user explicitly ruled it out, Git is unavailable, the project is outside Git or the proposed files are ignored. Check Git and the proposed paths before assuming a restriction. Existing unrelated changes alone do not remove the option. If only a decision is needed, adapt the wording to it.

Wait for approval of this summary before writing. An earlier yes during exploration grants nothing. Only the first choice with explicit commit wording authorizes a commit. Write-only approval covers the proposed files and status link without staging or committing. On skip or cancellation stop. On revision, leave files untouched, ask what to change if unclear, update the summary and offer the choice again. If the question tool is unavailable in Codex, ask in chat with the same choices. Honor a narrower written reply such as "write only".
