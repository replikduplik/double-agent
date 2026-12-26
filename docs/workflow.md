# Workflow in detail

What happens at each step, which file is written, who writes it and what it looks like. The short version is in the [README](../README.md).

One example runs through the whole page: making deleted to-dos recoverable.

## Commit scope and links

The agent compares earlier edits with the lines selected for the commit. For example, if you left a comment beside the restore function, the agent leaves the comment out and keeps it on disk. If the scope is unclear, the agent asks you. It reports any unresolved review findings before handing work back.

Claude Desktop can send a generic request when you select **Commit changes**. The prompt hook reminds the agent to keep the last agreed scope. For example, if you agreed to commit two source files, the agent should leave unrelated setup files alone, even on the first commit. If the scope is missing or conflicting, the agent should ask before staging. This relies on the agent reading the conversation.

Both tools check new relative inline links to Markdown files in staged briefs, decisions and `project/status.md`. A question file that exists only on your computer would leave readers with a broken link. The guard stops the commit so you can choose whether to include the file or correct the link. Stage the approved changes separately, then commit without file arguments or automatic staging.

The check covers recognized Git commands and compares link destinations with the previous version. It skips unchanged destinations, external URLs and code examples. It does not validate anchors, reference-style links or commits made outside the tools.

## When a write stops

If a write target is unclear, the agent writes the command again with the exact file paths. It asks you only when it does not know which files are meant. The role rules still apply. If the guard cannot read a patch for `git apply`, the agent writes it to a file first and tries again without asking you. If a script changes a protected brief during a build, the agent reports the path and waits for your next message. Review the change before deciding what to keep. The agent never rolls it back automatically. The one exception is the session role, which only you can change: if a tool changes it, the plugin puts it back and pauses.

In Claude Code, a **Session paused** warning lists affected paths above the role bar while a protected change awaits review. Your next message or role command clears the warning and resumes the session in its current role unless you explicitly switch.

This check compares local file metadata around supported calls when both events have a matching ID. It can flag edits made by another process. It can miss background changes and ignored source files.

## The full round

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant Idea as 💡 Idea agent
    participant Project as project/
    participant Build as 🔨 Build agent
    participant Code as code and docs/
    participant Git as git

    rect rgba(130, 130, 130, 0.12)
    Note over You,Project: Session 1: decide
    You->>Idea: idea: deleted to-dos should be recoverable
    Idea->>Project: reads status.md
    loop until the topic is clear
        Idea->>You: one question, two options at most
        You->>Idea: answer
    end
    Idea->>You: summary and three choices for the brief
    You->>Idea: Write and commit the brief
    Idea->>Project: writes decisions/001-soft-delete.md
    Idea->>Project: writes briefs/2026-12-14-restorable-delete.md
    Idea->>Project: adds the brief to "Open briefs" in status.md
    Idea->>Idea: a subagent reads the brief with fresh eyes
    opt it finds a gap only you can fill
        Idea->>You: question with a proposal
        You->>Idea: answer, the brief is updated
    end
    Idea->>Git: commits the decision, the brief and status.md
    end

    rect rgba(130, 130, 130, 0.12)
    Note over You,Git: Session 2: build
    Build->>You: 1 open brief(s): Restorable delete
    You->>Build: do the open brief
    Build->>Project: reads status.md, the brief, the decision
    opt large task
        Build->>Code: writes docs/plans/
        You->>Build: approves the plan
    end
    Build->>Code: writes code and tests, runs the checks
    Build->>You: result, and what was not verified
    opt user requests an Idea review
        Build->>Idea: ask a separate reviewer to check the pending brief
        Idea->>Build: evidence, gaps and unverified criteria
        Build->>You: report the result and offer next steps only for findings
    end
    You->>Build: tried it, works. commit
    Build->>Project: removes the brief from "Open briefs"
    Build->>Project: updates wiki/deleting.md if behaviour changed
    Build->>Git: one commit: code, status.md, wiki, naming the brief
    end
