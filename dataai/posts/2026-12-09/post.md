---
title: 大数据智能化开发和管理（二十一）：成本治理——计算与存储的账
mood: 成本花在哪里很清楚，花给了谁却很模糊；这一篇讲怎样把计算与存储的成本记到表、作业与消费者上，怎样证明一张表没人读、一段计算被重复做了，配额与优先级怎样决定钱花在哪个时刻，成本变了怎样说清原因，以及 AI 代理在其中做发现与起草、决定权留在人手里
---

> 上一篇讲数据对消费者承诺什么。承诺要花钱：每张表的产出、保存和维护都在消耗计算与存储。数据平台的成本有一个特点：花在哪里很清楚，花给了谁却很模糊。这一篇讨论怎样把成本记到表、作业与消费者上，怎样证明一张表没人读、一段计算被重复做了，配额与优先级怎样决定钱花在哪个时刻，以及成本变了怎样说清原因。AI 代理能承担其中大部分的发现与起草，决定权留在人手里。

## 一、一本没人记的账

### 1.1 共享资源上的公地问题

数据平台的计算和存储大多是共享的。哈丁讲的公地悲剧[1]正是这种结构：每个使用者从多用一点里得到全部好处，代价却摊给所有人。在数据平台上，建表容易、删表没人负责；加一个作业只要一次提交，停掉它却要先弄清谁还在用。

结果是成本只增不减：需求结束了，表还留着；口径调整时新建了链路，旧链路没停。没有人做错什么，只是没有人记这本账。

### 1.2 先看见，再优化，再运营

FinOps 基金会的框架分三个阶段：先**看见**（Inform），把成本分摊到团队与业务；再**优化**（Optimize）；最后**运营**（Operate），让成本进入日常决策[2][3]。它的六条原则里有一条最关键：**每个人都对自己的技术用量负责**[4]。AWS 的成本优化白皮书也把「分析并归属支出」列为设计原则之一[5]。

不先把账记清楚，优化就只能靠运动式清理：预算紧张时集中删一批表，过半年又长回来。

## 二、归属：把账记到表、作业与消费者

### 2.1 三个归属对象

数据平台的成本有三个天然的归属对象：

- **作业**：计算成本的直接来源。资源调度器的运行记录里有每个作业占用的核时与内存时，乘以单价就是它的计算成本。
- **表**：存储成本的载体。持有成本包括产出它的作业、占用的存储（字节乘以天数）和维护开销（压缩、快照、小文件合并）。
- **消费者**：成本存在的理由。报表、接口、下游作业、即席查询读它，这张表才有价值。

只记到作业和表，账是全的，却回答不了「这钱花得值不值」；记到消费者，成本才能与价值放在一起看。

### 2.2 沿血缘分摊

中间层的表本身没人直接看，它的成本应当由下游分担。会计里的作业成本法[6]处理的是同一类问题：间接成本按实际驱动它的活动分摊，而不是平均摊。对数据来说，驱动活动就是读取：一张公共宽表被几条下游链路读，它的成本就按读取量分到这几条链路上，再一路分到最终的消费者。第 5 篇讲的血缘在这里直接变成了钱。

总有一部分成本分不下去：公共基础设施、平台自身的维护、来源不明的存储目录。FinOps 框架建议把**无法归属的成本占比**当成一个指标来跟踪[7]，它越低，账越可信。打标签是常规手段[8]，但只能管住新建的资源，存量要从路径、作业名和运行记录里反推。

![图1 成本归属：按作业与表记账，沿血缘分摊到消费者](./fig1_cost_attribution.svg)

### 2.3 先展示，慎扣款

成本归属有两种用法：**展示**（showback）只让各方看到自己花了多少；**扣款**（chargeback）把费用正式记入各团队的预算[9][10]。FinOps 框架认为展示是必须的，扣款视组织的会计方式而定[9]。Uber 的数据成本平台按用户、链路、应用、队列等粒度拆分用量，也不给团队设硬上限，而是把成本做到高度透明[11]。

成本一旦和预算挂钩，被优化的往往是分摊口径而不是用量：把作业挂到别人的队列，把中间表登记到公共层名下，这是上一篇提到的古德哈特定律。归属口径应当由平台定、公开、稳定，各方可以质疑，不能自己改。

