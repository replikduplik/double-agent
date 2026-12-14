# Workflow in detail

What happens at each step, which file is written, who writes it and what it looks like. The short version is in the [README](../README.md); the reasons are in [design.md](design.md).

One example runs through the whole page: making deleted to-dos recoverable.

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
    Idea->>You: summary, then "write the brief?"
    You->>Idea: yes
    Idea->>Project: writes decisions/001-soft-delete.md
    Idea->>Project: writes briefs/2026-12-14-restorable-delete.md
    Idea->>Project: adds the brief to "Open briefs" in status.md
    Idea->>Idea: a subagent reads the brief with fresh eyes
    opt it finds a gap only you can fill
        Idea->>You: question with a proposal
        You->>Idea: answer, the brief is updated
    end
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
    You->>Build: tried it, works. commit
    Build->>Project: removes the brief from "Open briefs"
    Build->>Project: updates wiki/deleting.md if behaviour changed
    Build->>Git: one commit: code, brief, decision, status.md, wiki
    end
```

### What each step leaves behind

| Step | Who | File | What changes |
|---|---|---|---|
| 1–6 Explore and wrap up | Idea | none | Nothing is written before you say yes |
| 7 Decide | Idea | `project/decisions/NNN-title.md` | New file, only for a choice that outlives the task |
| 8 Brief | Idea | `project/briefs/YYYY-MM-DD-title.md` | New file |
| 9 List it | Idea | `project/status.md` | One new line under "Open briefs" |
| 10–12 Check | Subagent | the brief | It reads only; the idea agent closes any gaps |
| 13 Announce | Hook | none | Reads `status.md`, writes nothing |
| 16–17 Plan | Build | `docs/plans/YYYY-MM-DD-title.md` | New file, only for a large task |
| 18 Build | Build | `src/`, tests | The work itself |
| 21 Close | Build | `project/status.md` | The line leaves "Open briefs"; the rest is brought up to date |
| 22 Describe | Build | `project/wiki/topic.md` | How the topic works now; only if behaviour changed |
| 23 Commit | Build | git | Everything above in one commit. If the wiki page was forgotten, a hook stops the commit once |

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

## Which file goes where

| You want to record | File | Written by | Changed later? |
|---|---|---|---|
| Where the project stands, what is open | `project/status.md` | both | Constantly; it describes only today |
| What to build and how it is accepted | `project/briefs/2026-12-14-restorable-delete.md` | idea | Not by the build agent |
| A rule that outlives one task | `project/decisions/001-soft-delete.md` | idea | Never rewritten, only marked "replaced by NNN" |
| How the product works today | `project/wiki/deleting.md` | build; idea only to correct it | Together with the code |
| How the product is built: lasting technical choices and rules | `CLAUDE.md`, "Technical foundation"; `docs/architecture.md` once it outgrows 15 lines | build, after asking you | Together with the code |
| An idea that is not decided | `project/ideas.md`, if the project keeps one | idea | Freely |
| How a large task will be done | `docs/plans/2026-12-14-restorable-delete.md` | build | While the task is open |
| A topic waiting for your decision | `docs/questions/2026-12-15-title.md` | build | No; `status.md` tracks whether it is open |
| What git cannot show | `docs/reports/2026-12-14-restorable-delete.md` | build | No |
| What was done | commit message | build | No |

**Names:** briefs, plans, reports and questions start with the date; decisions start with a running number. The rest of the name is a short title in English kebab-case. The content can be in your own language.

**`status.md` can hold one more section, "In progress".** The **Save progress** button has it written, so that you can clear the session in the middle of something. It goes away once the brief is written or the work is committed.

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
```
- ◆ Each open brief and question is one line in exactly this form. The session start script looks for `- [ ] [Title](briefs/….md)` and `- [ ] [Title](../docs/questions/….md)`; anything else is not announced.
- ◆ 30 lines at most, otherwise you get a warning.
- Only the present: no history and no list of finished work.

### `project/briefs/YYYY-MM-DD-title.md`
```markdown
Based on: [001](../decisions/001-soft-delete.md)

# Restorable delete

## Goal
Deleted to-dos can be brought back, because people delete by mistake.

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
```
- ◆ The "Based on" line comes first when the brief rests on a decision or an earlier brief, or answers a question. The same goes for decisions.
- An "Open questions" section is added only if any are left.
- It says what and why. How to do it is up to the build agent.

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

### `docs/plans/`, `docs/reports/`, `docs/questions/`
```markdown
Brief: [Restorable delete](../../project/briefs/2026-12-14-restorable-delete.md)

# Restorable delete: plan
…
```
- ◆ The first line links to the brief, if there is one. The rest is free.
- **Plan:** the steps, before a large task starts.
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

## Where the roles are kept

Outside your project, in the plugin's data folder: one small file per session that contains `idea` or `build`. A session without a file is a build session. Files older than 90 days are deleted.
