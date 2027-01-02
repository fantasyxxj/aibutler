⚠️ Not saved — suspected duplicate (top_score={{top}} > {{gate}}). This call wrote nothing. Everything you saved before is still there exactly as it was, `{{slug}}` included; only the new node you tried to create was not made.

Existing node it overlaps:
{{candidates}}

The gate only compares words; whether it is the same thing is your call:

- **A statement about the same thing** → save into that node: `memory_upsert(id="{{slug}}", claim="<the full up-to-date claim>")`. Do not make a second node for it.
- **A statement about a different thing** → call `memory_upsert` again with `confirm_new=true` and `{{slug}}` in `links`.
- **Nothing new** → do not save; `{{slug}}` already says it.
