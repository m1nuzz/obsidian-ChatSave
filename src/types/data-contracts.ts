/**
 * ChatSave — Core Data Contracts
 * --------------------------------
 * These interfaces are the single source of truth for everything in the plugin.
 * If a field appears in the .md session file (frontmatter or `chatsave-data`
 * JSON block), it MUST appear here. If a field appears in PluginSettings, it
 * MUST appear in DEFAULT_SETTINGS in src/settings.ts.
 *
 * All interfaces are version-tagged so we can migrate later without breaking
 * the user's vault.
 */

// ---------------------------------------------------------------------------
// 1. ChatSession — mirrors the on-disk `chatsave/*.md` shape
// ---------------------------------------------------------------------------

/** Roles a message can take inside a ChatSession. */
export type ChatRole = "system" | "user" | "assistant" | "tool";

/** A single message in the conversation. */
export interface ChatMessage {
  /** Stable per-message id (uuid v4). Used to render diffs in the history view. */
  id: string;
  role: ChatRole;
  /** Plain text or Markdown. Streaming responses append to this field. */
  content: string;
  /** ISO 8601 timestamp. */
  timestamp: string;
  /** Optional: token counts returned by the API (for status bar). */
  usage?: { prompt: number; completion: number; total: number };
  /** Optional: which model produced this message (matters when presets differ). */
  model?: string;
  /** Optional: which preset was active when this message was produced. */
  presetId?: string;
  /** Optional: attachments / pinned source-note excerpt. */
  attachments?: ChatAttachment[];
  /** Set on assistant messages when a Search/Replace patch was applied. */
  patchSummary?: { applied: number; failed: number };
}

export interface ChatAttachment {
  /** Wikilink to a note in the vault. */
  notePath: string;
  /** The exact text slice the user pinned. */
  excerpt: string;
  /** Line range the excerpt came from. */
  range?: { fromLine: number; toLine: number };
}

/** What kind of note a session is attached to. */
export type SessionSource =
  | { kind: "none" }
  | { kind: "draft"; notePath: string }        // Workflow 1 — chat → new note
  | { kind: "editor"; notePath: string }       // Workflow 2/3 — chat edits existing note
  | { kind: "continuation"; notePath: string }; // Workflow 4 — cursor continuation

/**
 * Top-level session object. The on-disk layout is:
 *   --- YAML frontmatter (subset of fields below) ---
 *   ```chatsave-data
 *   { "messages": [...] }
 *   ```
 *   ## History        ← regenerated from `messages` on every save
 *   > [!chatsave-user] ...
 *   > [!chatsave-ai]   ...
 *
 * The JSON codeblock is the Single Source of Truth. The history callouts and
 * the frontmatter `updated` field are derived/writable but never authoritative.
 */
export interface ChatSession {
  /** Schema version, bumped when the on-disk shape changes. */
  schemaVersion: 1;

  id: string;                // uuid v4, used in filename and as wikilink id
  type: "chatsave-session";  // discriminator in frontmatter
  title: string;             // shown in file tree and sidebar
  source: SessionSource;     // which note (if any) the session is bound to
  created: string;           // ISO 8601
  updated: string;           // ISO 8601, refreshed on every write
  model: string;             // current default model id (can be overridden per-message)
  presetId?: string;         // active preset at save time

  /** Persisted body — the JSON inside the `chatsave-data` codeblock. */
  messages: ChatMessage[];

  /** Soft-delete: false by default; never hard-delete sessions from disk. */
  archived: boolean;
}

// ---------------------------------------------------------------------------
// 2. PluginSettings — what lives in `data.json`
// ---------------------------------------------------------------------------

/** A named configuration bundle that picks Base URL, API Key and model. */
export interface Preset {
  id: string;            // uuid v4
  name: string;          // e.g. "Summarization Model"
  baseUrl: string;       // e.g. "https://api.openai.com/v1"
  apiKey: string;        // never logged; stored in plugin data
  model: string;         // e.g. "gpt-4o-mini"
  systemPrompt?: string; // optional default system prompt
  temperature?: number;  // 0..2, OpenAI default 1
  maxTokens?: number;
  /** Endpoint provider preset that the base URL belongs to. */
  provider?: 'openai' | 'gemini' | 'claude' | 'groq' | 'cerebras' | 'custom';
  /** Cached list returned by GET /v1/models; refreshed manually. */
  cachedModels?: { id: string; created?: number; ownedBy?: string }[];
  cachedAt?: string;     // ISO 8601 of last fetch
}

