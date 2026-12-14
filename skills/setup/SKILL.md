---
name: setup
description: Set up the double-agent layout in this project.
disable-model-invocation: true
---

Set up double-agent in the folder this session was started in. You touch at most three files: `project/status.md`, `CLAUDE.md` and, only if the user wants it, `.gitignore`. Talk to the user in their language.

## 1. Look first, write nothing
- If `project/status.md` already exists, the project is set up: say so and stop.
- If there is already a `project/` folder (in any letter case) used for something else, say that double-agent needs that name and stop.
- Run `node --version` and `claude --version`. The hooks need Node and Claude Code 2.1.295 or later. If Node is missing or the version is too old, say so and stop; if you cannot tell the version, mention it and go on.
- Read what is there: `CLAUDE.md`, the README, the package or build file, whether this is a git repository and which files it ignores.

## 2. Propose everything in one message
Fill in as much as you can from what you found, mark what you assumed, and ask only for what is missing:
- **What the project is**, in one or two sentences.
- **Language** for the files under `project/` and `docs/`. Propose the language the user writes in.
- **Check command**, such as `npm test`. If there is none yet, say so; do not invent one.
- **Fixed rules** the agents must always follow, such as "no personal data in the repository". Leave out what `CLAUDE.md` already says. Having none is fine.
- **Technical foundation**, if there is code already: the lasting technical choices, with a reason only where you found one, and the rules that code must not break. Take them from the code and the documents, only what exists now, in 15 lines at most. If `CLAUDE.md` or another document already describes how the project is built, leave the whole section out, even if that document misses something: two places drift apart. If `CLAUDE.md` does not mention that document, add one line to the list above instead: "Read `<document>` before changing the structure." In an empty project leave the section out; the build agent adds it with the first choice.
- **Should `project/` be in git?** Recommend yes. If the repository is or may become public, point out that everyone could then read the briefs and decisions. If it stays out, decisions have no history, other clones and worktrees do not get the folder, and nobody is warned when `status.md` goes stale.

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
This project uses double-agent: the idea agent decides what to build, the build agent builds it. Start a message with `idea:` or `build:` to switch; every new session starts as the build agent.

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
- If `CLAUDE.md` exists, add the section at the end and change nothing else in it. If something in it contradicts the section, show the conflict in step 2 and let the user decide.
- If `project/` stays out of git, add `/project/` to `.gitignore`.
- Do not create empty folders; they appear with their first file. Do not commit.

## 4. Finish
Tell the user which files you wrote and that they can go on right here: a message that starts with `idea:`, followed by the first thing they want to build. From now on every new session also announces open briefs and questions.

If they send an `idea:` message before they have approved the files, the roles do not work yet. Say so, ask for the approval again and keep their message for afterwards.
