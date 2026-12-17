# Store admin with an AI assistant

An e-commerce admin dashboard with a chatbot that looks up orders and products, changes order statuses, and changes product prices and descriptions, all in natural language. The original task is in [ASSIGNMENT.md](ASSIGNMENT.md).

## Setup

You need Node.js 22.22+ (or 24.15+) and [Ollama](https://ollama.com).

```bash
ollama pull qwen3:8b      # about 5 GB; Ollama must be running
npm install
npm run dev
```

Open <http://localhost:3000/admin>. The first UI build takes a few seconds. Then try:

- `Show pending orders`
- `Cancel order ORD-1001`
- `Change the price of HP-BLK-001 to $279.99`
- `Cancel order ORD-1043` (does not exist) or `Set HP-BLK-001 to -5 dollars` (not allowed)

Every setting has a default. [agent/.env.example](agent/.env.example) lists them; set them as environment variables, for example `OLLAMA_MODEL=qwen3:30b npm run dev`.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Store, agent and UI together, rebuilding the agent and UI on change |
| `npm test` | All tests. No Ollama needed |
| `npm run eval` | Typical requests against the real model, with a temporary copy of the store. Fails on any wrong confirmation card, or below a 90% pass rate. `npm run eval -- --runs 5 --only price` runs part of it |
| `npm run build`, then `npm start` and `npm run start:agent` | Production build |
| `docker compose up --build --scale agent=2` | Containers, with conversations stored in Postgres |

To undo all changes to the store data, stop the server and delete `data/dynamic`.

## Architecture

```
Browser: Angular admin (admin-ui/)
   │  /api/*                     │  /agent/*
   ▼                             ▼
Store server (src/) ── proxy ──► Agent service (agent/) ──► Ollama (Qwen3)
   ▲                             │         │
   └───────── REST /api ─────────┘         └──► Postgres (optional, conversations)
```

The agent is a separate service that uses the store only through its public API. [docs/design.md](docs/design.md) covers the alternatives that were rejected and how this would run for many merchants.

| Folder in `agent/src` | Responsibility |
| --- | --- |
| `domain/` | Business rules: status transitions, price limits, product lookup, and the interfaces they need from a store. No framework code, and no imports from the other folders |
| `store/` | HTTP client for the store API, which implements those interfaces |
| `llm/` | Adapter that lets ADK use Ollama |
| `routing/` | Classifies each request and can send complex changes to a stronger model (off by default) |
| `agent/` | Instructions and tools |
| `chat/` | Conversation turns, proposals, conversion of ADK events to the UI stream |
| `http/` | Routes, request validation, error responses |

In `agent/src` and `admin-ui/src/app`, each feature groups its files by type, and the file name repeats the type: `services/chat.service.ts`, `models/contract.model.ts`, `components/chat-panel/chat-panel.component.ts`. Tests sit next to the file they cover, or at the feature's root when they cover all of it.

### How a change is made

1. The model picks an update tool and its arguments.
2. The tool validates the request against current data. If it is invalid, the model explains why. If it is valid, the chat shows a card with the old and new values, and the turn ends.
3. The administrator presses **Confirm**. The stored call runs again, the request is validated again, and it is applied only if everything on the card, including the warnings, is still the same.
4. The reply comes from the tool, not the model, and the dashboard refreshes.

### Design decisions

- **The model can only propose.** A small local model will sometimes misread a request, so a person approves every write. This costs one click per change. It uses ADK's tool confirmation, which ties an approval to the proposed change and cannot be replayed.
- **Rules are enforced in code, not in the prompt.** The store API accepts any status transition and negative prices, so `domain/` is the only safeguard for changes made through the chat.
- **Cancelling uses `/cancel`, not `/status`**, because only the former can return items to stock. Orders already marked as shipped are cancelled without restocking.
- **Writes are never retried.** If the store does not answer, the assistant says it cannot tell whether the change was saved.
- **Price arithmetic is done in code.** For "10% off", the model passes on the number and the direction, and the tool works out the price. Any negative number is refused with a hint instead of being read as a discount. If the administrator stated the new price ("make it $20"), that price is used, even when the model turned it into a discount.
- **Prices need a SKU**, because prices belong to variants. For a product with several, the tool refuses a variant that nobody chose in the conversation, so the assistant has to ask which one.
- **Routing to a stronger model is built, but off by default.** Rules in code label each request as a lookup, a change or something else, and a change as simple or complex. A change is simple only when it names its records by ID and states its result plainly, as in "Cancel ORD-1001". When `OLLAMA_COMPLEX_MODEL` is set, complex changes, such as "cancel the oldest pending order", "make it $20" or "the white one", go to that model, and everything else stays on `OLLAMA_MODEL`. It is off because `qwen3:30b` scored lower on the evals than `qwen3:8b` alone, and was three times slower (see [Evals](#evals)). Rules are instant, free and testable, but miss phrasings nobody thought of. Without the stronger model, or when it fails, the regular one answers.

  To try it: `ollama pull qwen3:30b` (about 18 GB), then `OLLAMA_COMPLEX_MODEL=qwen3:30b npm run dev`. Both models together need about 24 GB of memory; with less, Ollama swaps them and turns get slower. Ollama does not have to run on the same machine: set `OLLAMA_URL`.
- **Each chat is a session of its own.** "New chat" starts a new session ID, so nothing from earlier chats reaches the model, and their cards cannot be approved from the new one.
- **History is shortened by code.** Ollama silently drops the middle of a prompt that is too long, and the model then answers without it. Long lists from older turns are therefore replaced by a note to look them up again, which also keeps old data out of new answers. Whole turns are dropped only when there is still no room.
- **Instances hold no conversation state** when `SESSION_DB_URL` is set, so the agent can run as several replicas.

### Adding a capability

Describe it with `defineReadTool` or `defineWriteTool` (from `agent/src/agent/utils/define-tool.util.ts`) in a `*.tool.ts` file in `agent/src/agent/tools/`. A write tool supplies only `plan()`, which returns the changes to show and how to apply them. An optional `settle()` compares the model's arguments with what the administrator said. Confirmation, staleness checks, error messages and the UI card come with it.

## Evals

The unit tests script the model, so they prove the rules but not how Qwen3 behaves. `npm run eval` sends typical requests and follow-up conversations through the real model, agent and store API. It compares the confirmation cards exactly, because a wrong card is the costly mistake: someone may approve it.

Results for `qwen3:8b` on the first 26 requests, five runs each:

| | Before | After |
| --- | --- | --- |
| Passed | 86 of 130 (66%) | 130 of 130 |
| Wrong cards | 15 | 0 |
| Median time per turn | 0.9 s | 1.2 s |

The first version proposed a price of $5.00 for "Take $5 off GC-25", and asked for permission instead of showing the card for "Cancel the oldest pending order". Rewording the tool descriptions fixed some requests and broke others. What worked for prices was moving the arithmetic into the tool, and asking for the number before its meaning so that a minus sign is not lost. Oldest and newest orders needed a prompt rule and an example.

Routing complex changes to `qwen3:30b` does not pay off on these requests, so it is off by default. Three runs each, with 16,384 context tokens:

| | Passed | Wrong cards | Median time per turn |
| --- | --- | --- | --- |
| `qwen3:8b` only (the default) | 105 of 108 | 0 | 1.2 s |
| Complex changes on `qwen3:30b` (`OLLAMA_COMPLEX_MODEL=qwen3:30b`) | 101 of 108 | 0 | 3.9 s |

`qwen3:30b` asks more often where the requests expect a card, for example which headphones "make them $250" means. That is safe, but slower for the administrator. Its turns take longer because it reasons before it answers.

The agent was improved against these same requests, so expect a lower score on new ones. When a request goes wrong, add it to `agent/src/evals/scenarios.ts` first.

## Operations

- `GET /agent/health`: the process is up. `GET /agent/ready`: the store API and the model are available.
- Logs are JSON. Every applied change is logged with its old and new value.
- Lines about a tool call carry the session ID and tool call ID, and the trace ID when tracing is on.
- The context (`OLLAMA_CONTEXT_TOKENS`, 16,384 by default) must not exceed what the models support. Otherwise `/agent/ready` fails and the reason is logged at startup. If Ollama ever truncates a prompt anyway, the error `prompt exceeded the context and was truncated by Ollama` is logged and `store.prompt.truncated` is set on the trace.
- Each turn has a time limit (`TURN_TIMEOUT_MS`), a maximum number of model calls (`AGENT_MAX_STEPS`) and a maximum reply length per call (`AGENT_MAX_OUTPUT_TOKENS`). Reaching either maximum is logged as a warning, and the chat tells the administrator. Requests are rate limited per client address. Idle conversations are deleted after two hours.

### Tracing

Off by default. To see traces locally, start the viewer and point the agent at it:

```bash
docker compose --profile tracing up -d jaeger
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 npm run dev
```

Then open <http://localhost:16686> and choose the service `store-agent`. With containers, use `OTEL_EXPORTER_OTLP_ENDPOINT=http://jaeger:4318 docker compose --profile tracing up --build`. Any other OpenTelemetry collector works too.

Each turn is one trace. ADK creates the spans, and the agent adds the attributes that start with `store.`:

| Span | Shows |
| --- | --- |
| `invoke_workflow` (the turn) | Duration, session ID, and what the administrator typed (`store.user.query`) |
| `generate_content` | Each model call: duration, model, tokens in and out, why it stopped, and the request's `store.intent`, `store.complexity` and `store.complexity.reasons` |
| `execute_tool` | Each tool call: duration, tool, tool call ID, `store.tool.status` and `store.tool.error` |

- `store.tool.status` tells whether a change was proposed, applied, declined or refused. `store.tool.error` gives the reason, for example `STALE_PROPOSAL`.
- Pressing Confirm is a turn of its own. Search for the tool call ID to find the proposal and its approval together.
- Only real failures, such as the store not answering, are marked as errors. A refused request is normal.
- If the collector is down, the chat is not affected. The agent logs a warning, and those spans may be lost.
- Replies and tool results are never recorded, because they contain customer data. The administrator's own message is, and may mention a customer, so limit who can read the traces and how long they are kept.

## Known limitations

- **There is no authentication.** Neither the store API nor the admin page had any, and the agent does not add it. Put both behind a login before exposing them, and replace `ADMIN_USER_ID` in `chat.service.ts` with the real user.
- **The store server cannot be scaled out.** It keeps its data in JSON files. Only the agent service can run as several replicas.
- **The manual controls are less strict than the chat.** The dashboard's status menu still allows any transition, as before, because the store API does.
- **Shipping an order only changes its status.** It does not create a shipment record, so cancelling a partially shipped order without one restocks nothing and the stock must be adjusted by hand. Refunds are not supported.
- **A change made at the same moment can be overwritten.** The data is checked again just before a write, but the store API has no conditional updates to rule out a change in between.
- **A negative price in words can be misread.** "Set it to -3" is refused, but "make it cost minus 3 dollars" is proposed as $3 off. The card shows the resulting price.
- **One request for many variants is not handled in one go.** "Set all the headphones to $250" leads to a question or a single card, and the eval for it fails.
- **Prices in words are not checked.** "Make it twenty dollars" relies on the model alone.
- **Rate limits and the one-turn-at-a-time check are per replica.**
- **Reloading the page starts a new conversation.**
