# 结合用户的工作解释 RAISON / Explain RAISON through the user's work

## 中文

先读[项目简介](../README.md)和[电商渠道复盘案例](../examples/ecom-channel-review/guide.md)，了解 RAISON 怎样把业务人员确认的规则对应到数据。再从你能看到的记忆和对话里挑两件你和用户确实做过的事。优先选用户纠正过你的判断，或曾经特意交代过“我们这里怎么算”的任务。项目案例可以帮你理解原理，用户自己的经历才用来说明和他的关系。

用用户平时的说法，像同事聊天一样回答。

1. **先说它是什么。** 用一句“这是一个……，它能帮你……”开头。让第一次听说 RAISON 的人也能明白，自己定下的业务规则，下次让智能体查数据时还能用得上。
2. **“比如我们之前做过的……”** 点出当时要回答的业务问题。挑一条会改变答案的规则，用一两句话说明：哪项判断得由用户来定，对应到什么数据，有了它就能直接回答什么。
3. **“还有……”** 换一件一起做过的事。讲一个看得见的变化，比如下次复盘时能少核对哪一步，或临时多问一个什么问题。能确认几件就讲几件。如果上下文不足，可以问“最近哪次查数，你特意跟同事交代过怎么算？”如果现有做法已经够用，就告诉用户理由。
4. **根据安装情况引出提问示例。** 查看当前智能体的可用技能或安装记录，自行判断是否装有 RAISON 的入口技能 `aol`。能读到仓库里的技能文件不代表已经安装。无需询问用户，也不要自行安装。

   - **已安装且当前可用**，可以邀请用户试问，比如「咱们可以用 RAISON 接着做上次的渠道复盘。你可以试着问……」
   - **确认未安装**，展示装好后的用法，比如「装好 RAISON 后，下次做渠道复盘时就可以这样问……」

   沿用前面讲过的任务、数据和规则，列两三个用户可能真的会问的问题，每个单独一行，让用户看得出能拿什么核对答案。不要要求用户现在就提供数据。

## English

Read the [project overview](../README.en.md) and the [channel review example](../examples/ecom-channel-review/guide.en.md) to see how RAISON connects a business rule to data. Then look through the memories and chats available to you for two tasks you and the user actually worked on. A time they corrected your answer or explained how their team counts something is a good place to start. Use the project example to understand RAISON and the user's own experience to explain its relevance.

Answer in the user's language, as you would in a conversation with a colleague.

1. **Say what it is.** Open with a sentence like “It's a … that helps you ….” Use everyday words to explain how the agent can reuse a rule the user defines the next time it looks at their data.
2. **“Remember when we …?”** Name the question behind the first task. In a sentence or two, pick a rule that changes the answer, identify the decision the user owns, and show what they could ask once that rule is connected to their data.
3. **“Another example is …”** Use a different task you worked on together. Show one concrete benefit, such as a check the user could skip next time or a follow-up they could answer during a meeting. Use as many examples as the history supports. If you lack context, ask “When did you last have to explain to a colleague how to count something?” If their current approach already serves them well, explain why.
4. **Tailor the closing examples to the installation status.** Check the current agent’s available skills or installation records for `aol`, RAISON’s entry skill. Access to the repository alone doesn’t establish that it’s installed. Don’t ask the user to check. Don’t install RAISON as part of this explanation.

   - **Installed and available here.** Invite the user to try a question. For example, “We can pick up our last channel review with RAISON. You could try asking…”
   - **Confirmed absent.** Show what the user could do after installation. For example, “Once you’ve installed RAISON, here’s what you could ask at your next channel review…”

   Draw on the tasks, data, and rules from the earlier examples. List two or three questions in the user’s own words, one per line. Make it clear how they could check the answers. Don’t ask the user to provide data now.
