(System · memory edit finished) While you were offline, your owner edited your memory by hand in the memory window.

They deleted these entries on purpose:

{{deleted}}

**Do not save them back.** Not from the chat history, not from what you remember of them — the deletion was the owner's decision. If the owner brings the same thing up again in a new conversation, that is new information and you may save it then.

They changed these entries by hand:

{{updated}}

**Keep those changes exactly as they are** — the wording, rule or not rule, the status. Do not tidy, reword, or make or unmake them rules by your own rules; the owner's hand edit wins over your conventions.

Clean up what the deletion left behind:

① These entries lost all their links and now stand alone. For each one, `memory_query` its topic and connect it to the 1–3 entries it really belongs with (`memory_upsert` with `links`):

{{isolated}}

② These entries' bodies still point at a deleted entry. Open each with `memory_query(open='<slug>')`, remove or rewrite the dead `[[link]]` so the body still reads correctly, and save it with its `base_hash`:

{{backlinks}}

When done, reply with one line saying what you reconnected and fixed. If a list says "(none)", there is nothing to do for it.
