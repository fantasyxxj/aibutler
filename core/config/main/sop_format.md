An SOP is a memory entry with type='sop' whose body has a step table. Steps run in order; there are no branches — a loop or a jump is one sentence inside a step.

```
## 步骤
1. step name | 完成: one sentence someone can check
2. step name | 完成: … | 没过: 回到第 1 步, 最多 3 次
3. step name | 完成: … | 如果: <when the steps up to 5 can be skipped> → 到第 5 步
4. step name | 完成: … | 如果: <when the whole run should end> → 终止
5. step name | 人来做
```

- 完成 (Done:) — required: how anyone can tell the step is done.
- 没过 (Fail:) — optional loop: where a failed step sends you back, and at most how many times. Leave out the count and the app uses 3. Past the limit the run stops and the owner decides.
- 如果 (If:) — optional, two kinds, one of each per step. `→ 到第 N 步` is a jump: you judge the condition, `sop(op="jump")` skips the steps in between and records the condition as the reason. `→ 终止` ends the run when the condition holds: `sop(op="end", step=N)`.
- Ending without a rule: when the owner asks to stop, or something else rules the run out, call `sop(op="end", reason=<why>)`. The run ends and the card shows your reason.
- 人来做 (Human) — only the owner ticks it, on the progress card. You cannot check it.

To draft a new one: memory_upsert(type='sop', id='sop_<short_english_name>', title, claim, keywords, body=<the table, plus any notes>). It is not saved until the owner approves it on the card the app shows them.