## 三、无人读的表：最难证明的是「没有」

### 3.1 为什么会堆积

机器学习系统的技术债研究里有一类专门的债：**未充分利用的数据依赖**，即那些已经不再带来价值、却仍在被产出和维护的输入[12]。数据仓库里它表现为试验期的临时表、已下线报表的底表、被新口径替代的旧链路：创建时有明确的人和理由，后来人和理由都散了，表还在每天产出。

### 3.2 「无人读」要拿证据

判断一张表没人读，要回答三个问题，每个都要有证据：

1. **最后一次被读取是什么时候**。查询引擎的审计日志能精确到表甚至列。Uber 就是依靠查询引擎的列级审计日志，找出体量巨大却从未被读取的列，单张表删列即节省拍字节量级的存储[13]；云数仓也大多提供访问历史[14]。文件系统的访问时间粒度粗、常被关闭，不能代替查询审计。
2. **下游还有谁**。设计时血缘给出声明的下游，运行时血缘给出实际读过的下游[15]，两者要合在一起看。还要看传递关系：一张表只被另一张同样无人读的表读取，整段链路都是悬空的，应当作为一个整体处理。
3. **观察窗口够不够长**。季报、年报、审计、回补，这些读取一年只发生几次。观察窗口必须覆盖这张表最长的已知使用周期，否则「三个月没人读」可能只是还没到季末。

### 3.3 切斯特顿的篱笆

切斯特顿有个比喻：路上有一道篱笆，看不出它有什么用，正确的做法不是拆掉，而是先弄清它为什么被立在那里[16]。一张表看起来没人读，可能是因为读它的那件事还没发生：下个季度的审计、某次事故后的回补、对外约定的按需导出。这些理由大多不在任何系统里，只出现在某次讨论、某份复盘、某个人的记忆里。这是下线决策真正的难点，也是 AI 代理能发挥作用、又必须被约束的地方。

### 3.4 代理找候选、附依据，人来决定

让代理承担发现与起草：它定期从运行记录和血缘里找出候选，即在观察窗口内无读取、下游为空或下游同样悬空的表与作业，按可节省的成本排序。每条候选都带依据而不只是结论：最后一次被读取的时间与读取方；设计时与运行时的下游清单及其各自状态；产出它的作业与每期成本；以及与它相关的已知事实。最后这一项最容易被省略，也最重要。

知识的形态决定了这一步怎样做。一张表为什么存在、什么时候会被读，这类事实是持续而零碎地注入的：某次复盘写下「这张表是某类回补的依赖」，某次评审确认「它每季度供审计取数一次」，某次迁移约定「旧链路保留到某日」。它们写不成一份完整文档，写了也很快过时；文档库只能按关键词或相似度检索，拿不到「这条说的是哪张表」，分不清哪条已被取代。代理需要的是三件事：这些事实当场沉淀为挂在表、作业上的命题；当这张表成为候选时，沿实体和血缘准确召回与它相关的那几条；再据此判断它属于「确实无用」「周期性使用」还是「依据不足」。代理记忆的研究把召回拆成相关性、新近性与重要性来权衡[17]：「记住」与「在对的时候想起来」是两件事。

依据不足的不进下线流程，转去问负责人。决定权在人：代理起草建议，负责人确认才进入下一步；负责人给出的理由，如「保留到年底审计」，当场写成命题，下轮扫描时被召回，同一张表不会被反复提名。

### 3.5 影子观察期与可回退

下线是一段过程。Netflix 早年的资源清理工具采用「标记、通知、删除」三步，删除前留出数个工作日供所有者认领[18]；大型数据平台下线旧表，往往要双链路并行验证、经过漫长的下线周期，因为一张表可能有上百个下游[19]。可以分四步：

1. **停产不删**：停掉产出作业，数据与读权限保留。
2. **影子观察期**：记录对它的每次读取，观察期覆盖最长使用周期；期间出现读取即退回，转人复核。
3. **归档**：降到低成本存储层（第 18 篇），保留恢复路径。
4. **删除**：经过保留期后真正删除。分布式文件系统的回收站、对象存储的多版本、表格式的快照[20][21]，都是删除之后的最后一道回退。

