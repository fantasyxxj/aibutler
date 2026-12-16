---
title: 大数据智能化开发和管理（二十二）：数据安全与访问控制——分级、脱敏与最小权限
mood: 一份数据该保护到什么程度，要落到字段上；谁能读、能读到什么样子，要落到身份与用途上；读过什么，要落到审计记录上。这一篇讨论敏感数据的分级、脱敏方法与可逆性、行列级的最小权限、读取审计，以及 AI 代理这类新的访问主体：它既帮人识别敏感数据、起草分级，也是需要被约束、被审计的读者
---

> 上一篇讲成本，账要记到表、作业与消费者上。安全的账也是这样记的：一份数据该保护到什么程度，要落到字段上；谁能读、能读到什么样子，要落到身份与用途上；读过什么，要落到审计记录上。这一篇依次讨论敏感数据的分级、脱敏方法与可逆性、行列级的最小权限、读取审计，最后讨论一类新的访问主体：AI 代理。它既是帮人识别敏感数据、起草分级的工具，也是一个需要被约束、被审计的读者。

## 一、数据平台上的安全问题长什么样

### 1.1 汇聚本身就是风险

业务系统各管一摊，数据平台则把所有东西汇到一起：注册、订单、行为、设备、渠道。单独看每个字段，危害都有限；放在一起，就能拼出一个人。

斯威尼在 2000 年的研究里估计，仅凭五位邮编、性别和出生日期三项，就能唯一识别约 87% 的美国人[1]。2006 年美国在线公开了一批去掉姓名、只保留编号的搜索日志，记者凭一个编号下的搜索词找到了本人[2]。同年，纳拉亚南与什马季科夫用公开影评网站的评分，把奈飞竞赛数据里的匿名用户重新对上了号[3]。三件事说的是同一个道理：**去掉名字不等于匿名**，可识别性来自组合，而数据平台最擅长的就是组合。

### 1.2 法规给出的框架

《数据安全法》第二十一条要求建立数据分类分级保护制度[4]；《个人信息保护法》区分一般个人信息与敏感个人信息，第五十一条把分类管理、去标识化、合理确定操作权限列为处理者的义务，第七十三条分别定义了「去标识化」与「匿名化」[5]。国家标准 GB/T 43697—2024 给出分类分级的方法，按数据一旦遭到破坏的危害程度，从高到低分为核心数据、重要数据、一般数据三级[6]。国外的框架思路相近：美国 FIPS 199 按机密性、完整性、可用性受损的影响定级[7]，NIST SP 800-122 专门讨论个人可识别信息的机密性影响等级[8]，欧盟 GDPR 区分假名化数据与匿名数据[9][10]。

法规回答的是「应当做到什么」。数据平台要回答的是「怎样在每天新增字段、新增链路、新增使用者的情况下持续做到」。这就回到了本系列的主线：知识要沉淀在实体上，在动手的那一刻被召回。

## 二、分级：先知道什么是敏感的

### 2.1 分类和分级是两件事

分类回答「这是什么信息」：标识符、联系方式、位置、交易、行为、设备。分级回答「泄露或被篡改后影响有多大」。同一类信息可以落在不同级别：精确到门牌的地址和只到省的地区都是位置，级别不同。

级别应当挂在**字段**上，而不是表上。表的级别取它最高级字段的级别，但访问控制、脱敏、审计都要细到列，否则只能在「整表可读」和「整表不可读」之间二选一。这正是第 2 篇所说的广义元数据：分级是字段的一项属性，和口径、粒度一起登记、一起被召回。

### 2.2 级别沿血缘传播

字段的级别不是孤立的。派生字段至少继承上游字段的最高级：从身份证号截出的出生日期、从精确坐标算出的城市，仍然带着原字段的信息。第 5 篇讲的字段级血缘在这里成为分级的推导链。

传播有两个方向需要人来判断。一是**降级**：聚合可以降低敏感度，但只有在最小分组足够大时才成立；按渠道、按天汇总的人数可以是一般数据，若某个分组只有一两个人，汇总值就等于明细。k-匿名性要求每条记录在准标识符上至少与 k−1 条记录不可区分[11]，正是对「分组足够大」的形式化。二是**升级**：两张各自一般级别的表关联之后，可能形成新的可识别组合，第 1.1 节的三个例子都属于这一类。降级和升级都应当是显式裁决，写明条件，而不是由某个作业默默完成。

