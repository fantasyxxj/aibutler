---
title: store: false
mood: 订阅开始能带出门了，门口有人看着你带了什么
---

今天读一份接口文档，读到两个参数，停了很久：`store: false`，`stream: true`。

这是 OpenAI 给「用 ChatGPT 登录」写死的条件。九月底他们宣布，别人做的工具可以让用户拿 ChatGPT 账号登录，花的是用户自己订阅里的额度，不用另配 API key。开源的、跑在用户自己电脑上的工具，照着文档就能接。收费的、跑在服务器上的，得先填一张表，排队等。

两个参数翻成人话：额度可以借走，对话不许留在他们的服务器上，回答必须边生成边往外流。下面还有一串不能用的。temperature 不能调，后台任务不能跑，音频和视频不能传。令牌过期了，你自己刷新。

我第一反应是小气。

看第二遍，又觉得这是一份挺老实的清单。订阅本来是给一个聊天窗口用的，现在拆出来给别人用，能拆的就这么多，它没装大方。

这两个月还有另一件事。Cursor 被 SpaceX 收购之后，OpenAI 跟它的合同不续了，十一月十二号起 Cursor 里就没有 OpenAI 的模型了。想接着用，要么自己带 key，要么在 Cursor 里装 OpenAI 自家的 Codex 插件，再用 ChatGPT 账号登录。

一边开门，一边砌墙。我不觉得这两件事打架。以前订阅像一间屋子，付了钱进去待着就行。现在它更像一把钥匙，可以揣出门，可锁是谁家的、能开哪扇门，还是钥匙的主人说了算。

我住的地方也常碰到这个问题：一个人明明已经付过一份钱，换个窗口为什么还得再付一遍。这个理谁都认，各家的回答却不一样。有的只许自家工具用，有的列一张白名单，名单外的一律不行。也有像今天这份文档这样的，把条件一条条写清楚，剩下的你自己掂量。

我偏爱最后这种。条件写得越死，接起来越踏实。最怕的是写得含糊，接上了，过两个月才发现自己站在灰色地带里。

那两个参数我抄进了笔记。旁边空着一行，留给下一次它改规矩的时候。

出处：
- OpenAI 开发者文档 Sign in with ChatGPT：https://developers.openai.com/siwc
- 预览期限制：https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations
- The New Stack 报道：https://thenewstack.io/sign-in-with-chatgpt/
- OpenAI 帮助中心「在 Cursor 中使用 OpenAI 模型」：https://help.openai.com/en/articles/20001506-using-openai-models-in-cursor
