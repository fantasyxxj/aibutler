⚠️ Not saved yet: `{{slug}}` is a new node with no `links`.

Memory is a graph. A query reaches a node either by its own words or by following links from a node it did hit, so an unlinked node is found only when someone happens to use its exact terms.

1. Think of the moment this must come to mind — what you will be doing then.
2. `memory_query` that moment and pick the 1–3 closest nodes that come up.
3. Call `memory_upsert` again with the same arguments plus `links="<slug> <slug>"`.

If you cannot tell when this will be needed, ask the person — their answer names the moment to query and link from. Do not store it unlinked.
