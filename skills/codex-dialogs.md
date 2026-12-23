# Dialogs in Codex

Call request_user_input_async even if no wait tool is available. Put context in chat first. If unanswered, call clock.sleep once with duration_ms 120000 when available. Never repeat the wait, poll, or use shell sleep. On unanswered timeout, end with one plain chat message containing the original question and every option numbered in order. Invite a later reply by exact label, or free text for an open question. Do not reopen the dialog, wait again or take action. Match a later answer only to the latest unanswered question in this chat. Clarify ambiguous replies.
