# double-agent · design

Status: draft, 14 December 2026. The roles, the workflow and the session start checks are written and were tried in the terminal. A real user also went through the whole round in the desktop app, in one project. Missing there: an open question that waits for an answer.

## What it does
A plugin for Claude Code and Codex for running a project with two roles. The **idea agent** turns a conversation about what to build into decisions and a brief. The **build agent** carries out the brief. Both work in the same folder, but neither can write in the other's area.

**It is really one agent with two roles** (decided 14 December 2026). The same Claude switches roles with a prefix at the start of a message; two agents never run side by side. The roles exist for two reasons: product decisions stay with the user, and the build starts in a clean session from a one-page brief instead of a long discussion. In this document "idea agent" and "build agent" mean these two roles.

Who it is for: anyone who runs a project with Claude Code or Codex, alone or in a small team. Obsidian is not needed. `project/` is plain Markdown, so those who want to can open it as a vault.

## Problems it solves
- Decisions, reasons and code live in different places, so a new session does not know where to start.
- The agent that writes the code makes product decisions on its own.
- The status note goes stale and nobody notices. In the project where this way of working began, the note had fallen 15 commits behind.

## Folder layout
```text
my-app/
├── CLAUDE.md              rules, reading order, technical foundation
├── project/               the idea agent's area
│   ├── status.md          entry point, 30 lines at most
│   ├── briefs/            2026-12-14-search-filter.md
│   ├── decisions/         003-search-runs-on-server.md
│   ├── ideas.md           optional: ideas that are not decided
│   └── wiki/              search.md: how the product works today
├── docs/                  the build agent's area
│   ├── architecture.md    only when it outgrows CLAUDE.md
│   ├── plans/             implementation plans for large tasks
│   ├── reports/           only when needed
│   └── questions/         topics waiting for a decision
└── src/ …                 code
```
File names are in English. Setup asks which language the content should use.

## Roles
| | Build agent (default) | Idea agent |
|---|---|---|
| Starts with | Every new session; `build:` to switch back | `idea:` at the start of a message, or the first session after saving unfinished work as idea |
| Writes | Everything outside `project/`, plus `project/status.md` and `project/wiki/` | Only `project/` |
| Cannot write | Briefs, decisions | Code, settings, `docs/` |
| Hands over through | `docs/questions/` | `project/briefs/` |

The prefix only counts at the very start of a message, and the role lasts for the whole session, so it is not repeated in later messages. The commands `/double-agent:idea` and `/double-agent:build` do the same. `/clear` opens a new session, so the role returns to the default, unless unfinished work was saved as idea.

**`status.md` is shared.** It holds facts, not decisions. If only the idea agent could update it, it would go stale again during a run of build sessions, which is exactly what happened in the first project.

**The wiki is shared for the same reason.** A brief says what was wanted at the time, so after a few changes the current behaviour is spread over several briefs. A wiki page says it in one place: one topic, a few lines, only what is true today. It stays current because it changes together with the code:

- The build agent updates the page when the user accepts work that changes behaviour. A fix that makes the product do what the page already says leaves it alone.
- There is no index to maintain. Each new session gets the list of pages, read from the files themselves.
- A topic gets its page the first time work changes it. Older topics are not written up in bulk, except when setup moves an existing project over.
- If a page and the code disagree, the agent asks the user which one is right.