```

If you ask build to write a decision, it offers `Switch to idea` or a new session. Ask idea to fix a typo in code and it offers `Switch to build` or a new session. The agent waits for your choice, even if a write was already blocked. Switching here continues the request under the new role’s usual approval rules. A new session leaves this chat unchanged and starts with `idea:` or `build:` and the request. If the question tool is unavailable, choose in chat.

Codex delivers a new chat’s request as a tool result. For a local idea chat, the original hook matches the choice to the app’s completed chat creation. The new hook checks the project and both chat IDs on its first tool call. A missing match leaves the role unchanged. Type `idea:` in the new chat if asked.

If you chose **Write and commit the brief**, Idea checks that the new commit changes the brief and that the committed `project/status.md` lists it as open. For example, after **Clarify decisions** on Search, changing just the existing Search brief is enough if its link is already open in Git. A commit that changes only Tags cannot hand Search back to Build. If staging, committing or verification fails, it reports the problem and stays in Idea. Where the host supports it, a sandbox block can trigger a permission request for the specific Git operation. The agent must respect a refusal. With active hooks that receive both the selection and the question, the plugin also checks Git before allowing the Build dialog. Write-only approval skips the commit check.

The Build question also follows a verified commit of a draft from an earlier session. In Codex, a Stop hook can prompt the agent once if it missed the question. It checks the latest verification in the current session tail (up to 64 KiB) against Git. It cannot switch roles or open a chat on its own.

After the brief, choose `Switch to build` to continue in the same chat. Choosing a new session keeps the original chat in idea. When a chat creation tool is available, the agent opens a new chat in the same folder and asks it to build the named brief, starting with the next phase. Otherwise it gives you a message to paste into a new chat.

In Codex, the agent waits for your choice. A reply can arrive while the turn is still running. Before a tool runs, the hook can read up to 64 KiB from the end of the current local session file. It checks the latest user event against the session, turn, question and offered option. It sends no transcript text. Both roles can read session records. The guard blocks recognized writes to the local sessions folder. If the switch is unconfirmed, start your next message with `idea:` or `build:`.

If Codex receives a recognized acceptance, review, withdrawal or rename selection in a new turn without its question, the agent explains that the selection could not be verified and asks once for a fresh choice. For example, a late **Fix the gaps** leaves the code untouched until you choose again. The hook stops at the start of the current turn. A reported Skip or cancellation ends the question silently.

After the summary, choose **Write and commit the brief**, **Write the brief only** or **Keep editing**. Writing only saves the proposed files and status link without staging or committing. Keep editing lets you revise the summary before any files change. If you rule out a commit or Git cannot track these files, only the last two choices appear. Skipping or cancelling leaves the files untouched. In Claude Code, the summary ends with these choices as a numbered list: reply with the number, such as `1`, or the label. Text before a dialog can arrive cut short there, so whatever you should read before choosing stays in chat with its question. Short questions, such as the switch to Build, still open a dialog. When buttons are unavailable in Codex, the agent asks in chat. The later choice to switch to Build is separate.

In Codex, the agent puts examples in chat and uses a short question for setup, brief approval, handover and acceptance. For an unanswered dialog it requests one wait of up to two minutes. If time runs out, the agent leaves the question and its numbered options in chat and ends the turn without acting. Reply later in the same chat with the exact option text, or type your answer for a question without options. For brief acceptance, use the named reply shown in the message. During handover choose **Not now** to stay in the current role immediately. The app can dismiss a dialog with Skip without notifying the agent, so the unanswered question may still appear in chat when the timer expires. A reported cancellation or **Not now** ends the question without a repeat. Silence never grants permission.

### What each step leaves behind

| Step | Who | File | What changes |
|---|---|---|---|
| 1–6 Explore and wrap up | Idea | none | Nothing is written before you say yes |
| 7 Decide | Idea | `project/decisions/NNN-title.md` | New file, only for a choice that outlives the task |
| 8 Brief | Idea | `project/briefs/YYYY-MM-DD-title.md` | New file |
| 9 List it | Idea | `project/status.md` | One new line under "Open briefs" |
| 10–12 Check | Subagent | the brief | It reads only; the idea agent closes any gaps |
| 13 Commit | Idea | git | The decision, the brief and the status line in a commit of their own, so every session and worktree can see them |
| 14 Announce | Hook | none | Reads `status.md`, writes nothing |
| 17–18 Plan | Build | `docs/plans/YYYY-MM-DD-title.md` | New file, only for a large task |
| 19 Build | Build | `src/`, tests | The work itself |
| 22 Close | Build | `project/status.md` | Only after you accept the whole brief does its line leave "Open briefs" |
| 23 Describe | Build | `project/wiki/topic.md` | How the topic works now; only if behaviour changed |
| 24 Commit | Build | git | Everything above in one commit; a brief or decision still uncommitted goes in too. If the wiki page was forgotten, a hook stops the commit once |

### When something is unclear while building

```mermaid
flowchart LR
    stop["Build agent stops<br/>and asks you"] --> answer{"Can you<br/>answer now?"}
    answer -->|yes| go["it continues"]
    answer -->|not yet| q["<b>docs/questions/</b><br/>2026-12-15-title.md<br/>+ a line in status.md"]
    q -->|"announced in<br/>every new session"| idea["You answer it<br/>with idea:"]
    idea --> out["new decision or brief,<br/>the line is removed"]