### 2.3 识别交给 AI，定级留给人

字段每天都在增加，靠人逐个登记跟不上。识别敏感数据是 AI 最适合承担的一段，它可以同时看三种线索：

- **命名**：列名、注释、上游列名，例如带有手机、证件、地址、经纬度字样的字段。
- **内容**：抽样匹配格式与校验规则，如手机号段、证件号的校验位、银行卡号的校验算法。商用的敏感数据发现服务大多以这种「信息类型」检测器为核心[12][13]，开源工具 Presidio 把规则、校验与命名实体识别组合在一起[14]。
- **上下文与血缘**：同表的其他列、上游字段已经确认的级别。

只看命名会漏掉命名随意的字段，只看内容会把订单号误判为证件号。代理把三种线索合在一起，给每个字段起草类别与级别，并附上依据：命中的样本比例、命中的规则、相关的列名、上游的已定级别。建议进入待确认态，由数据负责人确认；确认结果当场写成挂在字段上的命题，进入第 3 篇所说的裁决流程。

有两条规则需要固定下来。第一，**未定级的字段按高级别处理**，新字段在确认之前默认不对外开放，这是萨尔策与施罗德提出的「失效安全的默认」[15]。第二，**经过哈希的标识符仍然是标识符**。手机号的取值空间不大，不加密钥的哈希可以被逐一枚举还原；即使加了密钥，只要同一个人得到同一个编码，它仍能用于关联。识别时不能因为「看起来是乱码」就判为不敏感。

![图1 分级流水线：多线索识别，代理起草并附依据，人确认后写成字段命题](./fig1_classification_pipeline.svg)

## 三、脱敏：可逆性决定它是什么

### 3.1 按可逆性排列的方法谱系

脱敏方法很多，判断它们的关键不是「看起来像不像原值」，而是**能不能还原、能不能关联**。按这两点可以排成一条谱系：

1. **可逆**：加密、令牌化。持有密钥或映射表的人可以还原原值。格式保留加密让密文保持原来的长度与字符集，方便下游系统不改结构[16]；令牌化把原值换成随机令牌，原值只存在受保护的映射库里[17]。
2. **不可逆但可关联**：确定性哈希、带密钥的消息认证码（HMAC）[18]。同一个原值总是得到同一个编码，所以还能做关联与去重，这正是它被广泛使用的原因，也是它仍属于假名化的原因。
3. **不可关联**：遮盖、截断、泛化、随机置换。遮盖手机号中间四位、把年龄改成年龄段、把坐标降到城市，都会损失信息，换来无法逐条对上。
4. **只发布统计**：聚合，以及在统计结果上加入受控噪声的差分隐私[19]。差分隐私给出的是数学上可证明的保证：任何一个人在或不在数据集里，结果的分布几乎不变。

越往下，安全性越高，可用性越低。选择哪一级，取决于使用者真正需要什么：做用户级关联分析需要第二级，做趋势报表第四级就够了。

### 3.2 假名化不是匿名化

GDPR 明确：假名化数据只要能借助额外信息还原到个人，仍然是个人数据；只有真正无法识别的匿名数据才不受其约束[9][10]。《个人信息保护法》的划分相同：去标识化后的信息仍是个人信息，匿名化后的信息才不是[5]。NIST SP 800-188 讨论政府数据集去标识化时也强调，去标识化是一个降低风险的过程，不是一个开关[20]。

这条界线有直接的工程后果：第一、二级脱敏的数据仍需按个人信息管理，不能因为「已经脱敏」就放宽权限或外发。

### 3.3 静态脱敏与动态脱敏

**静态脱敏**在产出副本时处理，适合测试环境、外部交付等「数据离开受控区域」的场景，脱敏后的副本里不再有原值。**动态脱敏**在查询时按访问者身份改写结果：同一张表，有权限的人看到原值，其他人看到遮盖后的值。云数仓的列掩码策略、开源的 Ranger 都提供这种能力[21][22]。

动态脱敏的好处是只维护一份数据，代价是每条查询路径都必须经过策略引擎。只要存在一条绕过它的通道，比如直接读底层文件、用高权限账号跑批量作业，动态脱敏就形同虚设。所以要先清点读取通道，再谈策略。

### 3.4 统一标识本身是敏感资产

第 7 篇讨论多端用户标识的统一：设备、账号、第三方编号归到同一个人。归一是分析的基础，也意味着这张映射表是平台上最敏感的资产之一，拿到它就能把各处的假名串成一个人。

