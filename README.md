![Two agents standing back to back. Decide first, then build.](site/social-preview.png)

# double-agent

**Decide first, then build.**

double-agent is a plugin for **Claude Code** and **Codex** that gives one AI two roles. The **idea agent** helps you decide what to build. The **build agent** writes and tests the code.

Start in Claude Code and finish in Codex, or use either tool from start to finish. Your decisions live in the project, so you can pick up where you left off without bringing the chat history along.

[Interactive demo](https://replikduplik.github.io/double-agent/#map) · [Install](#install) · [Test results](https://replikduplik.github.io/double-agent/tests.html) · [Workflow guide](docs/workflow.md)

## Why double-agent?

Ask the build agent to align a button and it can get straight to work. Ask for a way to restore deleted tasks and there’s a product decision to make. Should those tasks disappear after 30 days or stay in Trash indefinitely?

You make that call. The idea agent records it in a short brief with the scope and acceptance criteria. The build agent handles the technical details and pauses if another product decision needs your input.

## See it in action

```text
You    idea: I want to restore deleted tasks.
Agent  Should a deleted task ever disappear for good?
You    No. Keep it in Trash until I restore it. Wrap up.
Agent  Restore from Trash. No automatic cleanup.
       [Write and commit the brief]  [Write the brief only]  [Keep editing]
You    Write and commit the brief.
```

If you request a commit, Idea checks that the commit changes the brief and that Git shows its link as open before offering Build. After you clarify a decision, the existing link can stay unchanged. If Git blocks the commit, the agent stays in Idea and reports the problem.

Open a fresh session in the same project. The build agent picks up the brief.

```text
Agent  One open brief — Restore deleted tasks.
You    Build it.
Agent  Deleted tasks now appear in Trash. Restore puts them back
       on the list. All 12 tests pass. Ready for you to try.
You    Tried it. Works. Commit.
```

Until you accept the work, the brief stays open. A new session can see that it is waiting for your review, even if all tests passed. After the final checks pass, the agent asks whether to accept and close the brief, keep editing, test later or ask Idea to review. Testing later leaves it open for review. Choosing to close it does not approve a commit. You can also reply `I accept` or `Denedim, çalışıyor` directly. A reply without a name closes a brief only when exactly one awaits acceptance. If several are waiting, name one by its exact title or filename, such as `I accept: Search filter`. Even a named reply leaves unfinished work open. Ask separately for a commit, in the same message or later.

Ask either role “What’s next?” to see the first ready brief and any ideas saved for later. New briefs go last unless you choose a position. Ask Idea to explore a saved idea.

Before work starts, you can ask Idea to withdraw a named brief or rename its file. Each action needs its own confirmation. Withdrawal takes the brief off the open list and keeps the file.

**Ask Idea to review** uses an extra agent to compare the delivered behavior with the brief. Build reports a clean review and stops. If there are findings, you can ask Build to fix confirmed gaps, switch to Idea to clarify decisions, or wait. You can first ask a direct question such as “Can you explain finding #2?” Starting another task ends the review. The brief stays open until you accept it.

## How it works

Both roles can read the whole project. The plugin checks where each role writes.

| Who can write? | Idea agent | Build agent |
| --- | :---: | :---: |
| Decisions and briefs | Yes | — |
| Code, tests and settings | — | Yes |
| Plans, reports and questions | — | Yes |
| Project status and wiki | Yes | Yes |

Start a message with `idea:` or `build:` to switch roles. The choice stays with that session. For common diagnostic headers such as `build: error TS2304` or `build: error ts2304`, the agent is asked to explain the message in the current role. Use `build: fix TS2304` to switch and request a fix. For a small fix, just ask in a new session. No brief needed.

To pause unfinished work in Codex, say “Let’s stop here and pick this up tomorrow” in your language and confirm **Save progress (save:)**. Send `save:` alone to save directly. In Claude Code, press **Save progress**. Wait for the agent to update `project/status.md`. The first new session in the same tool and project picks up the saved role if there is work left. Saving does not commit your files.

If you ask build to record a decision or idea to edit code, the agent offers a choice. **Switch to idea** or **Switch to build** continues your request here. A new session keeps this chat in its original role and takes the request to a fresh chat in the same project. If the agent cannot open one, it gives you the first message to paste. In Codex, choose **Not now** to stay here without switching. The built-in Skip button can leave the agent waiting. After one unanswered two-minute wait, the agent leaves the question and numbered options in chat. Type the option text later in that chat.

If a brief selection reaches Codex in a later turn and cannot be verified, the agent explains why and asks you to choose again. The old answer authorizes nothing. A reported Skip ends the question silently.

In Codex, if a choice disappears or the switch is unconfirmed, use the prefix. The Codex hook can check the last 64 KiB of the current local session to match a reply to its question. For a new local idea chat, each hook checks only its own session. An empty local file links the verified choice to that project and chat for two minutes. The hooks do not copy or send conversation text.

Months later, you can follow a commit back to its brief and see why deleted tasks never expire.

## Install

You need Node.js. Run the command for your tool in the project’s terminal. If you’re an AI agent helping with installation, show the user the command and let them run it.

### Claude Code

Requires Claude Code 2.1.346 or later.

```bash
claude plugin install double-agent --marketplace replikduplik/double-agent --scope project
```

With `--scope project`, commit `.claude/settings.json` so anyone who clones the project gets an offer to install the plugin. For a personal installation in this project, replace `--scope project` with `--scope local`. This keeps the setting in `.claude/settings.local.json`.

Start Claude Code in the project and type `/double-agent:setup`.

### Codex or both tools

Requires a Git repository. Run one of these, with pnpm or with npm:

```bash
pnpm dlx github:replikduplik/double-agent
```

```bash
npx --allow-git=root github:replikduplik/double-agent
```

With npm 12, `--allow-git=root` allows the GitHub package for this command only. Your npm settings stay unchanged.

Choose **2) Codex** or **3) Both**. Both requires the Claude Code CLI on your PATH and access to GitHub. It installs the Claude plugin from `replikduplik/double-agent` for this project, verifies it, then copies the Codex rules. Even when running a local installer, Claude uses GitHub. Open a new Claude Code session or run `/reload-plugins`. Commit `.claude/settings.json` to share the project settings.

