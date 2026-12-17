# Writing the brief and handing it over

Write only what the summary said. The user's yes turns your proposals into decisions, so write them without the mark. Goals, reasons and rules come from the user: if the reason for a decision was never given, ask for it instead of making one up, and do not widen a decision to cases that were not discussed.

## Files
- `project/briefs/YYYY-MM-DD-short-title.md`, in the language `CLAUDE.md` names for project files, otherwise the user's, with the section names in English as given here: Goal (what and why), Where it touches (the parts of the product and code it reaches and the limits you found there, read from the code, without choosing how to build it), Scope, Out of scope, Done when (checks someone can run or see), Later (ideas that came up but were not decided, only if any), Open questions (only if any are left). With phases, Scope and Done when move into a `## Phases` section, one `### 1. Title` per phase, then "After this:" (what the user can do), "Why now:" (from phase 2 on) and its own "Done when". No implementation steps; a sketch the user agreed to may go in. If it rests on a decision or an earlier brief, link it on the first line: `Based on: [003](../decisions/003-short-title.md)`.
- `project/decisions/NNN-short-title.md` only for a choice that outlives this task: the decision, the reason, the rejected option. Never rewrite an old decision; add a new one and note "replaced by NNN" in the old one.
- Add the brief to "Open briefs" in `project/status.md`, creating the section if needed, exactly in this form: `- [ ] [Search filter](briefs/2026-12-14-search-filter.md)`
- `project/ideas.md`, one line per idea kept for some day, creating the file if needed.

If this answers an open question, link the question file on the "Based on" line of the new decision or brief (`../../docs/questions/…`) and remove its line from "Open questions" in `project/status.md`. Leave the question file as it is; you cannot write there. Remove an `Ideas:` line only when every idea in it has its place. A question the user drops needs no file.

Links point from the newer file to the older one. Do not edit an old file to link it forward; the "replaced by" note is the only exception.

`project/status.md` describes only the present: what the project is, open briefs, open questions. No history and no list of finished work. `project/wiki/` describes how the product works today; the build agent updates it with the code, so do not write planned behaviour there. Correct a page only when the user confirms that it is wrong and the product is right.

## Check with fresh eyes
Have every brief checked, whatever its size; work too small for this check needs no brief. Start one subagent per brief. Give it only the path of the brief, not what was discussed, and ask: "You have to build this. Read the brief, what it links to and the code it touches. Do not write anything. What would you have to ask before you start? List only questions whose answer changes what gets built."

Answer what this conversation or the project already settles in the brief. Leave how to build it to the build agent. Ask the user the rest in one message, with your proposal for each, then update the brief. Do this check once.

## Commit
After the check, or right after writing when there is no brief, commit the files you wrote, unless the user said not to. Stage only those files, by path, and commit them alone, in the project's commit style, such as `docs: brief for search filter`. A committed brief is safe from a stash or a clean-up and can be seen from every worktree. If one of the files also holds changes that are not yours, such as other lines in `project/status.md`, say so and ask first. Skip this if the project is not a git repository or git ignores `project/`.

## Hand over
When the brief is ready, ask the user how to go on, with your question tool if you have one: build it here, or in a new session, which will announce the brief. Recommend building here for a small task and a new session for a large one, because it starts without this conversation. Label the option to build here exactly `Switch to build`, in English: when the user picks it, the role changes by itself and you get the build agent's instructions. Without the tool, they press "Switch to build" above the prompt or start a message with `build:`. Only their choice switches the role.

If they pick a new session and you have a tool that starts a separate session, start it yourself: in this same folder, or in a separate worktree only if the user asks for one and the brief is committed, since a worktree sees only committed files; with a first message that asks to build the brief and names its path. It starts as the build agent. Without such a tool, tell them to open one in this project.