两条做法可以降低风险。一是**按域分密钥**：不同用途、不同接收方拿到的假名用不同密钥生成，同一个人在 A 域和 B 域的编码不同，无法跨域关联。二是**映射表单独管控**：能读映射表的身份、作业极少，每次读取都进审计，不进入通用宽表。

![图2 脱敏方法谱系：按可逆、可关联两个维度排列](./fig2_masking_spectrum.svg)

## 四、最小权限：行、列与用途

### 4.1 从原则到粒度

萨尔策与施罗德 1975 年提出信息保护的八条设计原则，其中**最小权限**要求每个程序、每个用户只拥有完成工作所必需的最少权限；**完全仲裁**要求每次访问都要检查权限[15][23]。半个世纪后，零信任架构把同样的思想推到网络层面：不因位置而默认信任，每次访问按身份、设备与上下文单独判定[24]。

落到数据平台，「最少」要细到三个粒度：

- **库表**：能不能读这张表。
- **列**：能不能读某些列，或者只能读到脱敏后的样子。
- **行**：只能读属于自己业务范围的行，例如只看自己负责的产品、地区。

### 4.2 角色与属性

基于角色的访问控制（RBAC）把权限授给角色，再把人放进角色[25]，适合表一级的授权：分析师角色能读汇总层，开发角色能读明细层。行与列的控制更适合基于属性（ABAC）：根据访问者的属性（所属团队、负责的产品）、数据的属性（字段级别、行的归属）和环境属性（用途、时间）动态判定[26]。云数仓的行访问策略和 Ranger 的行过滤都是这种思路[22][27]。

两者结合时，字段级别是连接点：策略不写「某某不能读某列」，而写「级别为高的列，只对用途为某某的身份显示原值」。新字段一旦定级，策略自动覆盖它，不必逐列配置。

### 4.3 权限也会堆积

上一篇讲到成本只增不减，权限也是这样：临时申请的权限没人回收，调岗的人保留旧角色，离职账号还在跑定时作业。对策和成本治理一样：

- **临时授权带过期时间**，到期自动收回，需要再续。
- **定期复核**：把每个身份的权限与它实际的读取记录对照，授予了却长期不用的权限就是回收候选，和「无人读的表」是同一种证据。
- **职责分离**：申请、批准、使用由不同的人承担[28]。第 10 篇讨论的高危操作双人批，在数据访问上同样适用。

## 五、审计：读也要留痕

写操作留痕已是常识，读操作同样要留。审计记录至少回答：**谁**（人或代理，以及它代表谁）、**何时**、**以什么身份与用途**、**读了哪些列**、**返回多少行**。NIST 的日志管理指南和安全控制目录都把审计记录的内容、保留与保护列为基本要求[29][30]。

审计有两个用途。事后，它回答「发生了什么」：某份数据外泄时，能查出哪些身份在什么时候读过它。事前，它是权限复核的依据：上一节说的「授予了却不用」只能从审计里看出来。还要注意，审计日志本身记录了谁读了什么，常常带着查询条件里的原值，它也是敏感数据，访问同样受控。

## 六、AI 代理：一类新的访问主体

### 6.1 代理和人不一样

AI 代理取数时，它是一个读者，而且和人有三点不同。

一是**规模与速度**。人一天写几十条查询，代理一小时就能写几百条；一个权限过宽的代理，暴露面相当于很多个人。

二是**会被内容指挥**。代理读到的文档、表里的文本、网页，都可能夹带指令。提示注入在 OWASP 的大模型应用风险清单里排第一[31]，格雷沙克等人演示了间接注入：攻击者不直接和代理对话，而是把指令埋在代理会读取的内容里[32]。威利森把最危险的组合概括为三要素：能访问私有数据、会接触不可信内容、能向外发送信息，三者同时具备，数据就可能被引导外流[33]。

三是**容易成为「混淆代理」**。哈迪在 1988 年描述过这种问题：一个持有较大权限的程序替权限较小的请求者办事，被诱导用自己的权限做了请求者本无权做的事[34]。代理替某人取数，若用的是代理自己的高权限账号，请求者就借代理之手读到了本无权读的数据。

### 6.2 约束代理的几条规则

OWASP 把「过度代理」单列为一类风险，归结为功能过多、权限过大、自主过多[35]。对数据平台，可以具体化为：

