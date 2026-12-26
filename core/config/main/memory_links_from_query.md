⚠️ Not saved yet: a new node's `links` must be slugs that a `memory_query` returned in this same turn, and none of the ones you gave for `{{slug}}` did (or you have not run `memory_query` this turn). Slugs remembered from earlier turns do not count.

Run `memory_query` now, worded as the moment this entry will be needed: the action and "how to do it", plus the person's name if the entry is about a person. Then call `memory_upsert` again with the same arguments and `links` set to 1–3 slugs from those results.

If that query shows nothing it belongs with, ask the person when this applies, then query that situation and link from it.
