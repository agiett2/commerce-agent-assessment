# Design: an AI assistant that changes store data

Sections 1 to 3 describe what is built in this repository. Sections 4 and 5 propose how to run it for many merchants. The [README](../README.md) covers setup.

## 1. Problem and goal

Store administrators want to say "cancel the oldest pending order" instead of finding it in a table. The risk is in the write: a wrong price or a cancelled order costs the merchant money, and a language model will sometimes be wrong. So **the assistant may misunderstand, but a misunderstanding must never change the store by itself.**

## 2. Approach

```
Request ─► Model picks a tool ─► Code validates and plans ─► Card: old value → new value
                                                                        │ administrator confirms
Reply written by code ◄─ Store API ◄─ Applied only if unchanged ◄─ Code plans again
```

The model does one job: turn a sentence into a tool call. Code does everything that must be right:

- **Permission to write.** A write tool can only return a plan. Applying it takes a click, which is tied to the proposed change and cannot be replayed.
- **Rules and arithmetic.** Allowed status changes, price limits and "10% off" are calculated in code.
- **Which model answers.** Code classifies each request and can send complex changes to the largest allowed model. This is off by default: on the evals, `qwen3:30b` asked more questions, passed fewer requests and was three times slower than `qwen3:8b` alone.
- **What was actually said.** A price the administrator stated, and the variant they chose, are checked against the conversation before a card is shown. If no variant was chosen, the assistant has to ask.
- **Fresh data.** On confirmation the plan is made again. If anything on the card would differ, including a warning, nothing is written.
- **The report.** After a write, the reply comes from the tool, so the model cannot claim something that did not happen.

Evals run the real model against the real store API, and any wrong card fails the run. They caught what unit tests could not, such as "Take $5 off GC-25" proposing a price of $5. Over 26 requests with five runs each, passes went from 86 to 130 of 130 and wrong cards from 15 to 0. The agent was tuned on these requests, so new ones will score lower.

## 3. Alternatives rejected

| Alternative | Why not | When I would reconsider |
| --- | --- | --- |
| Let the model write directly, with "ask first" in the prompt | The prompt is a request, not a control. In testing, the model claimed changes that had not been made | Low-risk, reversible changes, once evals and live data support it |
| Accept a typed "yes" as approval | Unclear when several cards are open, or when the "yes" answers another question | Voice or messaging channels, with one open change at a time |
| Generate tools from the whole API | Dozens of similar tools make a small model choose worse, and expose actions nobody reviewed | A larger model, with tools selected per request |
| Separate tools for setting and adjusting a price | Built and measured: "set to -5" became "$5 off", and the wording that fixed it broke other requests. One tool plus a check in code fixed both | No reason to |
| A model that classifies requests | One more model call per message, and it can be wrong in ways no test predicts | Rules miss too many real requests, as measured by the evals |
| Several cooperating agents | Six tools fit in one prompt. More agents add model calls, delay and places to fail | Domains with separate owners, such as catalog and marketing |
| RAG | Orders and prices must be current, so they come from the API. An index would add stale copies | Policy questions, or search in very large catalogs |
| MCP server for the tools | One consumer, in the same repository | As soon as a second agent or product needs the tools |

## 4. Running it for many merchants

The confirmation flow, domain rules, evals and tracing carry over, and the agent can already run as several replicas. What must change, most important first:

1. **Identity and tenancy.** There is no login today. The merchant and user must come from a verified token, never from the conversation or a tool argument. The agent uses that person's own permissions, and conversations, limits and traces are separated by merchant.
2. **Conditional writes.** Between the last check and the write, another change can still slip in. The store API should reject writes based on an outdated version, and accept an idempotency key so that retries are safe.
3. **Audit record.** Keep who asked, what the card showed, who approved it and the result, where merchants can see it.
4. **Shared limits.** Rate limits and the one-turn-at-a-time check are per replica and must move to a shared store such as Redis, with a budget per merchant.
5. **Large catalogs and bulk changes.** Large catalogs need a search index over normalized product data, used only to find the SKU; the price still comes from the API. "Raise all shoes by 5%" needs a background job with a preview, a size limit and an undo.

**Capacity and cost.** In a traced example, one change took two model calls, with about 3,700 tokens in and 60 out. Assume 1 million such turns a day, a placeholder for real data. That is about 23 model calls a second, or 115 at a peak of five times the average, and 3.7 billion input tokens a day. Most of the input is the same instructions and tool descriptions, so **prompt caching is the first cost lever**. The model is also the bottleneck: tool calls took 15 ms of 3.7 seconds. Production needs a batching inference server or a hosted model instead of Ollama. The model sits behind one adapter, and the evals show whether a candidate is good enough.

**When things fail.** Without the model, the dashboard still works. If the store does not answer a write, the assistant says so and does not retry. A switch per merchant should turn off writes but keep lookups.

## 5. Rollout

The thresholds are starting points to agree with Product.

| Step | Who | Move on when |
| --- | --- | --- |
| 1. Lookups only | Internal stores | Evals pass on real, anonymized requests |
| 2. Changes with confirmation | A few volunteer merchants | No unapproved writes, and fewer than 2% of cards are declined as wrong |
| 3. Wider release | By percentage of merchants | Task completion and support tickets are no worse than with the manual screens |
| 4. Skip confirmation for selected changes | Merchants who opt in | Decline rate for that kind of change stays near zero, and it can be undone |

**Measure** tasks completed, time saved, cards declined and cost per completed task. Each declined card is a candidate for the eval suite. Every prompt, tool or model change must pass the evals.

**Ownership.** Domain teams should own their tools, rules and eval scenarios. A platform team owns the confirmation flow, identity, tracing and the eval runner. `defineWriteTool` is a first version of that boundary: a team supplies a plan and gets the safeguards with it.

**Open questions:** Which changes need a second approver? May merchant data go to a hosted model, and in which regions? How long should conversations be kept?