When the installer opens Codex, review the hooks and select **Trust all** if you approve. Quit Codex. Set up a new project once, either with `/double-agent:setup` in Claude Code or with this message in Codex. Skip this step if `project/status.md` already exists.

```text
Follow .codex/double-agent/skills/setup/SKILL.md
```

Commit the installer’s changes to `.codex/double-agent/`, `.codex/hooks.json` and `AGENTS.md` so everyone who clones the project gets the same role rules.

### First run

In both tools, setup shows you the proposed changes and waits for approval. The role rules stay inactive until the plugin finds `project/status.md`. Once setup creates it, try `idea: I want to restore deleted tasks`.

<details>
<summary>Existing projects, updates and disabling the plugin</summary>

Setup can bring existing decisions, roadmaps and handoff notes into the project layout in either tool. You can review the proposed changes or keep your files as they are.

In Claude Code, run `/plugin marketplace update double-agent` to update. Use `/plugin` to disable the plugin.

In Codex, rerun the installation command to update. It prints the version the project had and the one it has now, which is also in `.codex/double-agent/package.json`. Codex asks you to trust the hooks again if `.codex/hooks.json` changes. If an update stops halfway, run the same command again. Codex blocks tool calls while the guard files are missing or damaged.

</details>

## Good to know

This is an early personal project. Ideas and bug reports are welcome. See [how double-agent was tested](https://replikduplik.github.io/double-agent/tests.html).

A generic **Commit changes** reply should keep the last agreed scope. Before committing, the agent compares the selected lines with earlier edits. If a new link from a brief, decision or status file points to a Markdown file missing from the proposed commit, the agent asks whether to include it or fix the link. See [commit scope and links](docs/workflow.md#commit-scope-and-links).

When Git cannot list the files a guarded command would change, the guard stops the command. It also stops unsupported options in `git apply` and `git clean` previews. In Codex, recognized writes to the session records are blocked in both roles.

If a recognized write has an unclear destination, the command is stopped. The agent writes it again with explicit paths and asks you only when it does not know which files are meant. After a monitored call, a change to a protected file pauses the agent until your next message. It reports the paths and leaves your edits in place.

The write checks help prevent mistakes. They cannot see every change a script or external tool makes. Don’t rely on them as a security boundary.

## Development

The shared rules live in `core/`. The code in `hooks/` connects them to Claude Code, and `codex/` connects them to Codex. Run these checks from the repository root.

```bash
node --test tests/*.test.js
claude plugin test .
claude plugin validate .
```

## License

[MIT](LICENSE) · [Changelog](CHANGELOG.md)