## Workflow
1. **Explore:** Starts with `idea:`. The agent opens with a small picture of a moment in which the idea pays off in this project and asks whether that is close. An open "why do you want this?" was tried first; it put the work on the user and felt like an interview. A picture can steer, so the agent tells it as its own guess, leaves room for something quite different, and only what the user confirms becomes the goal. After that it asks only what changes the result, lets a question grow out of something it found, and sketches screens in text. These three ideas come from the brainstorming skill of [Superpowers](https://github.com/obra/superpowers); its long design documents and playbacks were left out to keep this small. It asks one question per message, offers two options at most with a recommendation, and writes no files.
2. **Wrap up:** When the topic is clear, or when the user asks, it sums up what was decided, what is out of scope and what is still open, names the files it would write and asks for approval. What the agent filled in is marked as a proposal, apart from the user's own decisions. It asks for a missing reason instead of making one up. It goes by how settled the topic is, not by the number of messages.
3. **Brief:** Written after approval: goal, scope, out of scope, done when. The brief answers what and why; how to do it (the plan) is up to the build agent. A subagent that has not seen the conversation then reads the brief as if it had to build it and lists what it would have to ask. Every brief gets this check, because work too small for it needs no brief. A lasting choice also gets a decision file. A conversation without a decision produces no brief.
4. **Build:** A new session announces the open briefs and questions. When the user asks, the build agent reads `status.md` and the brief, then starts. For a large task (more than one part of the product, a new dependency or data format, or more than five files) it first writes a plan and waits for approval; when unsure, it asks.
5. **Verify:** The build agent runs the project's own checks after its last change, goes through "Done when" line by line, and reports what it saw and what it could not verify. The user tries the result.
6. **Record:** Once the user accepts, the task leaves the "Open briefs" list in `status.md`. `status.md`, the brief, the code and, if behaviour changed, the wiki page go into the same commit.

Open work is listed in `status.md` rather than in the brief files, because the build agent cannot edit briefs and so could not close a finished task there.

**Open questions** work the same way. A product question that stays open gets a file in `docs/questions/` and a line under "Open questions" in `status.md`. Whoever handles the answer removes the line: the idea agent when it writes the decision or brief, the build agent when the user answers on the spot.

**Small tasks take the short path.** A typo or a one-file fix needs no brief.

### Where each kind of information goes
| Information | Place |
|---|---|
| Work that was done | Commit message |
| Current state, next work | `project/status.md` |
| How the product works today | `project/wiki/`, one page per topic |
| Lasting technical choices and the rules code must not break | `CLAUDE.md`, "Technical foundation"; `docs/architecture.md` once it outgrows 15 lines |
| A lasting product choice and its reason | `project/decisions/NNN-title.md`, one file per decision |
| Work to do and how it will be accepted | `project/briefs/` |
| Deviations, unverified points, abandoned approaches | `docs/reports/`, only when there is one |

A decision that changes is not deleted. A new one is written and the old one gets the note "replaced by 007".

**Three places answer three questions.** The wiki says what the product does, the technical foundation how it is built, and the decisions why the product is the way it is. The technical foundation starts as a section of `CLAUDE.md`, because every session reads that file anyway and a small project needs only a few lines. What makes it grow is the number of rules, not the number of files. It holds only what exists now, since an agent may take a planned library for an installed one. It changes in the same commit as the code. A rule that a command can check belongs in the project's checks as well, because a written rule can be overlooked.

**`status.md` describes only the present.** It keeps no list of finished work; that lives in commits and briefs.

### Links: newer points to older
```text
status.md → open brief, open question
brief → the decision it rests on ("Based on: …")
decision or brief → the question it answers
plan, report, question → brief
commit message → "Brief: 2026-12-14-search-filter"
```
This way the reason for a line of code is found through commit → brief → decision. Older files do not link forward, because such links are forgotten and go stale; to go the other way, search for the file name. The only exception is the "replaced by" note.

**When is a task finished?** Not when it is committed, but when the user accepts it. Its line then leaves the "Open briefs" list in the same commit as the code. A commit made before that keeps the line but still updates the rest of `status.md`, so the next session does not get an outdated picture. Look in `status.md` for open work and in the commits for the details of finished work.

## Checks
There are six hooks. A hook is a small script that Claude Code runs by itself at certain moments.

1. **Role command** (`UserPromptExpansion`): When the user types a role command, the role is stored under the session's id. This event only fires for commands the user types. The commands also carry `disable-model-invocation: true`, so Claude cannot change its role this way.
2. **Prefix** (`UserPromptSubmit`): `idea:` or `build:` at the start of a message changes the role and adds that role's instructions. A prefix inside pasted text does not count. The documentation does not say whether messages from other sessions fire this event; still to be tried.
3. **Area guard** (`PreToolUse`): If a path is outside the role's area, the write is blocked and the reason is given. Example: "The build agent cannot write "project/decisions/004-x.md". … put open decisions in docs/questions/ instead."
4. **Wiki reminder** (`PreToolUse`): Stops a commit that names a brief and changes code but no wiki page. It does so once per brief in a session: only the agent can judge whether behaviour changed, so if nothing did, the same commit goes through on the second try. It cannot tell whether a page is right, and it does not see commits without a `Brief:` line, commit messages read from a file or commits the user makes in a terminal. It runs in Codex too, inside the Codex guard; there a failing reminder lets the commit through, since it is a nudge and not a rule.
5. **Session start** (`SessionStart`): Gives the agent its role's instructions, the open briefs and questions, the list of wiki pages, saved unfinished work, uncommitted files and the last five commits. It also checks the following and tells the user about any problem:
   - **Staleness:** the number of commits that touched anything outside `project/` since `status.md` was last committed. Merges are not counted, and neither are commits that name their brief, because the build agent brings `status.md` up to date for those. A brief that is listed and closed between two commits leaves no trace in `status.md`, so without this rule every finished brief would look like a missed update. Example: "project/status.md is 15 commit(s) behind". If `project/` is not in git this cannot be worked out, and there is no warning.
   - **Length:** `status.md` should not exceed 30 lines.
   - **Broken links:** links to missing files in `project/` and in the plans, reports and questions under `docs/`.

   After the conversation is compacted, only the instructions, the open briefs and questions and the list of wiki pages are added again.
6. **Answer** (`PostToolUse` on the question tool): When the user picks "Switch to idea" or "Switch to build" in a question, the role changes and the agent gets that role's instructions.

Roles are stored in the plugin's own data folder (`CLAUDE_PLUGIN_DATA`), not in the repository. The guard also blocks Claude from writing there, so it cannot change its role by editing the file.

### Switching without remembering to
The user who designed this kept forgetting to switch, and after choosing the idea agent in a question still had to press a button. Now the agents ask when the other role is needed, and the answer itself switches. The hook reacts only to what the user picked, so an agent can offer the switch but not make it. The prefixes and the button remain as shortcuts. Where Claude has no question tool, the user still needs one of them.

The idea agent asks when a brief is ready, and when the user wants to start coding without one.

### A new idea that reaches the build agent
Every session starts as build, so a new idea often lands there. The build agent then asks: talk it through with the idea agent first, or build a simple version? The test is whether several product choices are still open. Fixes, technical work and settled requests are done directly, and one open choice is one question.

This is an instruction, not a hook, because it depends on what the message means. The agent never switches the role itself: that would let it lift its own write limits.

### The row above the prompt
The desktop app does not show the messages hooks print, so the user could not see the role or the open briefs there. `hooks/register.tsx` is a mod, code that can draw in Claude Code's interface. It shows the role, the open briefs and questions, the number of uncommitted files, and two buttons: one saves the progress, one switches roles.

- **It shows and asks, nothing else.** The hooks above enforce the roles. Where the mod is not drawn, everything else works the same and the prefixes remain.
- **The button does what the prefix does.** It stores the new role, and the next message brings the agent that role's instructions. The guard follows the new role at once.
- **"Save progress" is for clearing in the middle of something.** It sends Claude a request to write the unfinished work to an "In progress" section of `status.md`. Having Claude keep notes all the time was rejected: it would cost tokens in every message and record things the user has not agreed to. A separate handoff file was rejected too, because two files about the current state drift apart.
- **The next session goes on in the saved role.** In the first real try the note came back but the session was build, so the user had to switch by hand. The desktop app reports `/clear` as an ordinary start, so the first new session in the project takes the role, once, and only while `status.md` still has unfinished work. The cost: a session opened for something else also starts as idea.
- **The count says when to press it.** Uncommitted files are a sign of unfinished work, but they also include files the user changed or left on purpose.
- **No buttons while Claude works.** Switching in the middle of a task would block the rest of its writes.

### Limits of the guard
With the file editing tools the path is known, so the block is certain. In the terminal, the command is read to work out which files it would write. Caught: `>` and `>>`, `tee`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `sed -i`, `perl -i`, `dd`, `git mv`, `git rm`, `git restore` and `git checkout --`, including relative paths after `cd`, simple variables and the inside of `bash -c`. A command that cannot be read is blocked.

Not caught: files a script writes by itself (`npm run format`, `node build.js`), `find -delete`, `xargs rm`, `git -C`, files that change when switching branches, variables with an unknown value, and MCP tools. This is a guard rail against crossing the line by accident, not a security boundary.

## Setup
`/double-agent:setup` works in this order:
1. It checks Node and the Claude Code version, and stops if the project is already set up or `project/` is used for something else.
2. It reads what is there and proposes everything in one message: what the project is, content language, check command, fixed rules and whether `project/` should be in git. It shows the exact text it would write and waits for approval.
3. It writes `project/status.md` and adds a section to the end of `CLAUDE.md`, leaving the existing lines alone. If `project/` stays out of git, it also adds a line to `.gitignore`. If `project/` is not in git, decisions have no history and the folder is missing from other clones and worktrees.

It creates no empty folders, because git does not keep them; each folder appears with its first file. It does not commit. The roles work in the same session from then on.

### Projects that already have documents
If there is a roadmap, a decision log, handoff notes or similar, setup also offers to move them into the layout. Otherwise the same thing would be recorded in two places, and one of them would go stale.

- **It asks first.** The proposal names every document, where its parts go and whether the file stays. The small version, with the old documents left alone, is always an option. It also stops to ask when other people work on the project or when its decisions live outside the repository.
- **Decisions are moved, not rewritten.** Numbers, dates and wording stay, because code comments and commits may refer to them. Technical decisions recorded so far come along for the same reason.
- **Old documents go only when nothing is lost.** Everything that still matters must have a new place, and git must track the file. A private note outside git is never deleted.
- **This is the one time wiki pages are written in bulk.** The agent has just read everything, so it writes a page for each main topic, with only what it confirmed in the code.
- **The order matters.** `status.md` is written last, because the guard wakes up with it and would stop a build session from writing decisions.

The rules go into the project's `CLAUDE.md`, because Claude Code does not read a `CLAUDE.md` inside a plugin. Nothing relies on the user's personal global settings; everything needed is in the project or the plugin.

## Not in the first version
- Running two agents at the same time, or agents starting each other.
- Tools other than Claude Code. Replaced by [001](../project/decisions/001-claude-and-codex.md): Codex is now planned as well.
- Rules for testing, committing and pushing. These differ between people and teams.

## Trials
In the terminal with Claude Code 2.1.346, in temporary sample projects, with Haiku and Sonnet (14 December 2026):

| Trial | Result |
|---|---|
| A new session has the build role and cannot write a decision file | ✓ blocked |
| After `/double-agent:idea`, `project/` is open and `src/` is closed | ✓ blocked |
| Switching back with `/double-agent:build` | ✓ |
| Switching roles with a prefix | ✓ |
| The role survives closing and resuming a session | ✓ |
| A subagent follows the main session's role (both roles) | ✓ blocked |
| Claude calls the role command by itself | ✓ refused, role unchanged |
| Full round from exploring to a brief, then from the brief to code in a new session | ✓ the build agent read only `status.md`, the brief and the related code |
| The decision → brief → commit chain; a new session answered "why is it like this?" by going from the code to the brief | ✓ |
| An open question is recorded, announced in a new session and closed by a decision | ✓ the first try wrote the decision without asking and made up a reason; after the instructions were changed, two tries out of two stopped and asked for it |
| A subagent checks the brief with fresh eyes | ✓ skipped while there was a size limit for it; with the rule "every brief", done in two tries out of two, and it found a real gap in one |
| The build agent reports evidence for each "Done when" line and names what it did not verify | ✓ one try |
| Setup in an existing project with its own `CLAUDE.md`, and the proposal in an empty folder | ✓ nothing written before approval, existing lines untouched, a second run stopped |
| Desktop app, real user: setup, switching with `idea:`, brief, decision and fresh-eyes check | ✓ six real gaps found in the brief, no reason made up; the agent asked "why" twice, which annoyed the user, so it then asked once and later stopped asking |
| A commit before the whole brief is accepted: the brief stays open, `status.md` is brought up to date | ✗ in the first real project, `status.md` still said there was no code; after the rule was added, ✓ in two of two sample projects |
| Desktop app, real user: a full round from the switch button to a closed brief | ✓ the brief's line left `status.md`, the brief and the code went into one commit that names it |
| Wiki, in one sample project with Sonnet | ✓ closing a brief added the page in the same commit; a bug was fixed by comparing the code with the page, which stayed as it was; the idea agent answered from the page without opening old briefs |
| A commit without a wiki page | ✓ stopped once, then went through; in one of two tries behaviour had changed and the agent still added no page, but told the user |
| Technical foundation, in sample projects with Sonnet | ✓ written with the first brief of an empty project; a request that would break one of its rules was stopped with a question; setup proposed it from existing code. Moving it to `docs/architecture.md` has not been tried |
| Setup where an architecture document exists | ✗ repeated its content at first; after the rule was made stricter, ✓ in two of two tries it only pointed to the document |
| Setup moves an existing project over (a copy of a real one: 23 decisions, a roadmap, an ideas list, architecture, an untracked handoff note), with Opus | ✗ the instructions were first in a separate file that Claude had no permission to read; now they are part of the skill. Then ✓: every decision kept its number and text, apart from two changed paths and one note the agent added, which the rules now forbid; no reference to a removed file was left; the untracked note stayed; only Markdown changed; a new session announced the briefs and questions |
| The role row: drawing, button, hidden while working, no row without the layout | ✓ with the mod test kit; seen in the desktop app by a real user, where pressing the button changed the stored role |
| Work saved as idea, then new sessions | ✓ the first one started as idea and "approved, write it" was enough to get the brief; the unfinished line left `status.md`, and the session after that was build again |
| A new idea to the build agent, switching only by answering its questions (Sonnet, answers sent by a script) | ✓ idea talk, brief, then working code with tests in one session, without a prefix or the button. "Let's code" without a brief: it asked first, then built after the switch |
| Opening an idea with a picture: ten first messages with Sonnet, Opus and Haiku | ✓ each picture came from the project, and "no, I only want to see a count" was taken without asking why. At first the agent copied the example from the instructions and pictured a request that was already described in detail; both are fixed |
| The same idea talked through with the old and the new questions, in a copy of a real app | ✓ the new talk raised how a recommendation is made, or showed a sketch of the screen with the search inside a shelf; the old one asked one abstract question. Sonnet put options under the opening picture, so the picture now stands alone |
| Ten messages to the build agent in two sample projects: new ideas, fixes, technical work, small and vague requests | Sonnet ✓ 10 of 10. Haiku 8 of 10: it asked for all three new ideas, but guessed a limit instead of asking for it, and tidied code when the request was vague |
| "Save progress", with its text sent as a message: an idea talk without a brief, then half-finished code, then a new session | ✓ decisions and proposals were kept apart, the older note stayed when the second was added, and the new session described both and offered to go on. Pressing the button was then tried in the desktop app: the note was written, and after `/clear` the new session told it |
| The next message after the button brings the new role | ✓ in a real session, with the role file written by hand instead of a press |
| The guard script is broken | ✓ writes blocked |
| Writing through a terminal command (open at first, closed later) | ✓ blocked in the build role; ordinary work was not blocked. In the idea role only the tests cover it |
| Reading 13,125 different commands from earlier real sessions, without running them | ✓ 1 could not be read, none crashed the script |

After seeing the block message, the model also declined to do the same thing through the terminal or a subagent. That is the model's behaviour, not a guarantee.

### Next
1. **Desktop app:** An open question, from `docs/questions/` to the answer.
2. **Real use:** A new project, small but real, with the user in the conversation.

Success looks like this: a new session can start working after reading nothing but `CLAUDE.md`, `status.md` and one brief.

## Risks
- **Node is required.** The scripts run on Node, which may be missing on a computer that has Claude Code. Setup checks for it.
- **A minimum version is required.** `onFailure` needs Claude Code 2.1.295 or later. Setup checks this too.
- **A copy inside a project may silently not load.** A plugin in the project's `.claude/skills/` needs that exact folder to be trusted. If only a parent folder is trusted and the project is not its own git repository, Claude Code does not load it and does not ask. This happened in the first desktop trial.
- **The interface may change.** The mod depends on a newer part of Claude Code than the other hooks, and it runs with the user's permissions. It is kept to one row for this reason.
- **The hook format may change.** Every hook has tests with sample input.
- **A broken guard script** blocks every file write (`onFailure: "block"`). The README explains how to turn the plugin off.
- **An old session's role is forgotten.** Role records older than 90 days are deleted at session start. A session resumed after that has the default build role.

## Sources
Four ideas in the role instructions come from [Superpowers](https://github.com/obra/superpowers) (MIT), in our own words: the fresh-eyes check of a brief, marking the agent's proposals, asking openly first, and no "done" without evidence.

Claude Code documentation, read on 14 December 2026: https://code.claude.com/docs/en/hooks · https://code.claude.com/docs/en/skills · https://code.claude.com/docs/en/plugins-reference

The hooks were tried in the terminal. The length and broken link warnings are covered by tests only. The staleness warning appeared in a real project, where it was a false alarm; commits that name their brief no longer count.
