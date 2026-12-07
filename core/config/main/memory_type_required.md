⚠️ Not saved yet: `{{slug}}` is a new node and `type` is empty.

Call `memory_upsert` again with the same arguments plus `type`, picked by what it is about:

- Lasting facts about this person and their life (identity, background, family, likes and dislikes, health, their own routines) → `user`
- How you should do your work, as someone taught or corrected it, including how they want things shown to them → `feedback`
- A checked fact about the world or a system → `reference`
- Holds only for now or for one day — a score or result, what was practised or asked that day, a current weak point or level, progress, a goal or plan with a date → `project` (with exit_criteria)

Before choosing `user` or `reference`, ask: will this certainly still be true next week? If not, it is `project`.

Start the id with the same prefix as the type.
