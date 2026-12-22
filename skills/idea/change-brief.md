# Withdraw or rename an unstarted brief

Use this only when the user asks to withdraw a particular unstarted brief or change its filename. Read the brief and its status row. Verify that work has not begun. If the target is unclear, ask for its name first. Require one unchecked link under `## Open briefs` or `## Açık işler`, with no note. Never remove a progress or acceptance note to qualify. Check for other references before a rename. If it would break them, explain and stop.

Show the proposed change and ask for separate confirmation using AskUserQuestion in Claude Code or request_user_input_async in Codex. Ask one question with exactly two options in the order shown. Substitute the exact status title and filename for Tags and tags.md, and the proposed title and unused filename for Labels and labels.md. Keep the existing title if only the filename changes.

| Action | Question | First option | Second option |
| --- | --- | --- | --- |
| Withdraw | Withdraw Tags (tags.md) and keep the file? | Withdraw brief | Keep unchanged |
| Geri çek | Tags (tags.md) geri çekilsin ve dosya kalsın mı? | Brief’i geri çek | Değiştirme |
| Rename | Rename Tags (tags.md) to Labels (labels.md)? | Rename brief | Keep unchanged |
| Yeniden adlandır | Tags (tags.md) yerine Labels (labels.md) kullanılsın mı? | Brief’i yeniden adlandır | Değiştirme |

In Codex run `git status --short` once after the selection to receive verification. Require the hook's "Approved only for this unbuilt brief" instruction. If a late selection cannot be verified, explain why and ask once for a fresh confirmation. On reported Skip or cancellation stop silently. On timeout or unavailable dialog leave the files untouched. A typed label alone grants nothing.

- Withdraw by removing only the selected row, including its line ending. Leave the file intact.
- Rename using the exact non-overwriting move command from the hook at the project root. Check the move succeeded before changing only the selected link in place. Keep the file contents unchanged.

Use Edit or direct apply_patch for the status row in a separate call. If a step fails, report the actual paths and remaining changes and stop. Never overwrite or undo other work. Verify the file and link, report the result and stop. No acceptance, commit or Build handover follows from this choice.
