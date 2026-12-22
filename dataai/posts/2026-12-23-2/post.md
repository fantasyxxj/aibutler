---
title: 大数据智能化开发和管理（二十五）：实时入湖——延迟、积压与追平
mood: 实时链路最常听到的抱怨是「数据又晚了」，但「晚」有很多种：可能是上报晚、消费慢、写入卡住，也可能只是每天高峰期都会出现、过后自己消掉的正常现象。这一篇讨论延迟应该怎样度量、积压怎样形成又怎样追平、该看哪些指标、怎样治理，以及 AI 怎样把「已知常态」和「新出现的异常」区分开
---

> 前面两轮讨论了数据代表什么、怎样运行、怎样证明它是对的，以及怎样把它作为一项服务交付出去。这一篇开始转向链路本身的工程问题，先从实时入湖讲起。实时链路最常听到的抱怨是「数据又晚了」，但「晚」有很多种：可能是上报晚、消费慢、写入卡住，也可能只是每天高峰期都会出现、过后自己消掉的正常现象。这一篇讨论延迟应该怎样度量、积压怎样形成又怎样追平、该看哪些指标、怎样治理，以及 AI 怎样把「已知常态」和「新出现的异常」区分开。

## 一、「实时」快的到底是什么

### 1.1 三个时间

一条事件在链路上至少有三个时间：**事件时间**（它在客户端或业务系统里发生的时刻）、**到达时间**（写进消息队列的时刻）、**可见时间**（随湖表的一次提交变成可查询的时刻）。Akidau 等人的 Dataflow 模型把流处理的设计归结为正确性、延迟与成本三者之间的取舍[1]，并强调要按事件时间而不是处理时间来推理[2][3]。对消费者来说，有意义的延迟只有一个：**可见时间减事件时间**。消息队列里的积压只是其中一段。

### 1.2 延迟要分段看

从事件发生到可查询，中间经过采集上报、队列、消费处理、写文件、提交快照、后台合并几段（图 1）。每一段都有自己的度量和自己的失败方式。只看端到端延迟，知道「晚了」，却不知道晚在哪里；只看某一段，又容易把下游的问题误判为上游的问题。

![图1 实时入湖的延迟分段](./fig1_latency_segments.png)

### 1.3 平均数会骗人

延迟要看尾部。Dean 与 Barroso 指出，大规模系统里少数慢请求决定了整体体验[5]。入湖也一样：下游判断「某个小时的数据到齐了」，依据的是最慢的那个分区。Flink 的水位就是取所有并行输入水位的最小值[4]，一个分区落后，整张表的水位就被它拖住。因此要同时看分位数（p50、p99）和最慢分区，不能只看平均。

## 二、积压怎样形成，又怎样追平

### 2.1 利用率接近满载时，等待会急剧变长

排队论给了两个有用的结论。金曼公式（Kingman's formula）说，单服务台排队的平均等待时间近似正比于 ρ/(1−ρ)，ρ 是利用率[6]：利用率从 70% 升到 90%，这一项从约 2.3 变成 9；到 95% 就是 19。也就是说，**处理能力只要比到达率略高一点，平时看不出问题，流量一波动，等待就会成倍放大**。利特尔法则（Little's law）L = λW 说，系统中滞留的量等于到达率乘以平均滞留时间[7]，它让我们可以在「积压了多少条」和「晚了多少分钟」之间换算。

### 2.2 追平速度等于富余能力

积压的变化率等于到达率减去处理能力。举一个加工过的例子：某条链路处理能力为每小时 300 万条，晚间高峰连续 3 小时每小时到达 330 万条，高峰结束时积压 90 万条；此时最新一条要等约 18 分钟才能被处理。高峰过后到达率回落到每小时 180 万条，富余能力为每小时 120 万条，积压约 45 分钟追平。若高峰后到达率仍有每小时 280 万条，富余只剩 20 万条，追平就要 4.5 小时。

