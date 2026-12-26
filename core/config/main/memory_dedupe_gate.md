⚠️ Not saved — suspected duplicate (top_score={{top}} > {{gate}}). This call wrote nothing. Everything you saved before is still there exactly as it was, `{{slug}}` included; only the new node you tried to create was not made.

Existing node it overlaps:
{{candidates}}

Decide first whether what you are saving changes the truth value of that node's claim, then pick one:

- **Same thing, now changed or added to** (a value they corrected, a detail they added) → save it into that node: `memory_upsert(id="{{slug}}", claim="<the full up-to-date claim>")`. Do not make a second node for it.
- **A different claim** (its truth can be judged on its own; neither implies the other) → call `memory_upsert` again with `confirm_new=true` and `{{slug}}` in `links`. The gate only compares words; whether it is the same claim is your call.
- **Nothing new** → do not save; `{{slug}}` already says it.