```

Like open briefs, open questions are listed in `status.md`, so they are not forgotten. The question file itself stays as it is; the decision or brief that answers it links back to it. If you answer directly in a build session, the build agent removes the line.

### Ideas that come up while building

When you brainstorm with the build agent, or a review it did turns up product ideas, it names each in one line and offers the idea agent. If you say "not now, keep them", it writes them at once to one file for the conversation, such as `docs/questions/2026-12-16-ideas-review.md`, and adds a line titled `Ideas: review` to "Open questions". If you drop them, nothing is written.

The idea agent cannot change that file, so it settles it whole: with you, each idea goes into a brief, into `project/ideas.md` for some day, or is dropped. Then the line leaves `status.md`. The open line is announced in every session until then. A question you drop needs no decision file.

### Choosing what to do next

Ask either role what to do next or which ideas you kept. It reads `project/status.md` and, if present, `project/ideas.md`. Saved ideas appear separately. Build leaves their evaluation to Idea. Asking for suggestions starts no work and changes no files.

The order under "Open briefs" sets priority. New briefs go last unless you specify a position. For example, if Search awaits acceptance and Filter is ready, the agent suggests Filter and flags Search for review. Starting a different task leaves the order intact. Ask explicitly to move a brief.

## Which file goes where

| You want to record | File | Written by | Changed later? |
|---|---|---|---|
| Where the project stands, what is open | `project/status.md` | both | Constantly; it describes only today |
| What to build and how it is accepted | `project/briefs/2026-12-14-restorable-delete.md` | idea | Not by the build agent |
| A rule that outlives one task | `project/decisions/001-soft-delete.md` | idea | Never rewritten, only marked "replaced by NNN" |
| How the product works today | `project/wiki/deleting.md` | build; idea only to correct it | Together with the code |
| How the product is built: lasting technical choices and rules | `CLAUDE.md`, "Technical foundation"; `docs/architecture.md` once it outgrows 15 lines | build, after asking you | Together with the code |
| An idea kept for some day | `project/ideas.md` | idea | Yes, with your approval |
| Ideas raised in a build session | `docs/questions/2026-12-16-ideas-review.md` | build | No; the idea agent settles all of them at once |
| How a large task will be done | `docs/plans/2026-12-14-restorable-delete.md` | build | While the task is open |
| A topic waiting for your decision | `docs/questions/2026-12-15-title.md` | build | No; `status.md` tracks whether it is open |
| What git cannot show | `docs/reports/2026-12-14-restorable-delete.md` | build | No |
| What was done | commit message | build | No |

**Names:** briefs, plans, reports and questions start with the date; decisions start with a running number. The rest of the name is a short title in English kebab-case. The content can be in your own language.

**Pause unfinished work.** Tell Codex in your own language that you want to pause and resume later. The agent interprets your intent and asks whether to save progress or finish without saving. Only the first option carries the literal suffix ` (save:)`. The hook checks the selected option against the original dialog in the current turn. Declining or skipping leaves existing notes alone. If the dialog or its reply cannot be verified, send `save:` as the entire message to save directly. Extra text such as `save: notes` does not trigger the shortcut. In Claude Code, press **Save progress**. Wait for the agent to finish updating `## In progress` in `project/status.md` before opening a new session. The note separates decisions from proposals and gives the next step. Saving leaves briefs open and does not create a commit.