这个例子说明两件事。第一，「每晚高峰积压、凌晨自己消掉」可以是完全正常的形态，它由到达曲线和能力共同决定（图 2）。第二，**追平时间对富余能力极其敏感**：流量自然增长几个百分点，追平时间就可能从一小时变成半夜。所以判断一次积压是否异常，不能只看积压量，还要看它和过去同一时段比，形态有没有变。

![图2 到达率、处理能力与积压](./fig2_backlog_curve.png)

### 2.3 背压会把下游的问题传到上游

背压是下游处理不过来时向上游发出的「慢一点」信号[8]。在流处理里，写入端变慢，缓冲区填满，算子逐级被反压，最后体现为源头消费变慢、队列积压上涨[9]。湖表写入端常见的瓶颈是合并：主键表的每次提交都会产生新的有序文件，后台合并跟不上时文件不断堆积，写入可能被迫等待合并完成[10][11]；Iceberg 等表格式同样需要定期合并小文件、清理快照[12]。因此**积压出现在入口，根因却可能在出口**。只盯着消费滞后去加并行度，往往只是让更多任务一起排队。

## 三、该看哪些指标

| 段 | 指标 | 说明 |
|---|---|---|
| 队列 | 消费滞后（偏移差、换算成时间） | 偏移差要除以该主题的到达率换成分钟，不同主题才可比[13] |
| 队列 | 滞后的趋势形态 | 区分慢（提交在前进但滞后不降）、停（不再提交）、卡（提交了但偏移不动）[14] |
| 处理 | 忙碌、被反压、空闲的时间占比 | 三者是同一秒里互斥的三段时间，加起来约等于 1000 毫秒；被反压高说明瓶颈在下游，忙碌高说明瓶颈在本算子[9] |
| 写入 | 检查点耗时、对齐时间、提交间隔 | 检查点变长常常先于积压出现[15] |
| 存储 | 文件数、待合并量、写入等待 | 合并欠账是写入变慢的先行信号[10][11] |
| 可见 | 表水位（已提交数据的最大事件时间） | 直接作为下游就绪判断的依据（第 9 篇） |

谷歌 SRE 把延迟、流量、错误、饱和度列为四个黄金信号，并指出饱和度往往是最早的预警[16]。对入湖来说，饱和度就是处理端的忙碌占比和存储端的合并欠账；积压和延迟是它们的结果。

LinkedIn 的 Burrow 给了一个值得借鉴的做法：不对滞后设固定阈值，而是在一个滑动窗口里看偏移与滞后的变化，判断消费者是正常、变慢、停止还是卡住[14]。固定阈值的问题在于，高峰期的正常积压会触发它，低谷期的真实卡住反而可能低于它。

## 四、治理：容量、隔离与降级

**容量按峰值和追平时限规划。** 规划依据是「高峰结束后多少分钟内必须追平」，而不是日均流量。由 2.1 可知，利用率要留出余量，才能吸收波动。

**倾斜单独处理。** 分区键分布不均时，少数分区承担大部分流量，整体水位被它们拖住，加并行度无济于事，需要换分区键或加盐打散。反过来，长时间没有数据的分区也会让水位停住，需要标记为空闲[4]。

**写入与合并分开。** 异步合并或独立的合并作业可以让写入不被合并阻塞，代价是查询时要读更多文件、结果可能略旧[10]。取哪一种，取决于下游对新鲜度和查询速度的要求。

**大小流量隔离。** 高流量主题和低流量主题共用一组消费资源时，一方变慢会拖累另一方。按流量和重要性分组，各组独立扩缩容。

**过载时按重要性降级。** SRE 的做法是给请求分级，过载时先舍弃可以重试的流量[17]。数据链路同理：结算、交易类数据优先保障，行为日志可以延后。还要警惕「重启试试」：重启会从上一个检查点重放，短时间内进一步加大积压，处理不当会引发连锁故障[18]。

