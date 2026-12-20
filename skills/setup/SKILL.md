---
name: setup
description: Set up the double-agent layout in this project.
disable-model-invocation: true
---

Set up double-agent in the folder this session was started in, for Claude Code, Codex or both. Without old documents to bring along you write at most three files: `project/status.md`, `CLAUDE.md` and, only if the user wants it, `.gitignore`. The files for Codex are written by the plugin's `install.js`, which the user runs. Talk to the user in their language.

The installer command is `node "<plugin>/install.js"`, where the plugin folder is two levels above this file. If that folder has no `install.js`, as in the project's copy under `.codex/double-agent/`, the command is `pnpm dlx github:replikduplik/double-agent`, or `npx --allow-git=root github:replikduplik/double-agent` if the user has npm but not pnpm.

For every choice dialog, call request_user_input_async in Codex or AskUserQuestion in Claude Code first, even if no wait tool is available. If the question tool is unavailable or fails to open, ask in chat. In Codex, put context in chat first. Use one short question and concise options with exact labels. If unanswered, call clock.sleep once with duration_ms 120000 when available. Never repeat the wait, poll, or use shell sleep. On reported skip or cancellation, stop the pending action without repeating the question. On unanswered timeout, end with one plain chat message containing the original question and every option numbered in order. Invite a later reply by exact label, or free text for an open question. Do not reopen the dialog, wait again or take action. Match a later answer only to the latest unanswered question in this chat. Clarify ambiguous replies. Silence and defaults grant nothing.

## 1. Look first, write nothing
- If `project/status.md` already exists, the project is set up. If the user wants to add Codex, update its copy or install both tools, do only "Run the installer" in step 3. Otherwise say so and stop.
- If `.codex/double-agent/` exists, the user has already run the installer and chose Codex; skip "Run the installer".
- If there is already a `project/` folder (in any letter case) used for something else, say that double-agent needs that name and stop.
- Run `node --version`. Every hook needs Node; if it is missing, say so and stop. For Claude Code also run `claude --version`: it needs 2.1.346 or later. If the version is too old, say so and stop; if you cannot tell the version, mention it and go on.
- Read what is there: `CLAUDE.md`, the README, the package or build file, whether this is a git repository and which files it ignores.
- If there are other documents that hold decisions, plans, open work or knowledge, such as a roadmap, a decision log or a handoff note, follow "Bring old documents along" at the end as well.

## 2. Propose everything in one message
Fill in as much as you can from what you found, mark what you assumed, and ask only for what is missing:
- **What the project is**, in one or two sentences.
- **Language** for the files under `project/` and `docs/`. Propose the language the user writes in.
- **Check command**, such as `npm test`. If there is none yet, say so; do not invent one.
- **Fixed rules** the agents must always follow, such as "no personal data in the repository". Leave out what `CLAUDE.md` already says. Having none is fine.
- **Technical foundation**, if there is code already: the lasting technical choices, with a reason only where you found one, and the rules that code must not break. Take them from the code and the documents, only what exists now, in 15 lines at most. If `CLAUDE.md` or another document already describes how the project is built, leave the whole section out, even if that document misses something: two places drift apart. If `CLAUDE.md` does not mention that document, add one line to the list above instead: "Read `<document>` before changing the structure." In an empty project leave the section out; the build agent adds it with the first choice.
- **Should `project/` be in git?** Recommend yes. If the repository is or may become public, point out that everyone could then read the briefs and decisions. If it stays out, decisions have no history, other clones and worktrees do not get the folder, and nobody is warned when `status.md` goes stale.

Say that the user picks the tools (Claude Code, Codex or both) themselves in the installer after their yes; do not pick or propose them. Each tool alone runs the whole round. With both, they share `project/`, so a brief written in one can be built in the other.

Show the exact text you would write, then ask whether to write it. Stop there and wait. If the folder is not a git repository, mention that commits carry part of the workflow, but do not run `git init` unless the user asks.

`project/status.md`, with the headings in English as they are here and the rest in the chosen language:

```markdown
# Status

<what the project is and where it stands, one or two sentences>

## Open briefs
None.

## Open questions
None.
```

The section for `CLAUDE.md`, leaving out lines that do not apply:

