---
name: setup
description: Fill in this project's details for double-agent, or bring its old documents along.
disable-model-invocation: true
---

The installer has already written `project/status.md` and a section in `CLAUDE.md`, and the roles work without this setup. Here you fill in what the installer left open and, if the user wants it, bring old documents along, in the folder this session was started in. Talk to the user in their language.

Without old documents you write at most three files: `project/status.md`, `CLAUDE.md` and, only if the user wants it, `.gitignore`. All three belong to the build agent. If this session is in the idea role, ask the user to send `build:` first.

For every choice dialog, use the question tool first: AskUserQuestion in Claude Code, request_user_input_async in Codex. Ask one short question with concise options and exact labels. If the tool is unavailable or fails to open, ask in chat. On skip or cancellation, stop the pending action without asking again. Silence and defaults grant nothing. In Codex, also follow `codex-dialogs.md` in the folder above this skill.

In Claude Code, text before a dialog can reach the user cut short. When they must read something before choosing, such as a summary, report or findings, open no dialog: end your turn with that text, then the question on its own line and the options numbered below it with their exact labels. A number or label in reply is their choice.

## 1. Look first, write nothing
- If `project/status.md` describes the project or lists any work, setup is done: say so and stop. As the installer writes it, it says "Not described yet" and lists nothing.
- If `project/status.md` is missing, the plugin was installed without the installer. Go on, and in step 3 write `status-template.md` and `claude-template.md`, both beside this file, with the details filled in. If there is already a `project/` folder (in any letter case) used for something else, say that double-agent needs that name and stop. Run `node --version`: every hook needs Node, so stop if it is missing.
- If the user wants to add Codex or Claude Code or update the Codex copy, give them this command for their own terminal, in this folder: `npx -y --allow-git=root github:replikduplik/double-agent`. Do not run it for them.
- Read what is there: `CLAUDE.md`, the README, the package or build file, whether this is a git repository and which files it ignores.
- If there are other documents that hold decisions, plans, open work or knowledge, such as a roadmap, a decision log or a handoff note, follow "Bring old documents along" at the end as well.

## 2. Propose everything in one message
Fill in as much as you can from what you found, mark what you assumed, and ask only for what is missing:
- **What the project is**, in one or two sentences, in place of the "Not described yet" line in `project/status.md`.
- **Language** for the files under `project/` and `docs/`. Propose the language the user writes in, and name it in the "are written in" line of the section.
- **Check command**, such as `npm test`, in a last line of the section's list that starts with "Checks:". If there is none yet, say so; do not invent one.
- **Fixed rules** the agents must always follow, such as "no personal data in the repository", under `### Fixed rules` at the end of the section. Leave out what `CLAUDE.md` already says. Having none is fine.
- **Technical foundation**, if there is code already: the lasting technical choices, with a reason only where you found one, and the rules that code must not break, under `### Technical foundation` in the section. Take them from the code and the documents, only what exists now, in 15 lines at most. If `CLAUDE.md` or another document already describes how the project is built, leave this out, even if that document misses something: two places drift apart. If `CLAUDE.md` does not mention that document, add one line to the section's list instead: "Read `<document>` before changing the structure." In an empty project leave it out; the build agent adds it with the first choice.
- **Should `project/` be in git?** Recommend yes. If the repository is or may become public, point out that everyone could then read the briefs and decisions. If it stays out, decisions have no history, other clones and worktrees do not get the folder, and nobody is warned when `status.md` goes stale.

Show the exact text you would write, then ask whether to write it. Stop there and wait. If the folder is not a git repository, mention that commits carry part of the workflow, but do not run `git init` unless the user asks.

## 3. Write, after the user says yes
- Change only the section "How this project is run" in `CLAUDE.md`, and the lines the user agreed to when old documents move. If something else in it contradicts the section, show the conflict in step 2 and let the user decide.
- Keep the headings of `project/status.md` in English as they are; the rest is in the chosen language.
- If `project/` stays out of git, add `/project/` to `.gitignore`.
- Stay on the current branch; a new branch is only for moving old documents. Do not create empty folders; they appear with their first file. Do not commit unless the user asks.

## 4. Finish
Tell the user which files you changed and that they can go on right here: a message that starts with `idea:`, followed by the first thing they want to build.

## Bring old documents along

For a project that already has documents with decisions, plans, open work or knowledge. The aim is one place for each thing, with nothing lost and nothing invented. This adds to the steps above; it does not replace them.

### Stop first if
- **Other people work on the project** (several recent commit authors, a team workflow document): the layout changes how everyone works. Say so and ask whether the team agreed.
- **The decisions live outside the repository**, such as in a notes vault that `CLAUDE.md` calls the source: two sources would compete. Ask which one counts from now on.
- **There are uncommitted changes to tracked files**, apart from what the installer wrote: ask the user to finish or commit them first.