每一步都能退回上一步，退回步骤事先写好、验证过。下线结论也写成命题：何时、依据什么、谁批准，有人问起「那张表去哪了」，答案能被召回。

![图2 下线流水线：代理提名并附依据，人决定；每一步可退回](./fig2_decommission_pipeline.svg)

## 四、重复计算：同一件事算了好几遍

### 4.1 重复的三种形态

微软对其共享分析作业服务的研究发现，多团队共用平台时，作业之间大量局部计算是重叠的，同一段处理被各做一遍[22]。更早的 Nectar 系统提出复用已算过的结果，并删掉不常用的派生数据、需要时按血缘重算[23]。

数据仓库里的重复大致有三种：**同口径多实现**，同一个指标在几条链路里各算一份，第 4 篇讲过它的口径风险，这里它还是一笔重复的账；**同源多扫描**，多个作业各自全量扫同一张大明细表，只为做几个相似的聚合；**该增量的全量**，每天重算整个历史，只因为当初这样写最省事。

### 4.2 识别靠血缘加签名

找重复不能靠看名字，而要把每个作业归一成签名：读哪些表的哪些分区、用哪些列、按什么粒度、做什么聚合与过滤。签名相近的作业对，再拿产出做抽样核平，结果一致才算真正的重复。这件事适合交给代理：读大量 SQL 与执行计划、按语义归一，召回已登记的口径命题判断「这两个数是不是同一个指标」，再起草合并建议，附两边的签名、核平结果和各自的下游。

### 4.3 合并是一次迁移

合并不是删掉其中一份，而是抽出公共层，让原来的几条链路改读公共层，核平之后再停掉各自的重复部分。这在流程上就是第 18 篇的迁移：影子并行、逐分区核平、按读方切换、下线旧链路。

合并也有代价：公共层的服务等级要取所有下游里最严格的那一个（第 20 篇），它一出问题影响所有下游。省多少之外还要权衡耦合与风险，这一步同样由人决定。

## 五、配额与优先级：钱花在哪个时刻

### 5.1 峰值决定容量

计算成本不只取决于总量，还取决于峰值：集群容量按高峰配置，高峰集中在夜间批处理窗口。Uber 在讨论大数据成本时专门指出，按高分位利用率与按平均利用率规划容量，两者之间的差距本身就是成本[24]。把可以挪开的作业挪出高峰，往往比优化单个作业省得更多。

### 5.2 配额：保证与弹性

YARN 的容量调度器给每个队列一个保证容量和一个弹性上限：空闲时可以借用别人的资源，别人需要时通过抢占收回[25]。Google 的 Borg 把生产作业与批处理作业分到不同优先级，并用配额做准入控制[26]；Spark 也可以在一个应用内部按权重划分调度池[27]。

配额把公地变成有边界的份额：每类链路有自己的保证容量，超出部分只能借用、随时可能被收回。

### 5.3 优先级从服务等级来

优先级不能由使用方自报，否则所有人都会报最高。它应当从服务等级推出：有截止承诺的链路（第 20 篇）进高优先级队列，享有保证容量；探查、回补、试验类作业进低优先级队列，可被抢占。Google SRE 在处理过载时也是这样，给请求标上关键性等级，过载时先舍弃可以舍弃的[28]。

成本与承诺由此连起来：要更严的服务等级，就要占更贵的保证容量。

### 5.4 存储侧的「默认值」

存储成本里有不少是默认值造成的：快照保留时间、分区生命周期、副本数。Paimon 的快照过期参数规定了最少和最多保留多少个快照，过期之前被标记删除的数据文件并不会真的删掉[21]。保留期应由回补和时间旅行实际需要回溯多久倒推，而不是沿用建表时的默认值。

## 六、成本变化归因：账为什么变了

### 6.1 先分解，再解释

账单只说总数涨了，不说为什么。管理会计的差异分析[29]给出了第一步：总变化拆成**价格**变化与**用量**变化，用量再拆到作业、表与消费者。多个因素同时变化时，交互部分可借用沙普利值[30]按边际贡献分摊，结果不随拆分顺序而变。