Both tools can read the note. Only the first new session in the same tool and project takes the saved role, and only if the section still has content. Resuming a chat or compacting its context leaves the saved role available. Later new sessions start in build and can still read any remaining notes.

## Formats

Some parts are fixed, because a script or the next session relies on them. They are marked with ◆. The rest is a guide.

### `project/status.md`
```markdown
# Status

A small to-do list library with add, toggle and filter by tag.

## Open briefs
- [ ] [Restorable delete](briefs/2026-12-14-restorable-delete.md)

## Open questions
- [ ] [Trash size limit](../docs/questions/2026-12-15-trash-size-limit.md)

## Waiting to be tested
- [Tag filter](briefs/2026-12-10-tag-filter.md): fast enough with 5,000 to-dos on a phone
```
- ◆ Each open brief and question is one line in exactly this form. The session start script looks for `- [ ] [Title](briefs/….md)` and `- [ ] [Title](../docs/questions/….md)`; anything else is not announced.
- A short note after the link says where a brief stands, such as `: phase 1 done, phase 2 next`. After the final phase, the note changes to `awaiting user acceptance`. A new session announces it with the title even if no commit was made.
- Before work starts, ask Idea to withdraw a specific brief or rename its file. The unchecked link must be unique and have no progress or acceptance note. Idea asks for separate confirmation showing the title and filename. Withdrawing removes just that row and keeps the file. Renaming moves the same content to an unused filename and updates the link in place. Neither choice accepts work or authorizes a commit. If the move succeeds but the link edit fails, check both paths and the status row before proceeding. The plugin does not undo changes.
- If a local Markdown link has invalid percent encoding, startup reports the link and continues with the role and the open work.
- ◆ 30 lines at most, otherwise you get a warning.
- After the final checks pass, Build shows how to try the change and immediately asks about the brief by title. Choose **Accept and close brief**, **Keep editing**, **I'll test later** or **Ask Idea to review**. In Claude Code the choices are numbered at the end of the report, and `1` or `1 and commit it` is an answer. The number counts only right after that report. Only acceptance closes it. Deferring, skipping or timing out leaves the brief open for later review. A choice never authorizes a commit. Claude checks the question and selected label. Codex checks the matching question and reply in the current session and turn. If a close request cannot be verified, use a named acceptance in chat.
- **Ask Idea to review** keeps the chat in Build and uses a separate agent, which consumes additional model usage. The reviewer is instructed to read the brief, implementation and tests, including local changes. It compares the goal and acceptance criteria with the evidence. Build reports the result and stops if the review is clean. If a separate reviewer is unavailable, Build reports that the review could not run. A review question can include a warning after the exact brief title. The four choices must match and the target must be unambiguous. Closing a brief still requires the standard question or explicit acceptance in chat.
- If there are gaps, open decisions or unverified criteria, choose **Fix the gaps**, **Clarify decisions** or **Wait for now**. Build fixes only confirmed failures of agreed criteria, reruns checks and asks for acceptance again on success. For example, it can restore missing tag filtering but cannot choose how an empty search should behave. Clarification switches this chat to Idea to discuss the first open question. Waiting leaves Build active. All three keep the brief open and grant no commit permission.
- Before choosing, you can ask a short question such as `Can you explain finding #2?` or `İkinci bulguyu açıklar mısın?`. Both tools recognize common English and Turkish phrases that explicitly refer to a finding. The agent explains it and waits for your choice. A different task, an ambiguous reference or a combined request ends the review. If the choice cannot be verified, ask Idea to review the pending brief again.
- In a terminal you can also type `Ask Idea to review: Search notes` or `Idea incelesin: Search notes`. Use the exact title or filename of a brief awaiting acceptance under `## Open briefs` or `## Açık işler`. Other sections cannot start or continue a review. Without a name, only one brief may be pending. From Idea, type `build: Ask Idea to review` to switch to Build and request that review in one message.
- The prompt hook recognizes direct replies such as `I accept` and `Denedim, çalışıyor`. Without a name, exactly one brief must carry the note `awaiting user acceptance` or `kullanıcı kabulü bekleniyor`. If several are pending, supply the exact title or filename, for example `I accept: Search filter` or `Kabul ediyorum: Arama filtresi`. The colon is optional and you can ask for a commit in the same message, such as `I accept Search filter, commit it`. Naming a brief still requires that note. If two open rows link to the same file, one acceptance cannot authorize removing either row. The agent corrects the wrong link if an unlinked brief file clearly fits one title, tells you and asks again. For example, if both Tags and Search link to `briefs/tags.md`, it points Search at `briefs/search.md`. Otherwise it asks which file is right. It cannot remove a row or change its title or note this way. For example, if Search is at phase 1 of 3, accepting Search leaves it open even if it is the only brief. A commit request alone leaves all briefs open. Acceptance applies to one brief in the current project and session and expires on closure or the next prompt.
- With active hooks, Edit, Write and direct apply_patch changes to the status file are checked before execution. While other open briefs need protection, use those tools for status updates. Recognized shell writes cannot be previewed and are refused. If a monitored script removes an open link unexpectedly, the agent pauses after the call and leaves the edits for review. Hooks cannot enforce these rules in a session that does not run them.
- ◆ "Waiting to be tested" holds checks of work you accepted that can only be done later, on a device or with a key the agent does not have. The brief closes anyway; each line links to it and goes once you have checked it. A new session hears only how many there are.
- Only the present: no history and no list of finished work.