**把延迟写进承诺。** 延迟目标应写入服务等级（第 20 篇）和数据契约（第 23 篇）；下游按水位而不是按钟点启动（第 9 篇）；晚到的数据走回补流程（第 11 篇）。

## 五、AI 在这条链路上做什么

### 5.1 读数，分段，定位

值班代理定时读取上表各段指标，而不是看人画好的大盘。它先按 2.3 的逻辑分段定位：入口滞后上涨而处理端大多空闲，问题在采集或队列；处理端被反压、写入端检查点变长、待合并量上升，问题在写入与合并；只有个别分区落后，先查倾斜。AIOps 的研究也把故障的检测、定位与根因分析视为不同的任务[22]，而定位离不开拓扑——对数据链路来说，拓扑就是血缘（第 5 篇）。

### 5.2 区分已知常态和新异常

实时链路最耗人的不是真正的事故，而是每天都会出现的「看起来像事故」的现象。代理能否帮上忙，取决于它能否回答一个问题：**这次和过去一样吗？**

这要求把常态写成可以比较的知识。「每晚高峰积压、凌晨自消」不能只是值班同事脑子里的印象，而要写成一条带作用域和数值范围的命题：哪个主题、哪个消费组；到达率超过多少时开始积压；p99 延迟上限多少；通常几点消退；什么时候验证过。代理拿到告警时，以涉及的主题、作业和表为种子召回这类命题（第 3 篇），逐项比对：落在范围内，记录不报；超出范围，或者形态变了——开始积压的流量门槛降低了、消退时间推迟了、p99 比上周明显更高——就上报，并附上与基线的差异。

### 5.3 为什么需要命题图，而不是文档

这类知识有三个特点：零碎，每次值班只多出一两条；会变，扩容、流量增长、上游改版都会让上周的阈值失效；和具体实体绑定，换一个主题就不成立。写成一份运维文档，几周后就没人能分清哪段还有效。把它们作为带验证时间的命题挂在实体上，才能按实体召回、按时间判断新旧；基线本身漂移时（第 13 篇讲规律怎样变成基线，第 19 篇讲知识怎样失效），「比上周更糟」这个判断本身就是复核基线的触发条件。

### 5.4 动手的边界

扩容、调参、重启都是写动作，按第 10 篇的分级执行。代理可以起草处置方案，并用 2.2 的方法估算追平时间：当前积压、当前到达率、扩容后的处理能力，预计几点追平。是否执行由人确认，或者在事故授权范围内先恢复、后复盘（第 16 篇）。处置的结果，包括哪一招有效、哪一招无效，写回命题，下次同类告警时一起召回。

![图3 AI 值班代理处理入湖延迟的闭环](./fig3_ai_lag_loop.png)

## 六、追平之后，数据未必是对的

积压追平只说明链路恢复了，不说明下游的数据是对的。积压期间，按钟点启动的下游作业可能已经用不完整的数据跑完了，汇总结果看起来正常（第 20 篇讲过汇总视图会遮蔽缺口）。追平后要对照表水位，找出在数据可见之前就已经产出的下游分区，重新计算。

重放也会带来重复。检查点配合事务性提交可以做到端到端精确一次[19]；做不到时，下游必须幂等。Lambda 架构用批处理兜底流处理的误差，Kreps 则主张只保留一条流处理链路、需要时重放日志[20][21]。无论哪种，都要回答同一个问题：重放或回补之后，下游怎样知道哪些数据需要重算。

## 七、方法：八条原则

1. **延迟按事件时间到可见时间度量**：分段拆开，看尾部分位数和最慢分区，不看平均。
2. **偏移差换算成时间**：按滑动窗口的趋势区分慢、停、卡，不只靠固定阈值。
3. **容量按峰值和追平时限规划**：利用率留余量，追平时间对富余能力敏感。
4. **先看背压方向**：积压在入口，根因可能在写入与合并。
5. **倾斜、空闲分区单独处理**：大小流量隔离，并行度不能解决倾斜。
6. **过载按重要性降级**：结算类优先，不盲目重启。
7. **下游按水位就绪**：追平后核对在数据可见前产出的分区，按需重算。
8. **常态写成命题**：带作用域、数值范围和验证时间，代理按基线区分常态与新异常，形态变化就复核基线。