第二步换成单位成本。FinOps 框架强调单位经济学[31]：成本除以业务量，如每千日活的处理成本。数据量自然增长在单位成本上是平的；单位成本上升，才说明效率变差。还要警惕杰文斯悖论[32]：一条链路变便宜了，人们往往会更频繁地跑它，总成本未必下降。

![图3 成本变化归因：先分解，再解释；程序判异常，代理起草，人确认](./fig3_cost_change_attribution.svg)

### 6.2 异常交给程序，解释交给代理

成本异常的发现应当交给程序：按单位成本与历史区间比较，超出就报。FinOps 框架里的异常管理能力讲的也是这一步：及时发现、分诊、处理意料之外的支出[33]。这与上一篇晨检的原则一致。

解释是代理的工作，也是人做起来最累的部分。成本上升可能来自数据量增长、新链路上线、口径变化引发的全量重算、大规模回补、倾斜导致的计划退化、小文件激增或快照未过期。代理把运行记录、执行计划、配置变更、发布与回补记录放在一起比对前后，找出贡献最大的对象和原因；同时召回同类的历史命题，比如「月初的结算链路本来就要全量刷新」「某类回补会让某张表的存储翻倍、两周后回落」，区分新问题与已知的周期性波动。

归因结论要附依据：哪些作业和表贡献了多少变化，依据哪些运行记录，与哪条历史命题吻合或冲突。负责人确认后结论写成命题、挂到相关实体上：已知的周期性波动有了可召回的解释，下次不再被当成异常；新发现的浪费进入第三、四节的流程，成为下线或合并的候选。

## 七、方法：八条原则

1. **先记账，再优化**：成本归属到作业、表与消费者，无法归属的占比作为指标跟踪。
2. **沿血缘分摊**：中间表成本按读取分到下游，最终落到消费者。
3. **先展示，慎扣款**：归属口径由平台定、公开、稳定，避免优化口径而不优化用量。
4. **「无人读」要拿证据**：最后读取时间、设计时与运行时下游、覆盖最长使用周期的观察窗口，缺一不可。
5. **代理提名，人决定**：代理找候选、附依据、召回相关命题起草建议；人给的保留理由当场沉淀。
6. **下线是一段过程**：停产不删、影子观察、归档、删除，每一步可退回，退回步骤事先验证。
7. **合并即迁移**：重复计算靠签名与核平识别，合并按迁移四阶段走，公共层继承最严格的服务等级。
8. **优先级从服务等级来，归因先分解后解释**：优先级由承诺推出，不由自报；异常由程序判定，代理附依据起草归因，人确认后写成命题。

成本治理的难处不在算，而在判断：一张表还有没有用，一段计算是不是重复，一次上涨是不是浪费。这些判断依赖的知识零碎且随时间变化，只有沉淀在实体上、需要时被准确召回，代理的起草才有依据，人的决定才不必每次从头查起。

## 参考资料

