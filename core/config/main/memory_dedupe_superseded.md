⚠️ Gate: this claim was already overturned (top_score={{top}} > {{gate}})

What you are saving matches #{{id}} `{{slug}}`, which was superseded:
   {{claim}}

Superseded by:
{{by}}

Do not write an overturned claim back as if it were new — that brings the old answer back into every search.

- **The current claim above still holds** → nothing to save; if you have a new detail, add it to that memory instead.
- **The old claim is true again** (the owner changed back) → undo the ruling instead of writing a copy: `memory_admin(op='arbitrate', winner={{winner}}, loser={{id}}, undo=true)`, then arbitrate the other way if the newer one is now wrong.
- **This is a different claim that only shares words with the old one** → call `memory_upsert` again with `confirm_new=true`.