/** Per-user knobs that don't fit into a preset. */
export interface PluginSettings {
  // --- Storage ---
  /**
   * Hidden folder for session files. Default `chatsave` (no leading dot).
   * We deliberately do NOT use a dot-prefixed name because some sync
   * clients (e.g. certain iCloud / Syncthing configs) choke on dotdirs,
   * and Obsidian's own "dotfiles are special" heuristic only applies to
   * the `.obsidian` directory. `chatsave` is hidden via the plugin's
   * `userIgnoreFilters` mechanism, not by the filesystem.
   */
  sessionFolder: string;
  /** Whether to keep the session folder hidden from the File Explorer. */
  hideSessionFolder: boolean;
  /** Filename template; `{id}` and `{title}` are substituted. */
  sessionFileNameTemplate: string;

  // --- Presets & active model ---
  presets: Preset[];
  /** Id of the currently active preset. */
  activePresetId: string;
  /** Last session opened in the sidebar (persisted across reloads). */
  activeSessionId?: string;
  /** Fallback when a preset's model isn't set yet. */
  defaultModel: string;

  // --- Chat UX ---
  systemPrompt: string;
  /** Whether to stream assistant responses token-by-token into the editor. */
  streamResponses: boolean;
  /** Max history messages to send to the model (context-window guard). */
  maxHistoryMessages: number;
  /** Language the AI should write summaries/notes in (e.g. "English"). */
  aiLanguage: string;

  // --- Workflow 1: Draft → Summary ---
  /** Folder AI-summarized notes get filed into. Default `AI/`. */
  summaryFolder: string;
  /** Wikilink template used when pinning a session to its source note. */
  pinLinkTemplate: string;

  // --- Workflows 2/3/4: Editor integration ---
  /** Whether the floating "AI" toolbar on selection is enabled. */
  showSelectionToolbar: boolean;
  /** Whether the inline cursor-continuation button is enabled. */
  showCursorButton: boolean;
  /** Position of the cursor button: end-of-line or end-of-block. */
  cursorButtonPosition: "eol" | "eob";

  // --- Composer visibility ---
  /** Whether the "AI mode" toggle under the chat is shown. */
  showAiModeButton: boolean;
  /** Whether the "Summarize to file" button is shown. */
  showSummarizeButton: boolean;
  /** Whether the "Copy all messages" button is shown. */
  showCopyAllButton: boolean;
  /** Whether the "Summarize to clipboard" button is shown. */
  showSummarizeClipboardButton: boolean;
}

// ---------------------------------------------------------------------------
// 3. SearchReplaceBlock — parsed from the LLM response for Workflows 2 & 3
// ---------------------------------------------------------------------------

/**
 * One search/replace hunk in the Aider / Cline / Gemini "diff" format:
 *
 * <<<<<<< SEARCH
 * <exact text to find in the editor>
 * =======
 * <replacement text>
 * >>>>>>> REPLACE
 *
 * The plugin is permissive: it accepts variations where SEARCH/REPLACE are
 * written in upper or lower case and tolerates trailing whitespace.
 */
export interface SearchReplaceBlock {
  /** Exact substring that must be present in the editor for this block to apply. */
  search: string;
  /** Text to substitute `search` with. May be empty (deletion). */
  replace: string;
  /**
   * 1-based index in the sequence returned by the LLM. Used to surface
   * "block 3 of 5 failed" in the UI and to preserve order on undo.
   */
  index: number;
  /**
   * After parsing the editor contents, the plugin records where this block
   * landed so the apply step doesn't have to re-search.
   */
  resolvedRange?: { from: number; to: number };
  /** Set by the patcher if `search` was not found verbatim. */
  matchError?: "not-found" | "ambiguous" | "empty-search";
}

/** Top-level result of parsing a model's textual response. */
export interface ParsedPatchResponse {
  /** Free-form explanation text the model produced alongside the blocks. */
  preface: string;
  blocks: SearchReplaceBlock[];
  /**
   * If the model forgot the block format entirely, the plugin falls back to a
   * whole-file replacement (Workflow 3 selection) and the original content
   * is captured here for diff display.
   */
  fullReplacement?: { original: string; replacement: string };
}

// ---------------------------------------------------------------------------
// 4. Smaller shared contracts
// ---------------------------------------------------------------------------

/** A chat item the user sees in the sidebar. */
export interface ChatListEntry {
  sessionId: string;
  title: string;
  updated: string;
  messageCount: number;
  sourceNote?: string;
  preview: string; // first 120 chars of the last assistant message
  pinned: boolean;
}

/** A result emitted by the patcher; one per SearchReplaceBlock. */
export type PatchResult =
  | { block: SearchReplaceBlock; status: "applied"; range: { from: number; to: number } }
  | { block: SearchReplaceBlock; status: "failed"; reason: "not-found" | "ambiguous" | "empty-search" };

/** A streamed token event from the OpenAI-compatible chat completions endpoint. */
export interface StreamDelta {
  delta: string;
  finishReason: "stop" | "length" | "tool_calls" | "error" | null;
  model: string;
}
