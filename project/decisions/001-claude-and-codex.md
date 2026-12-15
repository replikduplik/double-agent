# 001 · Claude Code and Codex, chosen at setup

Decided 15 December 2026.

## Decision
double-agent supports two tools: Claude Code and Codex. At setup the user picks Claude Code, Codex or both. With either tool alone the whole round works: idea, brief, build. With both, they share the same `project/` files, so a brief written in one can be built in the other.

The rules (roles, write areas, what a brief holds) are written once and shared. Each tool gets a thin adapter that applies them with what that tool offers: session start, the role choice and the write guard.

Agents calling each other is not part of this decision. It stays off until it is shown to be read-only and to stop when a quota runs out, without paid use.

## Reason
Users keep the tool they already work in, and those who use both get one workflow across them.

## Rejected
- **A third tool, Antigravity (agy).** Some accounts are reported to have been banned, so it is not offered. This report has not been checked.
- **Claude Code only.** It would have been simpler, but it would leave out Codex users.