### `project/briefs/YYYY-MM-DD-title.md`
```markdown
Based on: [001](../decisions/001-soft-delete.md)

# Restorable delete

## Goal
Deleted to-dos can be brought back, because people delete by mistake.

## Where it touches
To-dos are dropped in `removeTodo`; the tag filter reads the same list.
Saved files from older versions must still load.

## Scope
- `removeTodo` marks a to-do as `deleted`.
- `restoreTodo` takes the mark away.
- The tag filter hides deleted to-dos.

## Out of scope
- Emptying a trash folder.

## Done when
- A removed to-do is still in the data, marked `deleted`.
- It does not show up in the filter until it is restored.
- The project's checks pass.

## Later
- A trash screen listing deleted to-dos (came up, not decided).
```
- ◆ The "Based on" line comes first when the brief rests on a decision or an earlier brief, or answers a question. The same goes for decisions.
- "Where it touches" is read from the code: the parts the change reaches and their limits, without choosing how to build it.
- "Later" holds ideas from the talk that were not decided, so they are not lost. The build agent leaves them alone. "Open questions" is added only if any are left.
- It says what and why. How to do it is up to the build agent.
- **Phases**, when a brief gives you more than one thing to use on its own. Scope and "Done when" move into each phase, and the build agent builds one phase at a time. Parts that share nothing get a brief each.

```markdown
## Phases
### 1. Restore from the list
After this: a deleted to-do can be brought back with undo.
Done when: …
### 2. Trash screen
After this: you can see everything deleted and restore any of it.
Why now: it needs the `deleted` mark from phase 1.
Done when: …
```

### `project/decisions/NNN-title.md`
```markdown
# 001 — Nothing is deleted for good

## Decision
A deleted to-do is marked `deleted` and can be restored. New features follow this too.

## Reason
Deleting by mistake must be reversible.

## Rejected
Removing the to-do from the list: it cannot be undone.
```
- ◆ When a decision changes, a new file is written and the old one gets a "replaced by NNN" note. Nothing else in the old file changes.

