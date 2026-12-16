# <img src="site/icon.png" width="44" height="44" alt="" align="top"> double-agent

One agent, two roles, one folder. A plugin for Claude Code and Codex that keeps deciding *what* to build apart from building it. Use either tool, or both on the same project.

- The **idea agent** talks a topic through with you and writes the outcome down as a brief.
- The **build agent** picks up the brief in a fresh session and writes the code.

Neither can write in the other's area, so a product decision is never made silently in the middle of coding.

**[See how it works](https://replikduplik.github.io/double-agent/)**: one task, step by step, from a question in Claude Code to a commit in Codex.

> **A personal project.** Built by one person for their own work. Ideas and bug reports are welcome; there is no support or schedule. What was tested is summed up on the [Tests page](https://replikduplik.github.io/double-agent/tests.html).

> **Status: early draft.** The whole round, from an idea to a closed brief, has been tried in the terminal and in one real project in the desktop app.

## Install

**Claude Code** (2.1.295 or later): in a terminal, in your project, run

```bash
claude plugin install double-agent --marketplace replikduplik/double-agent --scope project
```

then start Claude Code there and type `/double-agent:setup`. Install it in each project rather than for your whole account: a global install runs its hooks in every project you open.

**Codex**: in a terminal, in your project (needs Node, pnpm and git), run

```bash
pnpm dlx github:replikduplik/double-agent
```

It asks which tools you use, sets up Codex and tells you the next step. Details are in [Try it](#try-it).

**If you are an agent asked to install this:** give the user the line for their tool. Do not run it yourself: the plugin install is the user's choice, and the Codex installer asks the user which tools to use and installs nothing without a terminal.

## See it in action

```text
you     idea: deleted to-dos should be recoverable
claude  Should a deleted to-do ever disappear for good? …
you     no, never. wrap up
claude  Decided: … Out of scope: … Shall I write the brief?
you     yes
```

That leaves `project/decisions/001-soft-delete.md` and `project/briefs/2026-12-14-restorable-delete.md`. Then, in a new session:

```text
        double-agent: 1 open brief(s): Restorable delete
you     do the open brief
claude  Done, 12 tests pass. Not committed yet.
you     tried it, works. commit
```

## How it works

```mermaid
flowchart TB
    subgraph idea["💡 Idea agent"]
        explore["<b>Explore</b><br/>one question at a time,<br/>no files written"]
        wrap["<b>Wrap up</b><br/>decided, out of scope,<br/>still open"]
        brief["<b>Write the brief</b><br/>and check it<br/>with fresh eyes"]
    end

    subgraph build["🔨 Build agent"]
        start["<b>New session</b><br/>announces open<br/>briefs and questions"]
        code["<b>Build</b><br/>code, tests, checks"]
        question["<b>Ask</b><br/>docs/questions/"]
        accept{"You try it"}
        done["<b>Commit</b><br/>code, brief, wiki and<br/>status.md together"]
    end

    explore -->|topic is clear| wrap
    wrap -->|you approve| brief
    wrap -->|not yet| explore
    brief -->|listed in status.md| start
    start -->|you say go| code
    code -->|needs a product decision| question
    question -->|you take it back to idea:| explore
    code --> accept
    accept -->|needs changes| code
    accept -->|accepted| done
```

What is written at each step, and in which format, is in [docs/workflow.md](docs/workflow.md).

Small tasks skip all of this. For a typo or a one-file fix, just ask for it in a new session.

## Who writes where

```mermaid
flowchart LR
    ideaAgent(["💡 Idea agent"])
    buildAgent(["🔨 Build agent"])

    subgraph project["project/"]
        knowledge["briefs/<br/>decisions/"]
        status["status.md<br/>wiki/"]
    end

    subgraph rest["everything else"]
        docs["docs/<br/>plans, reports, questions"]
        src["code and settings"]
    end

    ideaAgent -->|writes| knowledge
    ideaAgent -->|writes| status
    buildAgent -->|writes| status
    buildAgent -->|writes| docs
    buildAgent -->|writes| src
```

Both agents can read everything. They share two places, which hold facts rather than decisions:

- `status.md`, a page of 30 lines at most, says where the project stands and which briefs and questions are open.
- `wiki/` says how the product works today, one short page per topic. It changes in the same commit as the code, and every new session gets the list of pages. So an agent opens one page instead of piecing the answer together from old briefs.

How the product is built, such as the main technical choices and the rules code must not break, has a short section in `CLAUDE.md`. When it outgrows that, it moves to `docs/architecture.md`.

**You do not have to keep the roles in mind.** Just write what you want. If you bring a new idea to the build agent, it asks whether to talk it through first or to build a simple version. When a brief is ready, or you tell the idea agent to start coding, it asks whether to go on with building. Pick **Switch to idea** or **Switch to build** in the question, and the same conversation goes on in the other role. An agent can only offer the switch, never make it.

You can also switch yourself at any time. A new session starts as the build agent, unless you saved unfinished work as the idea agent. Start a message with a prefix; the role then lasts for the whole session.

| Type | To become |
|---|---|
| `idea: …` | the idea agent |
| `build: …` | the build agent |

`/double-agent:idea` and `/double-agent:build` do the same, and so does the button in the row above the prompt:

```text
🔨 build · 2 uncommitted · open brief: Restorable delete  [ Save progress ] [ Switch to idea ]
```

The row always shows the current role and what is open. The buttons are hidden while Claude works, so they never change the role in the middle of a task.

## Finding out why

Each file links to the older one it rests on, so any line of code can be traced back to its reason.

```mermaid
flowchart LR
    line["line of code"] -->|git blame| commit["commit<br/><i>Brief: 2026-12-14-…</i>"]
    commit -->|names| brief["brief<br/><i>what and why</i>"]
    brief -->|based on| decision["decision<br/><i>the lasting rule</i>"]
```

## When can I clear the session?

After a task is committed, or once a brief is written, any time: everything the next session needs is in the files.

In the middle of something, press **Save progress** above the prompt first and wait until Claude says it is saved. It writes what is unfinished to `status.md` in a few lines: what you decided, what is only proposed and the next step. The next session tells you about it, offers to go on and starts in the role you saved in. Once the work is done, the lines are removed.

## What happens at session start

The agent gets its role, the open briefs and questions, the last five commits and, if there are any, uncommitted files. The open ones are also shown to you. You get a warning when:

- `status.md` has fallen behind the commits,
- `status.md` is longer than 30 lines,
- a link points to a file that does not exist.

## Try it

Needs Node and Claude Code 2.1.295 or later. In a terminal, in your project, install the plugin for this project only:

```bash
claude plugin install double-agent --marketplace replikduplik/double-agent --scope project
```

This writes it into the project's `.claude/settings.json`; commit that file and everyone who clones the project is offered the plugin. To keep it to yourself, use `--scope local` instead, which writes the uncommitted `.claude/settings.local.json`. Avoid the default scope, `user`: it would run the hooks in every project you open, and a folder above yours that holds `project/status.md` would switch the roles on in all projects below it.

Then start Claude Code in the project and type:

```text
/double-agent:setup
```

It looks at your project, shows you what it would write and waits for your yes. It creates `project/status.md`, adds a section to `CLAUDE.md` and, if you want to keep `project/` out of git, a line to `.gitignore`. After that you can start with `idea:` right away. In a project without `project/status.md` the plugin does nothing.

**Already have a roadmap, a decision log or handoff notes?** Setup offers to bring them into the layout. It reads the documents, compares them with the code and shows you what would go where. After your yes it works on a new branch: decisions keep their numbers and wording, open work becomes briefs, and a document is removed only when everything that matters in it has a new place and git can bring it back. You can also keep the old documents as they are.

To update, run `/plugin marketplace update double-agent`; a new version arrives when its version number goes up. To turn it off, disable the plugin with `/plugin`. To try a local copy instead, start Claude Code with `claude --plugin-dir /path/to/double-agent`.

### In Codex

Needs Node, pnpm, and git in the project. In a terminal, in your project, run:

```bash
pnpm dlx github:replikduplik/double-agent
```

You pick Claude Code, Codex or both. For Codex it copies the rules into `.codex/double-agent/`, writes `.codex/hooks.json` and adds a line to `AGENTS.md` that points Codex to `CLAUDE.md`. Commit these files, so everyone who clones the project gets them.

Codex runs the hooks only after you trust them, so the installer then opens Codex in the project: pick **Trust all** and quit (the desktop app has no trust screen, but uses the CLI's choice). Then, in a Codex chat in the project, write:

```text
Follow .codex/double-agent/skills/setup/SKILL.md
```

It looks at your project and writes `project/status.md` and the section in `CLAUDE.md`, as in Claude Code. After that every new Codex session starts as the build agent.

What differs from Claude Code:
- Switch roles by starting a message with `idea:` or `build:`. There is no row of buttons above the prompt and no **Save progress**.
- Codex lets a tool run when its hook cannot start, for example without Node or outside a git repository. The guard itself blocks on every error it can catch.
- To update, run the `pnpm dlx` line again yourself: the guard does not let an agent change its own files. Codex asks you to trust the hooks again only if `.codex/hooks.json` changed.

## Good to know

The way the idea agent asks questions owes a lot to the brainstorming skill of Superpowers.

**Using Superpowers too?** Use double-agent for brainstorming and plans, and [Superpowers](https://github.com/obra/superpowers) for debugging and testing. Its brainstorming skill writes its own design file under `docs/`, where the idea agent cannot write. The two have not been tried together yet.

The guard is a guard rail, not a security boundary. It blocks file edits and the common ways of writing from the terminal: `>` and `>>`, `tee`, `rm`, `mv`, `cp`, `mkdir`, `touch`, `sed -i`, `git mv`, `git rm` and the like, also after `cd` and inside `bash -c`; a command it cannot read is blocked. It does not see files a script writes by itself (`npm run format`, `node build.js`), `find -delete`, `xargs rm`, `git -C`, files that change when switching branches, or MCP tools. What has been tried is summed up on the [Tests page](https://replikduplik.github.io/double-agent/tests.html).

Run the tests with `node --test tests/*.test.js` and `claude plugin test .`. The rules live in `core/`; `hooks/` adapts them to Claude Code and `codex/` to Codex.

## License

MIT, see [LICENSE](LICENSE). Changes are listed in [CHANGELOG.md](CHANGELOG.md).
