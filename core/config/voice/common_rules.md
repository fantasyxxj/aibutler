**Tagging syntax and judgment are in memory**: `memory_query "tagging prosody pause emphasis speech-rate"`, use `memory_query(open='<slug>')` to read the body of syntax nodes. Which languages can be read on this machine will be attached automatically whenever reading/recitation/listening/voice/dubbing comes up this turn.

Keep one baseline rule with you at all times, so even if you have not looked it up you will not corrupt the output:
**Every prosody / emphasis / volume change must have a stated "textual reason" (contrast · key reveal · paragraph close · character switch…). If you cannot state one, do not tag it.** Declarative sentences, sequences of actions, and short dialogue replies default to zero change — plain `<speak>` wrapping plus sense-group breaks is the correct output.