1. Wikipedia. [Tragedy of the commons](https://en.wikipedia.org/wiki/Tragedy_of_the_commons)（G. Hardin, 1968）.
2. FinOps Foundation. [What is FinOps?](https://www.finops.org/introduction/what-is-finops/)
3. FinOps Foundation. [FinOps Phases](https://www.finops.org/framework/phases/)（Inform / Optimize / Operate）.
4. FinOps Foundation. [FinOps Principles](https://www.finops.org/framework/principles/).
5. AWS. [Cost Optimization Pillar](https://docs.aws.amazon.com/wellarchitected/latest/cost-optimization-pillar/welcome.html). AWS Well-Architected Framework.
6. Wikipedia. [Activity-based costing](https://en.wikipedia.org/wiki/Activity-based_costing).
7. FinOps Foundation. [Allocation](https://www.finops.org/framework/capabilities/allocation/)（共享成本与未归属成本占比）.
8. AWS. [Tagging Best Practices](https://docs.aws.amazon.com/whitepapers/latest/tagging-best-practices/tagging-best-practices.html). AWS Whitepaper.
9. FinOps Foundation. [Invoicing & Chargeback](https://www.finops.org/framework/capabilities/invoicing-chargeback/)（showback 与 chargeback）.
10. Wikipedia. [IT chargeback and showback](https://en.wikipedia.org/wiki/IT_chargeback_and_showback).
11. K. Karri, A. Mantri, A. Sampath, A. Balyan（Uber）. [DataCentral: Uber's Big Data Observability and Chargeback Platform](https://www.uber.com/us/en/blog/datacentral-ubers-observability-and-chargeback-platform/). 2024.
12. D. Sculley, G. Holt, D. Golovin et al. [Hidden Technical Debt in Machine Learning Systems](https://papers.nips.cc/paper/5656-hidden-technical-debt-in-machine-learning-systems). NeurIPS 2015.
13. X. Shang, Z. Shao, M. Islam, K. Jiang（Uber）. [Cost Efficiency @ Scale in Big Data File Format](https://www.uber.com/us/en/blog/cost-efficiency-big-data/). 2022.
14. Snowflake. [Access History](https://docs.snowflake.com/en/user-guide/access-history).
15. OpenLineage. [Documentation](https://openlineage.io/docs/)（运行时血缘）.
16. Wikipedia. [Chesterton's fence](https://en.wikipedia.org/wiki/Chesterton%27s_fence)（G. K. Chesterton, 1929）.
17. J. S. Park, J. C. O'Brien, C. J. Cai et al. [Generative Agents: Interactive Simulacra of Human Behavior](https://arxiv.org/abs/2304.03442). UIST 2023.
18. Netflix. [Janitor Monkey](https://github.com/Netflix/SimianArmy/wiki/Janitor-Home). Simian Army Wiki（项目已于 2021 年归档）.
19. P. Lam, N. Lamba, J. Stober（Airbnb）. [Scaling beyond one: How Airbnb evolved its data architecture for a multi-product world](https://airbnb.tech/uncategorized/scaling-beyond-one-how-airbnb-evolved-its-data-architecture-for-a-multi-product-world/). 2026.
20. Apache Hadoop. [HDFS Architecture](https://hadoop.apache.org/docs/stable/hadoop-project-dist/hadoop-hdfs/HdfsDesign.html)（Space Reclamation：回收站）.
21. Apache Paimon. [Manage Snapshots](https://paimon.apache.org/docs/master/maintenance/manage-snapshots/)（快照过期）.
22. A. Jindal, S. Qiao, H. Patel et al. [Computation Reuse in Analytics Job Service at Microsoft](https://www.microsoft.com/en-us/research/publication/computation-reuse-in-analytics-job-service-at-microsoft/). SIGMOD 2018.
23. P. K. Gunda, L. Ravindranath, C. A. Thekkath, Y. Yu, L. Zhuang. [Nectar: Automatic Management of Data and Computation in Datacenters](https://www.usenix.org/conference/osdi10/nectar-automatic-management-data-and-computation-datacenters). OSDI 2010.
24. Z. Shao, M. Islam（Uber）. [Challenges and Opportunities to Dramatically Reduce the Cost of Uber's Big Data](https://www.uber.com/us/en/blog/challenges-opportunities-to-reduce-cost-ubers-big-data/). 2021.
25. Apache Hadoop. [YARN Capacity Scheduler](https://hadoop.apache.org/docs/stable/hadoop-yarn/hadoop-yarn-site/CapacityScheduler.html).
26. A. Verma, L. Pedrosa, M. Korupolu, D. Oppenheimer, E. Tune, J. Wilkes. [Large-scale cluster management at Google with Borg](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/). EuroSys 2015.
27. Apache Spark. [Job Scheduling](https://spark.apache.org/docs/latest/job-scheduling.html)（动态资源分配与公平调度池）.
28. A. Forero Cuervo（Google）. [Handling Overload](https://sre.google/sre-book/handling-overload/). *Site Reliability Engineering*, O'Reilly, 2016.
29. Wikipedia. [Variance analysis (accounting)](https://en.wikipedia.org/wiki/Variance_analysis_(accounting)).
30. Wikipedia. [Shapley value](https://en.wikipedia.org/wiki/Shapley_value).
31. FinOps Foundation. [Unit Economics](https://www.finops.org/framework/capabilities/unit-economics/).
32. Wikipedia. [Jevons paradox](https://en.wikipedia.org/wiki/Jevons_paradox).
33. FinOps Foundation. [Anomaly Management](https://www.finops.org/framework/capabilities/anomaly-management/).