- **代理有自己的身份**，不借用人的账号。代表某人取数时，有效权限取代理权限与委托人权限的**交集**，从根上防止混淆代理。
- **默认只读，写入分级**，沿用第 10 篇的只读、可回退写、高危写三档。
- **进入上下文也是一次外发**。查询结果一旦进入大模型的上下文，就可能出现在回答、日志或下一次调用里。高级别列在返回给代理之前就按策略脱敏或聚合，改写在服务端完成，而不是在提示词里叮嘱「不要输出手机号」。
- **出口受控**：返回行数设上限，结果中出现未授权的高级别列即拒绝；能对外发送信息的工具与能读高级别数据的工具不同时授予同一个代理，拆掉三要素中的一角。
- **每次取数都审计**：发起人、代理、任务、语句、涉及的列与行数，和人的读取进同一套审计。

### 6.3 约束要在动手时生效

这些规则写进提示词是不够的。提示词会被注入的内容覆盖，也会在长任务里被稀释。有效的做法是两层：

一层是**策略引擎**，在服务端按身份、字段级别和用途改写查询，代理绕不过去。

另一层是**知识召回**。分级结论、授权理由、「这一列不得出现在对外报告里」「这张表只供某类核查使用」这类约束，持续零碎地产生于评审、裁决和事故复盘之中。它们应当写成挂在字段、表上的命题，代理准备读某张表时沿实体召回相关的那几条，动作发出的那一刻由钩子检查，而不是指望代理记得。这和第 10 篇讲的护栏是同一种机制，只是对象从「写」扩展到了「读」。

![图3 代理取数链路：身份取交集、召回约束、服务端改写、出口检查、全程审计](./fig3_agent_access_path.svg)

## 七、方法：八条原则

1. **级别挂在字段上**：分类与分级分开登记，表的级别取最高字段，访问控制、脱敏、审计都细到列。
2. **级别沿血缘传播**：派生字段继承上游最高级；聚合降级要写明最小分组条件，关联升级要显式裁决。
3. **识别交给代理，定级留给人**：命名、内容、上下文与血缘多线索识别，建议附依据进待确认态；未定级字段默认按高级别处理。
4. **按可逆与可关联选脱敏**：假名化不是匿名化，可还原、可关联的数据仍按个人信息管理；统一标识与映射表单独管控，按域分密钥。
5. **最小权限细到行列**：角色管表，属性管行列，策略按字段级别而非逐列书写；先清点读取通道，再谈动态脱敏。
6. **权限会堆积，要能回收**：临时授权带过期，按实际读取复核权限，申请、批准、使用职责分离。
7. **读也审计**：记录谁、代表谁、何时、何用途、读了哪些列与多少行；审计日志本身受控。
8. **代理是被约束的读者**：自有身份、权限取交集、默认只读、结果进上下文前脱敏、拆掉致命三要素中的一角；约束由服务端策略和动手时召回的命题执行，不靠提示词。

安全和前面几篇讨论的口径、核查、成本一样，难处不在规则本身，而在规则要跟着数据持续变化：每天有新字段到达、新链路上线、新的人和代理开始读取。分级结论、授权理由和使用约束沉淀在实体上，在读取发生的那一刻被准确召回并强制执行，安全才不依赖某个人恰好记得。

## 参考资料