### `project/wiki/topic.md`
```markdown
# Deleting

- A deleted to-do can be restored; nothing is deleted for good.
- Deleted to-dos do not show up in the tag filter.

Last change: [Restorable delete](../briefs/2026-12-14-restorable-delete.md)
```
- ◆ The first line is the title. The list that each new session gets is made from these titles.
- Only what is true today: no history, no reasons, nothing planned.

### `docs/plans/YYYY-MM-DD-title.md`
```markdown
Brief: [Restorable delete](../../project/briefs/2026-12-14-restorable-delete.md)

# Restorable delete: plan

## Approach
The data layer gets a `deleted` mark instead of dropping the to-do; the
filter reads the mark. The API stays the same, so no caller changes.

## Not changing
- The storage format: `deleted` is an optional field, old files still load.
- No new dependency.

## Decisions
- A `deleted` flag, not a separate trash list: one place to read, and
  restoring is one field. Rejected: a trash list, which would need moving
  to-dos between two lists.

## Steps
1. `removeTodo` sets the mark. Files: `src/todos.js`, `tests/todos.test.js`.
   Check: `npm test`, the new "removed to-do stays marked" test passes.
2. `restoreTodo` clears it. Files: same. Check: `npm test`, 2 new tests pass.
3. The tag filter skips marked to-dos. Files: `src/filter.js`,
   `tests/filter.test.js`. Check: `npm test`, all tests pass.

## Risks
- Saved files from older versions are not tested by hand.
```
- ◆ The first line links to the brief, if there is one.
- Each step names its files and a check with the result you expect, and gets its own commit. No code blocks: the plan is for you to approve.
- Every line of the brief's "Done when" points to a step. Here: the mark is step 1, the filter step 3, the checks every step.
- "Decisions" is left out when there is no real alternative.

### `docs/reports/`, `docs/questions/`
```markdown
Brief: [Restorable delete](../../project/briefs/2026-12-14-restorable-delete.md)
…
```
- ◆ The first line links to the brief, if there is one. The rest is free.
- **Report:** only for a deviation from the brief, something unverified or an approach that failed.
- **Question:** what has to be decided, the options and what depends on it. It does not say whether it is still open; only `status.md` does.

### Commit message
```text
feat: restorable (soft) delete of to-dos

removeTodo marks a to-do as deleted instead of dropping it, and
restoreTodo undoes that.

Brief: 2026-12-14-restorable-delete
```
- ◆ The last line of your message names the brief, without the folder or `.md`. Trailers such as `Co-Authored-By` may follow.
- The rest follows your project's own commit style.

## How the files point to each other

```mermaid
flowchart RL
    commit["<b>commit</b><br/>Brief: 2026-12-14-…"]
    plan["<b>docs/plans/</b>"]
    report["<b>docs/reports/</b>"]
    question["<b>docs/questions/</b>"]
    status["<b>project/status.md</b><br/>open briefs and questions"]
    brief["<b>project/briefs/</b><br/>2026-12-14-restorable-delete.md"]
    decision["<b>project/decisions/</b><br/>001-soft-delete.md"]
    wiki["<b>project/wiki/</b><br/>deleting.md"]

    commit -->|names| brief
    plan -->|links to| brief
    report -->|links to| brief
    question -->|links to| brief
    status -->|"lists while open"| brief
    status -->|"lists while open"| question
    brief -->|based on| decision
    wiki -->|last change| brief
```

Newer files point to older ones, never the other way round, so an old file never has to be updated. To find everything that belongs to a brief, search for its file name.

## When a role switch counts

Choose exactly one `Switch to idea` or `Switch to build` answer. The accepted suffixes are `(Recommended)`, `(Önerilen)` and `(Önerim)`. Other annotations cannot trigger a switch. Multiple switch choices leave the current role unchanged.

If the role record is invalid, writes remain blocked. Start a message with `idea:` or `build:` to restore the role. A question reply cannot repair the record. Claude hides the role row until the role is valid again.

## Where the roles are kept

The plugin stores your chosen role in a small local file outside the project. The choice stays with the session, even after 90 days. Cleanup still removes old temporary checks, handover markers, reminders and saved progress markers. A session without a role record defaults to build. Updating cannot recover a role that an older version already removed.
