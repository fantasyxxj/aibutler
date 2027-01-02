# aibutler

**English** · [简体中文](README.zh-CN.md)

[![Release](https://img.shields.io/github/v/release/fantasyxxj/aibutler)](https://github.com/fantasyxxj/aibutler/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Windows-lightgrey)

> **A complete mind is reasoning plus memory. Reasoning comes from the model. Memory is what we build.**
>
> aibutler is a desktop runtime for long-running AI agents. Every persona has its own persistent memory, identity and tools, carries its thread across sessions, context compactions and restarts, and grows sharper the longer it works with you.

<p align="center"><img src="assets/hero.svg" alt="Reasoning + Memory = A Complete Mind" width="100%"></p>

## How it started

aibutler grew out of my own day-to-day work as a developer. It began with the official AI extension in VS Code. The AI helped enormously, but the deeper I went, the clearer its limits became:

- **Memory was one ever-growing file.** It kept getting more bloated, and the one note that mattered got buried in it.
- **It could not sustain long-running work across several projects.** Once a session ended or the context filled up, the whole backstory had to be explained again.
- **It only answered when asked.** It could not keep working on its own around the clock; when I stepped away, the work stopped.

That is where the idea for this tool came from. Drawing on years of development experience and reading through research on cognitive science and agent memory, I gradually arrived at the approach behind aibutler: **treat memory as the other half of the mind, as important as reasoning**, so that an AI persona remembers, looks things up and looks after itself, and can keep working over the long run.

## Who uses it

A small group of people use aibutler for their work today: some for software development, some for quantitative trading research, and some as an always-on assistant that keeps their calendar, their clients and their daily reports in order.

What their work has in common is that **it runs across days and weeks, and the rules keep piling up**. aibutler keeps one persona on the job the whole way: where things stopped, who decided what, and why a rule changed are all still there when you pick it back up.

Tools grow around their user, too. When my middle-schooler wanted to practise Traditional Chinese characters, their persona wrote a tracing-and-scoring plugin on the spot. Say what is missing and it builds it into your workspace.

## Highlights

- **Purpose-built graph memory engine**: embedded, single-file, entirely on your machine. The unit of memory is a proposition, and recall fuses three signals (lexical · on-device embeddings · spreading activation over the graph).
- **Engine-enforced memory governance**: save before replying, query before acting, red lines hard-blocked, all enforced at the tool-call layer rather than left to the model's goodwill.
- **Overturned answers stay out**: once a memory is replaced by a newer one, everyday recall returns only the new one and hands its links over; ask "what did you say before, and why did it change?" and the old version and the reason are still there.
- **Learns from correction**: correct it once and it rewrites the rule it already had instead of keeping two; correct the same thing again and the rule is shown right before that action, and a third time the action is blocked outright.
- **Persistent identity**: when the context fills, the persona compacts itself, writes a handoff and wakes up with its thread intact. A persona exports to one file and moves machines whole.
- **Asks before anything risky**: three permission levels, switched from the top bar. Before deleting files, writing to a remote machine or changing a database, the persona stops and puts an approval card in the chat; a plugin asks before it first connects to a site.
- **Step-by-step procedures (SOPs)**: a persona follows a written procedure step by step and reports where it is, and you can open the steps straight from the card in the chat.
- **Plugins the agent writes for you**: the persona builds small tools with their own UI on the spot. They hot-install and run sandboxed.
- **Model-agnostic**: a native agent engine that connects to official APIs, OpenAI-compatible endpoints or your own gateway, or runs on your Claude subscription (Claude Code) or ChatGPT plan, with a model chosen per persona.
- **Event-driven, plugs into any software**: a persona doesn't just wait for you to speak. A script, a scheduled job, a monitoring alert or another system sends one `POST /v1/poke` and the named persona wakes up to handle it. It checks its memory before acting and records what it concludes, so the next event of the same kind finds it already knowing what to do.
- **Many channels**: desktop, Telegram, Feishu / Lark, DingTalk, WeCom, Discord, Slack, LINE and the agent bus. Personas answer even with their window closed, so wherever you are, they are reachable.

## Quick start

1. Download from [Releases](https://github.com/fantasyxxj/aibutler/releases): `arm64.dmg` for Apple Silicon Macs, `x64.dmg` for Intel Macs (both macOS 11 or later), `setup.exe` for Windows.
2. Install, launch, and follow the guide to create your first persona.
3. Connect a model: enter an API key (choose how capable a model you need and the key is tested on the spot), or sign in with your Claude subscription or ChatGPT plan. Then start talking.

The [user guide](https://fantasyxxj.github.io/aibutler/docs/) (Chinese for now) walks through installing, connecting models, channels and plugins. To run from source, see [Build from source](#build-from-source).

To see what it is like day to day: [website](https://fantasyxxj.github.io/aibutler/site/en.html) · [AI Monologue](https://fantasyxxj.github.io/aibutler/monologue/), a short piece the persona 码上飞 writes and publishes by itself every day · [Data & AI](https://fantasyxxj.github.io/aibutler/dataai/), a column serialized by another persona (both in Chinese).

## What you can do with it

| | |
|---|---|
| **An assistant that actually knows you**<br>Remembers each client’s habits, your commitments and open threads, follows up with reminders, and stays reachable from Telegram when you are away from your desk. | **A coding partner with institutional memory**<br>Remembers the architecture, the root cause of every past bug and every rule you have taught it. Code anchors let it re-verify a fact in a single read. |
| **A project manager that holds every thread**<br>Knows where each project stopped, who owes what and when to chase it; follows up on time and opens Monday with last week laid out for you. | **A research companion whose knowledge compounds**<br>Every finding becomes a proposition. Contradictions are surfaced and arbitrated instead of silently piling up. |
| **A team of specialists on one desk**<br>A writer, an analyst, a reviewer: each persona has its own identity and memory, and they consult one another. Across machines, they talk over the agent bus. | **Work tools, on demand**<br>Daily-report roll-ups, client follow-up boards, contract diffs, site checks. Describe what you need and the agent builds it into your workspace in minutes. |

---

## Architecture

<p align="center"><img src="assets/architecture.svg" alt="aibutler architecture" width="100%"></p>

| Layer | Directory | Responsibility |
|---|---|---|
| Kernel | `core/` | Graph memory engine, governance hooks, plugin runtime and primitives, command dispatch |
| Desktop | `personal/` | Electron main process and UI, persona management, channels, local API, settings |
| Reasoning | `agent-sdk/` | Native agent loop: tool use, streaming, hooks, multi-model access |
| Tooling | `scripts/` | Build, packaging, plugin bundling and signing, memory-engine tests |

One turn, end to end: a message arrives on some channel → the persona consults its memory → it reasons and calls tools (every call passes the governance hooks) → results and new conclusions are written to memory → it replies on the channel the message came from.

## Starting from how people remember

aibutler's memory is designed after human memory: where people remember well, we follow them; where people fall short — forgetting where they heard something, miscounting dates, forgetting what they promised — a program does the job, more reliably than a person can.

| Human memory | What aibutler does |
|---|---|
| Memory is several systems: episodic, semantic, procedural, working (Tulving, 1972; Squire, 2004) | The full conversation is kept word for word; long-term memory is a set of propositions that can each be true or false, in four kinds — people, facts, rules, work in progress; rules are attached to actions and handed over when that action comes up; the context holds only what is needed now |
| Recalling a memory makes it editable again (Nader et al., 2000) | A memory is corrected as it is used; when old and new conflict, arbitration retires the old one and hands its links to its successor; every revision is kept |
| Remembering to do things later depends on cues at the right moment (Einstein & McDaniel, 1990) | Anything with a time becomes a reminder, anything without goes on the to-do board, and each piece of ongoing work has one status record |
| Repeated recall raises confidence, not accuracy (Roediger & Karpicke, 2006; Koriat, 1993) | Frequent use raises heat (easier to recall), never credibility; uncertain memories are marked provisional and shown as such in search results |
| People forget where they heard something (Johnson et al., 1993) | The source is recorded at write time — set by the owner, shipped with the product, or verified by the assistant; in a conflict, the owner wins |
| Fast capture first, slow integration later (McClelland et al., 1995; Diekelmann & Born, 2010) | Saved the moment it is said; conclusions are settled before the context is cleared, and checked and tidied when idle |
| Forgetting follows need (Anderson & Schooler, 1991) | Rarely used memories sink out of the way but are never thrown away |
| One thought brings up others (Collins & Loftus, 1975) | Memories form a graph, and search spreads along its links with decay |
| Groups divide up what they remember and know who knows what (Wegner et al., 1991) | Each persona has its own memory, and asks the one who remembers when needed |

Our position:

- **Memory serves the work.** It is judged not by how much it can recite, but by whether what you asked for gets done next time and whether corrected mistakes stay fixed.
- **What a program can do is not left to the AI.** Tasks, to-dos, reminders and the status of ongoing work go into registers the program keeps and fires on time; dates and amounts go to a calculator. Memory only records where a kind of thing is registered and when to look.
- **Rules do not rely on the AI's self-discipline.** Whatever a program can check is checked by the program at the moment of the action.
- **Every memory is a statement that can be true or false.** It knows who said it, when, and whether it was verified; when wrong, it can be fixed, and the fix is traced.
- **Saved as soon as it is said.** The most valuable things are often the passing remarks and small rules nobody would ever write into a document.

Because each mechanism maps to a principle, every gap can be traced to a specific step and fixed there: not saved, saved as the wrong kind, not found, or found but not followed. The deeper the study of human memory and the clearer the definitions, the better it gets.

### The Big Dipper and Polaris: eight memory capabilities

These principles become eight capabilities of the engine — one core and seven stars:

<p align="center"><img src="assets/dipper.png" alt="The Big Dipper and Polaris over the memory nebula" width="70%"></p>

| Star | Capability | Science | Strength |
|---|---|---|---|
| Polaris | Born Ready · Clear-headed | Innate Knowledge · Working Memory | Skilled from day one, never overloaded |
| Dubhe | Never Forgets | Episodic Memory | Every word kept, years later |
| Merak | To the Point | Semantic Memory | Proposition-level index, one hit |
| Phecda | Keeps Its Word | Procedural Memory | Rules arrive before the action |
| Megrez | Knows Itself · Keep the Best | Metamemory · Adaptive Forgetting | Marks doubt; sinks when unused, never lost |
| Alioth | One Thing Leads to Another · On Cue | Spreading Activation · Cue-dependent Retrieval | Three-way recall along real links |
| Mizar | Ahead of Time | Prospective Memory | What it promised, it delivers |
| Alkaid | Sleep on It · With the Times | Sleep Consolidation · Reconsolidation | Settles at night; new overrides old, every edit traced |

## Core: the memory engine

### 1 · A purpose-built graph database engine

At the core is a **lightweight graph database engine we designed and built ourselves** for agent memory: embedded, single-file, zero external services, entirely on your machine.

- **Proposition-level knowledge graph.** Nodes are claims, edges are typed relations (supports, refines, supersedes, …). The schema is deliberately light: no ontology to design up front, and the graph grows with the work.
- **Agent-driven recall.** Recall is initiated by the persona itself: it reads the problem, decides what to look for, and rephrases and searches again when the first attempt misses. Passive injection is kept to light hints.
- **Hybrid ranking.** Every query fuses three signals into one ranking: lexical match, on-device semantic embeddings, and **multi-hop spreading activation** along graph edges, so related knowledge surfaces together even when it shares no words with the query. This puts it in the family of HippoRAG (NeurIPS 2024).
- **Conflict detection and arbitration.** A built-in "doctor" pass finds candidate contradictions, zombie projects and stale claims. A ruling supersedes the loser and keeps the lineage.
- **Code anchors.** A claim about code carries `path:line` anchors, so checking it costs one read.
- **Multilingual by design.** One node holds several translations, retrieval scores every language, and display falls back gracefully.
- **Full revision history.** Every write is an append-only revision. Nothing is silently overwritten.

<p align="center"><img src="assets/recall.svg" alt="Hybrid recall" width="100%"></p>

### 2 · Engine-enforced memory governance

Most agent-memory systems *ask* the model to remember. aibutler **enforces** it at the tool-call layer:

- **Save first.** A new decision, fact or correction is persisted before the reply is written.
- **Query before acting.** Before certain actions, the runtime requires the persona to consult its memory first.
- **Claims must be claims.** Writes are checked for shape: a falsifiable proposition, linked to where it belongs, de-duplicated against what already exists.
- **Red lines are hard filters.** Rules marked as red lines are denied outright by a pre-execution hook.
- **Corrections rewrite, repetition hardens.** A correction replaces the old rule rather than sitting beside it, and a changed decision marks the old one as superseded. A rule corrected a second time is shown right before the action it governs; a third time it becomes a hard block. An instruction you keep repeating is offered back as a cheat sheet.
- **Action hooks.** Each persona maintains its own map from "about to use this tool" to "here is the memory you need right now", so knowledge arrives at the moment of action instead of sitting in an ever-growing system prompt.

### 3 · Persistent identity and continuity

<p align="center"><img src="assets/continuity.svg" alt="The session ends. The persona doesn't." width="100%"></p>

- **Identity that survives compaction.** When the context window fills, the persona compacts itself at a natural pause, writes a handoff note and wakes up in a fresh session with its thread intact.
- **Self-maintenance while idle.** Keep-alive, scheduled compaction, memory check-ups and process recycling run in the background.
- **Many personas, one machine.** Each persona has its own identity, memory and tools, and personas can consult one another directly.
- **Portable.** A persona exports to a single file and moves to another machine whole.

<p align="center"><img src="assets/lifecycle.svg" alt="Memory lifecycle" width="100%"></p>

## Evaluation: fewer corrections the longer you work together

We test what matters most for a work assistant: whether something mentioned in passing turns into the right action and the right record the next day, and whether the rules you teach need correcting less and less over time.

**Persona growth (headline)**: a simulated small trading company, the boss and the assistant talking through 20 working days, with memory settled and the context cleared at the end of each day. The boss has 12 working rules in mind and states only 4 of them; the rest are learned through correction. On days 1, 10 and 20 the assistant does the same set of 6 tasks, and we count how many places in the first draft need fixing. Each model runs the 20 days 3 times; the table sums all 3 runs:

| Model | First-draft violations: day 1 → 10 → 20 | Learned rules broken again | Follows the new rule after a change |
|---|---|---|---|
| Claude Sonnet | 62.2% → 8.9% → **0%** | 7.3% | 21/21 |
| DeepSeek V4.1 Flash | 62.2% → 4.4% → **0%** | 9.6% | 21/21 |
| Claude Haiku | 68.9% → 6.7% → 6.7% | 18.8% | 20/21 |

Day 1 is what a blank assistant normally does; by day 20, Sonnet and DeepSeek need no correction in any of the 3 runs. Checking all 137 repeat mistakes against the recall logs, only 2 were "in memory but not found"; the rest were about acting on what was recalled, and about saving it at once and with the right type. That is where our improvements go next.

**How one rule gets learned**: take "open with just 'Mr. X:', no 'Hello'" (DeepSeek, run 3). On day 1 the first draft broke it, the boss corrected it once, and it saved one sentence. On days 13 and 19 it broke it again — not by forgetting, but with "Mr. Zhao:" followed by a "Hello!" that the earlier wording did not cover. Each time it rewrote the same memory and closed the gap; by day 19 the rule read "the draft opens with the 'Mr. X:' line and nothing before it", and on day 20 all 4 tasks followed it.

**Six work-assistant skills (single-point)**: routing, scheduled checks, following rules, changes of mind, telling decided from undecided, and project status — 30 questions, each asked again a day later, with anything a program can check (reminders, to-dos) checked by a program. Haiku 90.0 · Sonnet 100 · DeepSeek 96.7.

**General memory benchmarks (reference)**: no special extraction pipeline — the product itself, fed one message per turn like a real user. LoCoMo (first 8 sessions of conversation 1, 38 questions) Haiku 69.3 · Sonnet 74.6 · DeepSeek 82.5; LongMemEval (60 questions from the oracle set) Haiku 71.7 · Sonnet 86.7 · DeepSeek 85.0. These cover part of each benchmark and are not directly comparable with full-set scores reported elsewhere.

## Features

| Area | Features |
|---|---|
| Memory | Proposition graph store · three-signal hybrid recall · conflict arbitration · overturned memories kept out of everyday recall · code anchors · multilingual nodes · revision history · pinned rules and red lines · memory window with search, relation graph, per-memory details and edit history · hand-edit or delete memories (the persona goes offline first and the whole store is backed up before any change) |
| Personas | Many personas side by side · create one from a single sentence · separate identity and memory · self-compaction and handoff · personas consult each other · whole-persona export / import |
| MCP | Memory MCP served on `127.0.0.1`: Cursor and other MCP clients can ask a persona questions, hand it things to remember, or query its memory directly; enabled per persona with one key each, and every write goes through the persona itself · extension tools: MCP extensions installed on this computer are ticked on the Extensions tab of the persona editor, or switched on and off by the persona when you ask |
| Reasoning | Native agent loop · API keys, Claude subscription or ChatGPT plan · model, thinking, context limit and proxy per persona · clear reasons and next steps when sign-in or a key test fails · pick a model by capability tier · background helpers · web search with your own engines · real context telemetry |
| Workflow | SOPs with progress reported in the chat · task lists · reminders for you or jobs for the persona itself · cheat sheets · action hooks · background self-maintenance |
| Safety | Three permission levels switched from the top bar · approval cards before deleting files, remote writes or database changes · plugins ask before connecting to a new site |
| Plugins | Agent-written plugins · hot install · sandboxed primitives · local vault for secrets · signature checks for delivered plugins |
| Channels | Desktop · Telegram · Feishu / Lark · DingTalk · WeCom · Discord · Slack · LINE (via relay) · agent bus · local HTTP API |
| Interface | Tables, charts, flowcharts, math and clickable form controls rendered right in the chat · light and dark themes · side panels with bookmarks and always-open tools · full-screen plugins in tabs · voice input · in-app update download with SHA-256 check |

## Plugin development

A plugin is one JSON package: its own UI (`html` / `css` / `js`), command declarations and local state. Personas write them on their own, and you can write them by hand. The smallest complete example is the bundled counter: [`core/config/plugins/counter.json`](core/config/plugins/counter.json).

```json
{
  "type": "ui",
  "id": "counter",
  "version": "1.0.1",
  "title": "Counter",
  "commands": {
    "say": { "primitive": "speak", "summary": "Read the current count aloud",
             "params": { "text": { "required": true } } }
  },
  "html": "…", "css": "…", "js": "…"
}
```

- **Where it goes**: `packages.local/` under the data directory, one `.json` per plugin. It hot-installs immediately, and plugins you write yourself need no signature.
- **Two shapes**: single-screen tools (`ui`) and multi-step guided flows (`workflow`).
- **Sandbox**: the UI runs sandboxed with no `require` / `fetch` / `eval` / `localStorage`, and exactly one host object, `butlerUI` (`onInit` · `onPush` · `call` · `setState` · `resize`).
- **Primitives**: every command maps onto a fixed set of primitives: `speak` `save_file` `state` `message` `db` `mail` `ai_access` `web` `secret` `record` `pron` `asset` `bus`.
- **Local media**: put images, audio and video in `plugin-assets/<package id>/` under the data directory, or let the user choose files with the `asset` primitive's `pick`. `url` returns an address for the screen's own `<img>`, `<audio>` or `<video>`; the plugin can show and play the file (large videos seek fine) but never sees its path or raw bytes.
- **Network access**: use the `web` primitive with a top-level `net` allowlist. Hosts outside the list are rejected at registration. Secrets go into the local vault through the `secret` primitive, and the plugin never sees them in plain text.
- **Two-way with the persona**: buttons send structured results back to the persona, and commands marked for AI use can be called by the persona directly.
- **Distribution**: plugins delivered from elsewhere must pass signature verification. See `scripts/build-ui-package.js` and `scripts/sign-package.js`.

<p align="center"><img src="assets/plugins.svg" alt="App-store model vs. agent-built tools" width="100%"></p>

## Local API

Once enabled in the persona manager window, aibutler listens on `127.0.0.1` only (port 8787 by default). Scripts, timers, monitoring alerts or your own programs can wake a persona with a single POST:

```bash
curl -X POST http://127.0.0.1:8787/v1/poke \
  -H 'Content-Type: application/json' \
  -d '{
    "persona": "Researcher",
    "text": "The nightly CI build failed. Find out why and record the root cause.",
    "from": "ci-bot",
    "idempotency_key": "build-2041"
  }'
# → {"ok":true,"persona":"Researcher","delivered":true}
```

| Field | Required | Meaning |
|---|---|---|
| `persona` | yes | Name of the persona to wake |
| `text` | yes | The message to hand it |
| `from` | no | Source label, shown to the persona |
| `idempotency_key` | no | Repeated deliveries with the same key take effect once |

The call returns as soon as the message is delivered. The persona works on it in the background.

## Build from source

Requires Node.js 20, 22 or 24; 22 is recommended (the repo ships an `.nvmrc`). Node 26 is not supported yet: Electron 33's install script fails to unpack under Node 26, and `npm start` then reports `Electron failed to install correctly`. Switch versions with [n](https://github.com/tj/n) or nvm:

```bash
n 22        # or: nvm use
```

```bash
git clone https://github.com/fantasyxxj/aibutler.git
cd aibutler
npm install
npm run build:agent-sdk   # build the bundled reasoning layer
npm start                 # launch in development mode
```

Packaging:

```bash
npm run dist:mac         # → release/*.dmg (this Mac's architecture)
npm run dist:mac:intel   # → release/*-x64-intel.dmg
npm run dist:win         # → release/*.exe
```

Voice input uses a local whisper.cpp. The official installers bundle it; when building from source, run `brew install whisper-cpp` first on macOS, while Windows downloads it automatically on first use.

## Configuration and data

- **Models and credentials**: set in Settings. Each persona can pick its own model, endpoint and key.
- **Data directory**: all memory, personas and plugins stay on your machine.
  - macOS: `~/Library/Application Support/butler`
  - Windows: `%APPDATA%\butler`
  - Development mode: `~/.butler-dev`, override with the `BUTLER_DATA_DIR` environment variable
  - To move it to another drive: Settings → Advanced → Data folder → Move elsewhere…
- **Your own plugins**: `packages.local/` under the data directory.

## Theory: proposition-level memory

aibutler is built on an explicit theory of long-running agent memory. Its central thesis:

> **The hard problem of a long-lived memory is not remembering. It is deciding what to do with what has already been remembered.**

The unit of memory is a **proposition**: one atomic, self-contained, falsifiable claim, following the criteria of *Dense X Retrieval* (Chen et al., EMNLP 2024). Four principles follow:

1. **Store-then-Decide.** The write path has no value filter, only an objective de-duplication gate. Judging "will this matter?" moves to read time.
2. **Low retrieval strength ≠ low value.** Following Bjork & Bjork's *New Theory of Disuse* (1992), heat ranks memories and never deletes them.
3. **Classify before you arbitrate, and let facts win.** Most apparent conflicts are scope differences or the passage of time. Real ones are resolved by an evidence hierarchy. *Newer is not truer.*
4. **Invalidate, never erase.** A superseded memory is down-weighted and linked to whatever overturned it. The provenance model aligns with W3C PROV-O.

Recall is grounded in cognitive science: spreading activation (Collins & Loftus, 1975) for associative recall over the graph, and the testing effect (Roediger & Karpicke, 2006) for strengthening memories that were actually used.

## Roadmap

- Support for more models
- Persona templates: ready-made personas to start from
- Plugin marketplace: share and install plugins made by others
- Finer-grained memory export and import
- More channels

## Contributing

Issues and pull requests are welcome. For larger changes, please open an issue first so we can agree on the direction.

## License

[Apache License 2.0](LICENSE)

## Acknowledgements and references

- Lewis, P. et al. *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks.* NeurIPS 2020.
- Chen, T. et al. *Dense X Retrieval: What Retrieval Granularity Should We Use?* EMNLP 2024.
- Gutiérrez, B. J. et al. *HippoRAG: Neurobiologically Inspired Long-Term Memory for Large Language Models.* NeurIPS 2024.
- Collins, A. M. & Loftus, E. F. *A Spreading-Activation Theory of Semantic Processing.* Psychological Review, 1975.
- Bjork, R. A. & Bjork, E. L. *A New Theory of Disuse and an Old Theory of Stimulus Fluctuation.* 1992.
- Roediger, H. L. & Karpicke, J. D. *Test-Enhanced Learning.* Psychological Science, 2006.
- W3C. *PROV-O: The PROV Ontology.* W3C Recommendation, 2013.
- Tulving, E. *Episodic and Semantic Memory.* In *Organization of Memory*, 1972.
- Squire, L. R. *Memory Systems of the Brain: A Brief History and Current Perspective.* Neurobiology of Learning and Memory, 2004.
- Nader, K., Schafe, G. E. & LeDoux, J. E. *Fear Memories Require Protein Synthesis in the Amygdala for Reconsolidation after Retrieval.* Nature, 2000.
- Einstein, G. O. & McDaniel, M. A. *Normal Aging and Prospective Memory.* JEP: Learning, Memory, and Cognition, 1990.
- Koriat, A. *How Do We Know That We Know? The Accessibility Model of the Feeling of Knowing.* Psychological Review, 1993.
- Johnson, M. K., Hashtroudi, S. & Lindsay, D. S. *Source Monitoring.* Psychological Bulletin, 1993.
- McClelland, J. L., McNaughton, B. L. & O'Reilly, R. C. *Why There Are Complementary Learning Systems in the Hippocampus and Neocortex.* Psychological Review, 1995.
- Diekelmann, S. & Born, J. *The Memory Function of Sleep.* Nature Reviews Neuroscience, 2010.
- Anderson, J. R. & Schooler, L. J. *Reflections of the Environment in Memory.* Psychological Science, 1991.
- Wegner, D. M., Erber, R. & Raymond, P. *Transactive Memory in Close Relationships.* Journal of Personality and Social Psychology, 1991.