### Read
List every document: Markdown and text files, tracked or not, without dependencies, build output and other worktrees. Read the current ones completely: instructions, architecture, decisions, roadmap, handoff notes, ideas, READMEs of the parts. Of finished plans, specs and session reports read only the title and the result, and say that you did. Then compare what the documents claim with the code: named parts, libraries, settings, and whether "open" work is already done. Find out who refers to the documents: search the code, scripts and other documents for their file names and for decision numbers such as `ADR-012`.

### Decide where each thing goes

| What you find | Where it goes |
|---|---|
| Recorded decisions, product and technical | `project/decisions/NNN-short-title.md`, one file each. Keep the number, the date and the wording, because code and commits may refer to them. Add nothing to them; if the code has moved on, say so in your report |
| What the project is, where it stands | `project/status.md`, only the present |
| Work that is clearly next | A brief in `project/briefs/`, only for what the user picks. Offer the next few, not the whole roadmap |
| Checks of finished work still waiting for someone, such as on a device | "Waiting to be tested" in `project/status.md`, one line each, with a link to its brief if there is one. Checks of work not done yet go under that work's "Done when" |
| A choice waiting for the user | `docs/questions/`, one file each, with a line in `status.md` |
| Later phases and ideas, not decided | `project/ideas.md`, in the wording they have |
| How the product works today | `project/wiki/`, one page for each main topic a user would name, usually 3 to 8, in the form the build agent uses: `# Title`, a few short lines, no history or reasons. Write only what you confirmed in the code |
| How the product is built | Where it is, if a document already covers it. Correct what the code contradicts and add the running parts, services and lasting choices it leaves out; name these corrections in the plan. Otherwise the "Technical foundation" section |
| Rules for the agents | `CLAUDE.md`. Replace the lines that describe the old way of working; leave the others alone. If there was a handoff note, add that `project/status.md` and the briefs take its place |
| Plans, reports, guides, READMEs of the parts | Stay where they are |
| Finished work | Nowhere; git has it |

Names and forms, because the scripts and later sessions rely on them:
- Briefs, questions and plans start with today's date: `2026-12-14-search-filter.md`. A brief has the sections Goal, Where it touches (the parts of the code it reaches and their limits, read from the code), Scope, Out of scope, Done when, Later (undecided ideas, only if any) and Open questions (only if any are left), without implementation steps. When it holds more than one thing to use on its own, Scope and Done when move into a `## Phases` section: one `### 1. Title` per phase, with "After this:", "Why now:" from phase 2 on, and its own "Done when". Technical design that was already worked out for it goes to `docs/plans/` and starts with a link to the brief.
- Open work in `project/status.md` must look exactly like this, or new sessions do not announce it: `- [ ] [Search filter](briefs/2026-12-14-search-filter.md)` under "Open briefs" and `- [ ] [Trash size limit](../docs/questions/2026-12-15-trash-size-limit.md)` under "Open questions".
- Headings of these files stay in English; the rest is in the chosen language.

An old document is removed only when everything in it that still matters has a new place, and only if git tracks it, so it can be brought back. A file that git does not track, such as a private handoff note, stays: tell the user what was taken from it and that they can delete it. Without git, remove nothing.

Do not guess. If a reason is missing, write that it was not recorded. If a document and the code disagree, or it is unclear whether something is still open, ask.

### Show the plan and wait
Write nothing yet. Together with the proposal of step 2, show:
- a table: each document, what goes where, and whether it stays or is removed;
- the wiki pages and the briefs you would write, by title, with one line each;
- the lines of `CLAUDE.md` that change, before and after;
- your questions, with a proposal for each;
- what you only skimmed.

Offer the small version too: only the details of step 2, with the old documents left as they are.

Say that the write checks of the roles are off while the documents move, because one session writes decisions, briefs and code comments here, and that they are back once `project/status.md` is written at the end.

### Move, after the user says yes
- Work on a new branch. Leave everything uncommitted until the user has looked at it.
- Delete the installer's `project/status.md` first, in a command of its own, but only while it still says "Not described yet" and lists nothing. Until you write it again, the guard is off and you may write all of `project/`.
- Move text with commands where you can, such as splitting the decisions file with a script, instead of typing it again. Change only what the new place needs: the title form and relative links.
- Correct every reference to a file you removed, also in code comments and scripts. Change nothing else in the code.
- Write `project/status.md` last: it turns the guard on again. Do this even if you have to stop halfway, and say what is left.

### Check and report
- Every decision of the old file exists in the new place: compare the count, and the text apart from titles and links.
- No link and no reference points to a removed file.
- Go through each removed document once more, heading by heading, and name where it went or why it was dropped.
- Run the project's own checks.

Tell the user what moved, what was dropped and why, what you could not confirm, and the two or three files worth reading first. They can still undo everything. When they accept, commit it as one change.