```markdown
## How this project is run
This project uses double-agent: the idea agent decides what to build, the build agent builds it. Start a message with `idea:` or `build:` to switch; a new session starts as the build agent, unless unfinished work was saved as the idea agent.

- Read `project/status.md` first. It says where the project stands and lists open briefs and questions.
- `project/` belongs to the idea agent: `briefs/` (what to build), `decisions/` (lasting product choices and their reasons), `wiki/` (how the product works today, one page per topic). The build agent only updates `project/status.md` and the wiki.
- Everything else belongs to the build agent, including `docs/plans/`, `docs/questions/` and `docs/reports/`.
- Files under `project/` and `docs/` are written in <language>; file names are in English.
- Checks: `<command>`

### Technical foundation
- <choice, and why>
- <rule that code must not break>

### Fixed rules
- <rule>
```

## 3. Write, after the user says yes
- If `CLAUDE.md` exists, add the section at the end and change nothing else in it, except the lines the user agreed to when old documents move. If something in it contradicts the section, show the conflict in step 2 and let the user decide.
- If `project/` stays out of git, add `/project/` to `.gitignore`.
- **Run the installer** first, before `project/status.md`. It asks the user which tools they use. Both installs the Claude plugin from GitHub at project scope, then runs the Codex installation. Run the shared setup only once. For Codex the installer copies the rules into `.codex/double-agent/`, writes `.codex/hooks.json` and the line in `AGENTS.md`, names files that `.gitignore` leaves out and opens Codex so the user can trust the hooks. Open a terminal that the user sees and types in, in this folder, and run the installer command there. If you cannot open one, give the user the command to run in their own terminal, in this folder. Never answer its questions, run it in your own shell or write its files yourself: it refuses to run without a terminal, and the user must make the choice. Wait until they say it has finished, then check whether `.codex/double-agent/` exists, so you know whether they picked Codex.
- Stay on the current branch; a new branch is only for moving old documents. Do not create empty folders; they appear with their first file. Do not commit unless the user asks.

## 4. Finish
Tell the user which files you wrote and that they can go on right here: a message that starts with `idea:`, followed by the first thing they want to build. From now on every new session also announces open briefs and questions.

For Codex, add: a new Codex session starts as the build agent once the user has trusted the hooks; if they skipped that in the installer, starting `codex` in a terminal in this folder shows the trust screen again. In Codex the roles switch with `idea:` and `build:` at the start of a message; there is no row of buttons. To pause unfinished work, ask to save progress and confirm, or send `save:` by itself. Wait for the note before starting a new session. Files that the installer named as ignored by `.gitignore` are added with `git add -f` when the user commits.

To update the Codex copy later, the user runs the installer again: the guard does not let an agent change its own files.

If they send an `idea:` message before they have approved the files, the roles do not work yet. Say so, ask for the approval again and keep their message for afterwards.

## Bring old documents along

For a project that already has documents with decisions, plans, open work or knowledge. The aim is one place for each thing, with nothing lost and nothing invented. This adds to the steps above; it does not replace them.

### Stop first if
- **Other people work on the project** (several recent commit authors, a team workflow document): the layout changes how everyone works. Say so and ask whether the team agreed.
- **The decisions live outside the repository**, such as in a notes vault that `CLAUDE.md` calls the source: two sources would compete. Ask which one counts from now on.
- **There are uncommitted changes to tracked files**: ask the user to finish or commit them first.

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
Write nothing yet. Together with the setup proposal, show:
- a table: each document, what goes where, and whether it stays or is removed;
- the wiki pages and the briefs you would write, by title, with one line each;
- the lines of `CLAUDE.md` that change, before and after;
- your questions, with a proposal for each;
- what you only skimmed.

Offer the small version too: only `status.md` and the `CLAUDE.md` section, with the old documents left as they are.

### Move, after the user says yes
- Work on a new branch. Leave everything uncommitted until the user has looked at it.
- Move text with commands where you can, such as splitting the decisions file with a script, instead of typing it again. Change only what the new place needs: the title form and relative links.
- Correct every reference to a file you removed, also in code comments and scripts. Change nothing else in the code.
- Write `project/status.md` last: once it exists, the guard is active and a build session can no longer write decisions and briefs.

### Check and report
- Every decision of the old file exists in the new place: compare the count, and the text apart from titles and links.
- No link and no reference points to a removed file.
- Go through each removed document once more, heading by heading, and name where it went or why it was dropped.
- Run the project's own checks.

Tell the user what moved, what was dropped and why, what you could not confirm, and the two or three files worth reading first. They can still undo everything. When they accept, commit it as one change.
