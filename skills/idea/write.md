# Writing the brief and handing it over

Before editing, note earlier changes in the files you will touch. Write only what the summary said. Approval of the summary turns your proposals into decisions, so write them without the mark. Goals, reasons and rules come from the user: if the reason for a decision was never given, ask for it instead of making one up, and do not widen a decision to cases that were not discussed.

## Files
- `project/briefs/YYYY-MM-DD-short-title.md`, in the language `CLAUDE.md` names for project files, otherwise the user's, with the section names in English as given here: Goal (what and why), Where it touches (the parts of the product and code it reaches and the limits you found there, read from the code, without choosing how to build it), Scope, Out of scope, Done when (checks someone can run or see), Later (ideas that came up but were not decided, only if any), Open questions (only if any are left). With phases, Scope and Done when move into a `## Phases` section, one `### 1. Title` per phase, then "After this:" (what the user can do), "Why now:" (from phase 2 on) and its own "Done when". No implementation steps; a sketch the user agreed to may go in. If it rests on a decision or an earlier brief, link it on the first line: `Based on: [003](../decisions/003-short-title.md)`.
- `project/decisions/NNN-short-title.md` only for a choice that outlives this task: the decision, the reason, the rejected option. Never rewrite an old decision; add a new one and note "replaced by NNN" in the old one.
- Append each new brief to the end of "Open briefs" in `project/status.md` unless the user specifies a position. Create the section if needed. Update an existing link in place without duplicating it. Use this format: `- [ ] [Search filter](briefs/2026-12-14-search-filter.md)`
- `project/ideas.md`, one line per idea kept for some day, creating the file if needed.

If this answers an open question, link the question file on the "Based on" line of the new decision or brief (`../../docs/questions/…`) and remove its line from "Open questions" in `project/status.md`. Leave the question file as it is; you cannot write there. Remove an `Ideas:` line only when every idea in it has its place. A question the user drops needs no file.

Links point from the newer file to the older one. Do not edit an old file to link it forward; the "replaced by" note is the only exception.

`project/status.md` describes only the present: what the project is, open briefs, open questions. No history and no list of finished work. `project/wiki/` describes how the product works today; the build agent updates it with the code, so do not write planned behaviour there. Correct a page only when the user confirms that it is wrong and the product is right.

## Check with fresh eyes
Have every brief checked, whatever its size; work too small for this check needs no brief. Start one subagent per brief. Give it only the path of the brief, not what was discussed, and ask: "You have to build this. Read the brief, what it links to and the code it touches. Do not write anything. What would you have to ask before you start? List only questions whose answer changes what gets built."

Wait for the review. Account for every finding once. Put answers supported by the conversation or project in the brief. Leave implementation choices to Build. For each unresolved product choice, ask the user with a proposal and a concrete example, then update the brief. If two rules interact, show their combined result. Before committing or offering Build, check each finding against the updated brief. If a product question remains, the reviewer is unavailable or the review fails, report what remains and stop. Never infer approval from silence.

## Commit
For write-only approval, leave the files unstaged and skip to handover only after resolving the review. If the user requested a commit, it is required for handover unless they explicitly withdraw that request.

Read and follow `../commit-scope.md` relative to this file before staging.

1. After review, record the full starting commit with `git rev-parse --verify HEAD` before staging. Use `unborn` only for a confirmed repository with no commits. Ask only about changes whose scope is unclear. After clarification, if the existing brief is already linked as open in Git, leave an unchanged link alone and verify the amended brief itself. For a partial status edit, use interactive `git add -p -- project/status.md` if available. Select only the new link. Never stage the entire file with unrelated edits or pipe a patch to `git apply`. If you cannot safely isolate the edit, stop.
2. Stage only the approved changes, check the staged diff and commit in the project's style, such as `docs: brief for search filter`. Run staging and commit separately. If the sandbox blocks an authorized Git operation, check what changed first. When supported and allowed, request the host's native permission for just the blocked operation, explaining why Git needs index access. Do not retry a rejected approval, bypass a guard or change permission settings.
3. After a successful commit, inspect `git show --stat HEAD` against the approved scope. For each brief in this commit, including a draft from a previous session, from the project root run `node "<plugin>/core/verify-brief.js" <starting-commit> project/briefs/<filename>.md`. Resolve <plugin> two directories above the folder containing this write.md. Require exit code zero and the verified commit ID.

If staging or committing remains blocked, permission is unavailable or denied, or any check fails, stay in Idea. Report the failed step, the actual error and what is staged or still local. Stop without offering Build, a new session or a handover message. On a later retry inspect the index and history before doing anything again.

## Hand over
After an approved write-only brief or once all brief commits are verified, you must ask the separate handover question before ending the turn, even on a commit-only retry. Follow the handover instructions named in your idea skill. Offer `Switch to build` or a new session to build the named brief, only the next phase if phased. Recommend staying here for a small task and a fresh session for a large one.
