⚠️ Not saved yet — one check on `{{slug}}`. Your claim repeats requirements your owner taught you:
{{list}}

- Is it the same thing as one of them (your owner said it again, or changed it)? → update that one: `memory_upsert(id=<that slug>, claim=<the up-to-date wording>)`, and leave the repeat out of `{{slug}}`.
- Is `{{slug}}` a different thing that relies on them? → write only what is new, refer to them by slug instead of copying their content, then call `memory_upsert` again with id `{{slug}}`.
