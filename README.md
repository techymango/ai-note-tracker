# AI Thinking Companion

**Live demo:** https://techymango.github.io/ai-note-tracker/ · bring your own [Perplexity API key](https://www.perplexity.ai/settings/api)

A local-first "thinking companion" that does more than store notes. You capture short notes, arrange and link them on a visual canvas, and apply AI **insight modes** to find connections, contradictions, gaps and next steps. Related notes can be merged into a living **Master Document**.

No backend: notes stay in your browser (IndexedDB), and AI calls go straight from your browser to the Perplexity API with your own key.

---

## Features

### AI insight modes
Point a lens at a set of notes:

| Mode | What it does |
|---|---|
| **Summary** | Combines the selected notes into one coherent narrative |
| **Contradictions** | Finds conflicting facts and tension points |
| **Knowledge gaps** | Says what's missing and suggests questions to ask next |
| **Mental models** | Proposes a framework (first principles, inversion, …) for the patterns found |
| **Action items** | Pulls out concrete tasks as a checklist |
| **Connect** | Merges notes into the structured Master Document (JSON → sections). You review the proposal before applying it. |

### The graph controls what the AI sees
Pick what goes into the AI's context:
- **Selected:** only the notes you've selected on the canvas
- **Connected:** the selected notes plus their direct neighbours on the graph
- **All:** every note

### Canvas, chat and documents
- **Canvas:** an infinite canvas (React Flow) where you drag, group and connect notes
- **Per-note chat:** each note has its own assistant, which also reads notes linked into it
- **Global chat:** asks questions across the Master Document and connected notes
- **Auto titles:** short AI-generated titles for notes (you can override them)
- **Notes list:** quick capture with tags and draft/connected status

---

## How the AI is integrated

All AI calls go through [`src/lib/llm/perplexity.ts`](src/lib/llm/perplexity.ts). The prompts live in [`src/lib/llm/prompts.ts`](src/lib/llm/prompts.ts).

- **One prompt per mode.** `ANALYSIS_PROMPTS` maps each `AIMode` to a system prompt, so adding a lens means adding one entry.
- **Answers stay on your notes.** Analysis, Connect and title generation send `disable_search: true` and use low temperatures (0.1–0.3), so the model answers from your notes rather than the web. The chats leave web search on.
- **Reliable JSON output.** The API rejects `response_format: json_object`, so Connect enforces a JSON schema through the system prompt. The response is cleaned of code fences and surrounding text before parsing. If it still fails to parse, the bad output goes back to the model with a repair prompt, once. Network and auth errors are not retried.
- **Valid chat history.** Perplexity requires strict user/assistant alternation. `buildChatMessages` drops stored error messages and dangling turns from failed requests before each chat call.

## Architecture

| Layer | Choice |
|---|---|
| UI | React 18, TypeScript, Vite, Tailwind CSS, lucide-react |
| State | Zustand ([`src/lib/store.ts`](src/lib/store.ts)): nodes, edges, master document, settings |
| Graph | React Flow ([`CanvasTab`](src/components/CanvasTab.tsx), [`NoteNode`](src/components/NoteNode.tsx)) |
| Persistence | IndexedDB via `idb` ([`src/lib/db.ts`](src/lib/db.ts)) |
| AI | Perplexity Chat Completions (`sonar-pro` by default, configurable in Settings) |

```
src/
├── App.tsx                 # Tab shell (Notes · Canvas · Doc · Chat · Settings)
├── components/
│   ├── AnalysisPanel.tsx   # Insight modes + scope selection
│   ├── CanvasTab.tsx       # React Flow canvas
│   ├── NoteNode.tsx        # Note card with per-note chat + auto-title
│   ├── NotesTab.tsx        # List view + "Connect" to Master Document
│   ├── DocumentTab.tsx     # Master Document viewer
│   ├── ChatTab.tsx         # Global chat over doc + connected notes
│   └── SettingsTab.tsx     # API key + model
└── lib/
    ├── store.ts            # Zustand store
    ├── db.ts               # IndexedDB layer
    └── llm/
        ├── perplexity.ts   # API client, JSON handling, chat history
        └── prompts.ts      # System prompts per mode
```

**Data flow:** write a note → select notes on the canvas → pick a mode and scope → the matching prompt and note contents go to Perplexity → the insight shows in the panel, or for **Connect**, the proposed Master Document update is shown for you to apply.

---

## Run locally

Requires Node 20+ (`nvm use` picks it up from `.nvmrc`).

```bash
npm install
npm run dev
```

Open the **Settings** tab and paste your Perplexity API key. To use a key during local development instead, copy `.env.example` to `.env` and set `VITE_PERPLEXITY_API_KEY`. Never commit `.env`; it's gitignored.

| Script | Purpose |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Type-check + production build |
| `npm run lint` | ESLint (zero warnings) |
| `npm run preview` | Serve the production build |

## Deployment

Every push to `main` is linted, built and deployed to GitHub Pages by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). `BASE_PATH` is set to `/<repo-name>/` so assets resolve under the Pages subpath.

One-time setup: **Settings → Pages → Source: GitHub Actions**.

## Privacy note

Your key is stored in this browser's IndexedDB and sent only to `api.perplexity.ai`. Because the app runs entirely in the browser, any build-time `VITE_` env key gets embedded in the bundle. Never set one for a public deployment; the live demo has no key built in.