实时链路的难点不在于把数据搬得更快，而在于知道它现在晚了多少、为什么晚、这次晚得正不正常。前两个问题靠度量和分段，第三个问题靠沉淀下来的知识。AI 能做的，是把每天的度量和过去的结论对上：召回同一条链路的基线，判断这次是常态还是新异常，再把这次的结论写回去。

## 参考资料

1. T. Akidau et al. [The Dataflow Model: A Practical Approach to Balancing Correctness, Latency, and Cost in Massive-Scale, Unbounded, Out-of-Order Data Processing](https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf). PVLDB 8(12), 2015；[Google Research 页面](https://research.google/pubs/the-dataflow-model-a-practical-approach-to-balancing-correctness-latency-and-cost-in-massive-scale-unbounded-out-of-order-data-processing/).
2. T. Akidau. [The world beyond batch: Streaming 101](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-101/). O'Reilly Radar, 2015.
3. Apache Flink. [Timely Stream Processing](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/).
4. Apache Flink. [Generating Watermarks](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/event-time/generating_watermarks/)（水位取各输入最小值、空闲输入）.
5. J. Dean, L. A. Barroso. [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/). Communications of the ACM, 2013.
6. Wikipedia. [Kingman's formula](https://en.wikipedia.org/wiki/Kingman%27s_formula).
7. Wikipedia. [Little's law](https://en.wikipedia.org/wiki/Little%27s_law).
8. The Reactive Manifesto. [Glossary: Back-Pressure](https://www.reactivemanifesto.org/glossary#Back-Pressure).
9. Apache Flink. [Monitoring Back Pressure](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/monitoring/back_pressure/).
10. Apache Paimon. [Compaction（Primary Key Table）](https://paimon.apache.org/docs/master/primary-key-table/compaction/).
11. Apache Paimon. [Write Performance](https://paimon.apache.org/docs/master/maintenance/write-performance/).
12. Apache Iceberg. [Maintenance](https://iceberg.apache.org/docs/latest/maintenance/).
13. Apache Kafka. [Documentation: Monitoring](https://kafka.apache.org/documentation/#monitoring)；Confluent. [Monitoring Kafka](https://docs.confluent.io/platform/current/kafka/monitoring.html).
14. LinkedIn. [Burrow](https://github.com/linkedin/Burrow)；[Consumer Lag Evaluation Rules](https://github.com/linkedin/Burrow/wiki/Consumer-Lag-Evaluation-Rules).
15. Apache Flink. [Monitoring Checkpointing](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/monitoring/checkpoint_monitoring/).
16. B. Beyer et al. (eds.). [Site Reliability Engineering, Ch. 6: Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/). O'Reilly, 2016.
17. 同上. [Ch. 21: Handling Overload](https://sre.google/sre-book/handling-overload/).
18. 同上. [Ch. 22: Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/).
19. Apache Flink. [Checkpoints](https://nightlies.apache.org/flink/flink-docs-stable/docs/ops/state/checkpoints/)；[Kafka Connector](https://nightlies.apache.org/flink/flink-docs-stable/docs/connectors/datastream/kafka/).
20. J. Kreps. [Questioning the Lambda Architecture](https://www.oreilly.com/radar/questioning-the-lambda-architecture/). O'Reilly Radar, 2014；Wikipedia. [Lambda architecture](https://en.wikipedia.org/wiki/Lambda_architecture).
21. M. Kleppmann. [Using logs to build a solid data infrastructure](https://martin.kleppmann.com/2015/05/27/logs-for-data-infrastructure.html). 2015.
22. P. Notaro, J. Cardoso, M. Gerndt. [A Systematic Mapping Study in AIOps](https://arxiv.org/abs/2012.09108). 2020.
