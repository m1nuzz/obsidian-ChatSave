# ChatSave

An AI chat bridge for Obsidian. Keep your chat drafts as notes, send them to an
AI model, and summarize them back into your vault — all without leaving
Obsidian.

## Features

- **Draft-board chat**: type a message and press **Send** or **Enter** — it's
  saved to your vault as a chat note. The AI isn't invoked unless you ask for it.
- **Messenger-style thread**: messages appear as User/AI bubbles with the send
  date and time, Telegram-style. Drag across bubbles to select several and copy
  them at once.
- **AI mode**: toggle **AI mode: on** to send your message plus the recent
  history to the model and stream the reply into the chat.
- **Summarize to file**: one-click summarize of a chat into a clean markdown
  note. Choose a folder manually, save at the vault root, or let the AI
  auto-categorize it.
- **Editor integration**: select text in a note and use the floating AI button,
  the inline cursor-continuation button (✨), or the `/ai <instruction>` command
  to edit your notes with search/replace patches and a diff preview.
- **Presets**: named bundles of base URL, API key and model. Quick-pick a
  provider (OpenAI / Gemini / Claude / Custom) and the endpoint fills in
  automatically.
- **Language control**: pick the language the AI should write summaries and
  notes in.
- **Copy actions**: per-message copy/delete buttons on every bubble, plus a
  **Copy all messages** button next to the composer.

## Quick start

1. Install the plugin (see below).
2. Open ChatSave settings and add a **preset** (base URL + API key + model).
3. Click the ChatSave ribbon icon to open the chat.
4. Type a message and press **Enter** — the draft is saved immediately.

## Commands

| Command           | Description                          |
| ----------------- | ------------------------------------ |
| Open chat         | Open the ChatSave view in the sidebar |

## Settings

- **Storage**: session folder, hide-from-explorer toggle, filename template.
- **Summary output**: default folder for summarized notes.
- **Chat behaviour**: stream responses, max history messages, AI note language.
- **Editor integration**: selection toolbar, cursor button, cursor position.
- **Presets**: per-provider base URL/API key/model with a quick provider picker.

## Requirements

- Obsidian (desktop; the plugin sets `isDesktopOnly`).
- An API key for the model provider you use (OpenAI, Gemini, Claude, or any
  OpenAI-compatible endpoint).

## Development

- Node.js 18+ (LTS recommended), npm, esbuild.
- `npm install`
- `npm run dev` — watch mode, rebuilds `main.js` on every change.
- `npm run build` — production build.
- `npm run lint` — ESLint.
- `npm test` — unit tests (Vitest).
- `npx tsc -noEmit -skipLibCheck` — type check.

### Installing manually

Copy `main.js`, `manifest.json` and `styles.css` into your vault at:

```
<VaultFolder>/.obsidian/plugins/chatsave/
```

Then enable **ChatSave** in **Settings → Community plugins**.

## Releasing

- Bump the `version` in `manifest.json` (SemVer, no leading `v`).
- Add the mapping in `versions.json` (plugin version → `minAppVersion`).
- Build and attach `main.js`, `manifest.json`, `styles.css` to a GitHub release
  whose tag matches the `manifest.json` version.

## License

MIT. See `LICENSE`.

## Privacy

- Local-first: chat drafts are stored in your vault as markdown files.
- API keys are stored in the plugin's `data.json` and only sent to the provider
  you configure. No telemetry or third-party services.