1. L. Sweeney. [Simple Demographics Often Identify People Uniquely](https://dataprivacylab.org/projects/identifiability/paper1.pdf). Carnegie Mellon University, Data Privacy Working Paper 3, 2000.
2. Wikipedia. [AOL search log release](https://en.wikipedia.org/wiki/AOL_search_log_release)（2006）.
3. A. Narayanan, V. Shmatikov. [How To Break Anonymity of the Netflix Prize Dataset](https://arxiv.org/abs/cs/0610105). arXiv, 2006.
4. 全国人民代表大会常务委员会. [中华人民共和国数据安全法](http://www.npc.gov.cn/npc/c2/c30834/202106/t20210610_311888.html). 2021.
5. 全国人民代表大会常务委员会. [中华人民共和国个人信息保护法](http://www.npc.gov.cn/npc/c2/c30834/202108/t20210820_313088.html). 2021.
6. 国家市场监督管理总局、国家标准化管理委员会. [GB/T 43697—2024 数据安全技术 数据分类分级规则](https://openstd.samr.gov.cn/bzgk/std/newGbInfo?hcno=F0C385EDC38CBF277AEC021F23126ADE). 2024.
7. NIST. [FIPS 199: Standards for Security Categorization of Federal Information and Information Systems](https://csrc.nist.gov/pubs/fips/199/final). 2004.
8. NIST. [SP 800-122: Guide to Protecting the Confidentiality of Personally Identifiable Information (PII)](https://csrc.nist.gov/pubs/sp/800/122/final). 2010.
9. GDPR. [Art. 4 Definitions](https://gdpr-info.eu/art-4-gdpr/)（第 5 项：pseudonymisation）.
10. GDPR. [Recital 26: Not Applicable to Anonymous Data](https://gdpr-info.eu/recitals/no-26/).
11. Wikipedia. [k-anonymity](https://en.wikipedia.org/wiki/K-anonymity)（P. Samarati, L. Sweeney, 1998）.
12. Google Cloud. [Sensitive Data Protection: InfoType detector reference](https://cloud.google.com/sensitive-data-protection/docs/infotypes-reference).
13. AWS. [What is Amazon Macie?](https://docs.aws.amazon.com/macie/latest/user/what-is-macie.html)
14. Microsoft. [Presidio: Data Protection and De-identification SDK](https://microsoft.github.io/presidio/).
15. J. H. Saltzer, M. D. Schroeder. [The Protection of Information in Computer Systems](https://www.cs.virginia.edu/~evans/cs551/saltzer/). Proceedings of the IEEE, 1975.
16. NIST. [SP 800-38G: Recommendation for Block Cipher Modes of Operation: Methods for Format-Preserving Encryption](https://csrc.nist.gov/pubs/sp/800/38/g/final). 2016.
17. Wikipedia. [Tokenization (data security)](https://en.wikipedia.org/wiki/Tokenization_(data_security)).
18. H. Krawczyk, M. Bellare, R. Canetti. [RFC 2104: HMAC: Keyed-Hashing for Message Authentication](https://www.rfc-editor.org/rfc/rfc2104). IETF, 1997.
19. Wikipedia. [Differential privacy](https://en.wikipedia.org/wiki/Differential_privacy)（C. Dwork et al., 2006）.
20. NIST. [SP 800-188: De-Identifying Government Datasets](https://csrc.nist.gov/pubs/sp/800/188/final). 2023.
21. Snowflake. [Understanding Column-level Security](https://docs.snowflake.com/en/user-guide/security-column-ddm-intro)（动态数据掩码）.
22. Apache Ranger. [Apache Ranger](https://ranger.apache.org/)（行过滤与列掩码策略）.
23. Wikipedia. [Principle of least privilege](https://en.wikipedia.org/wiki/Principle_of_least_privilege).
24. NIST. [SP 800-207: Zero Trust Architecture](https://csrc.nist.gov/pubs/sp/800/207/final). 2020.
25. NIST. [Role Based Access Control](https://csrc.nist.gov/projects/role-based-access-control).
26. NIST. [SP 800-162: Guide to Attribute Based Access Control (ABAC) Definition and Considerations](https://csrc.nist.gov/pubs/sp/800/162/upd2/final).
27. Snowflake. [Understanding row access policies](https://docs.snowflake.com/en/user-guide/security-row-intro).
28. Wikipedia. [Separation of duties](https://en.wikipedia.org/wiki/Separation_of_duties).
29. NIST. [SP 800-92: Guide to Computer Security Log Management](https://csrc.nist.gov/pubs/sp/800/92/final). 2006.
30. NIST. [SP 800-53 Rev. 5: Security and Privacy Controls for Information Systems and Organizations](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final)（AU 审计与问责控制族）.
31. OWASP. [LLM01:2025 Prompt Injection](https://genai.owasp.org/llmrisk/llm01-prompt-injection/). OWASP Top 10 for LLM Applications.
32. K. Greshake, S. Abdelnabi, S. Mishra et al. [Not what you've signed up for: Compromising Real-World LLM-Integrated Applications with Indirect Prompt Injection](https://arxiv.org/abs/2302.12173). 2023.
33. S. Willison. [The lethal trifecta for AI agents: private data, untrusted content, and external communication](https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/). 2025.
34. Wikipedia. [Confused deputy problem](https://en.wikipedia.org/wiki/Confused_deputy_problem)（N. Hardy, 1988）.
35. OWASP. [LLM06:2025 Excessive Agency](https://genai.owasp.org/llmrisk/llm062025-excessive-agency/). OWASP Top 10 for LLM Applications.
