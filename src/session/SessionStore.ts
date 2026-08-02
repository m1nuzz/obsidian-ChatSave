import { TFile, TFolder, type App } from 'obsidian';
import type {
	ChatListEntry,
	ChatMessage,
	ChatSession,
	PluginSettings,
} from '../types/data-contracts';
import { SessionParseError } from './errors';
import { createMutex } from './mutex';
import {
	deserializeSession,
	serializeSession,
} from './serialize';
import { SourceLink } from './SourceLink';

/** Sanitize a title for use in a filename: strip path and markdown-reserved chars. */
export function sanitizeTitle(title: string): string {
	const cleaned = title
		.replace(/[\\/:*?"<>|#^[\]]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return cleaned.length > 0 ? cleaned : 'Untitled';
}

/**
 * Persists `chatsave/*.md` hybrid session files. The JSON `chatsave-data`
 * codeblock is the single source of truth; the `## History` callouts and the
 * frontmatter `updated` field are regenerated on every save.
 */
export class SessionStore {
	private app: App;
	private settings: PluginSettings;
	private sourceLink: SourceLink;
	/** Per-file promise queue so concurrent saves never last-write-win. */
	private frontmatterMutex: Map<string, ReturnType<typeof createMutex>> =
		new Map();

	constructor(app: App, settings: PluginSettings) {
		this.app = app;
		this.settings = settings;
		this.sourceLink = new SourceLink(app);
	}

	get folder(): string {
		return this.settings.sessionFolder;
	}

	private fileMutex(sessionId: string) {
		let m = this.frontmatterMutex.get(sessionId);
		if (!m) {
			m = createMutex();
			this.frontmatterMutex.set(sessionId, m);
		}
		return m;
	}

	private sessionPath(session: ChatSession): string {
		const template = this.settings.sessionFileNameTemplate || '{id} {title}.md';
		const name = template
			.replace('{id}', session.id)
			.replace('{title}', sanitizeTitle(session.title));
		const safeName = name.endsWith('.md') ? name : `${name}.md`;
		return `${this.folder}/${safeName}`;
	}

	/** List all session files in the session folder, newest first. */
	async list(): Promise<ChatListEntry[]> {
		const prefix = `${this.folder}/`;
		const files = this.app.vault
			.getFiles()
			.filter((f) => f.path.startsWith(prefix) && f.extension === 'md');

		const entries: ChatListEntry[] = [];
		for (const file of files) {
			try {
				const raw = await this.app.vault.read(file);
				const { session } = deserializeSession(raw, file.basename);
				if (session.archived) continue;
				const lastAssistant = [...session.messages]
					.reverse()
					.find((m) => m.role === 'assistant');
				entries.push({
					sessionId: session.id,
					title: session.title,
					updated: session.updated,
					messageCount: session.messages.length,
					sourceNote:
						session.source.kind === 'none' ? undefined : session.source.notePath,
					preview: (lastAssistant?.content ?? '').slice(0, 120),
					pinned: session.source.kind !== 'none',
				});
			} catch {
				// Skip unreadable/corrupt files rather than failing the whole list.
			}
		}

		entries.sort((a, b) => (a.updated < b.updated ? 1 : -1));
		return entries;
	}

	/** Load a single session file. */
	async load(file: TFile): Promise<ChatSession> {
		try {
			const raw = await this.app.vault.read(file);
			return deserializeSession(raw, file.basename).session;
		} catch (err) {
			if (err instanceof SessionParseError) throw err;
			throw new SessionParseError(`Failed to read session ${file.path}`, err);
		}
	}

	/** Find a session by id across the session folder. */
	async loadById(id: string): Promise<ChatSession | null> {
		const files = this.app.vault
			.getFiles()
			.filter((f) => f.path.startsWith(`${this.folder}/`) && f.extension === 'md');
		for (const file of files) {
			const session = await this.load(file);
			if (session.id === id) return session;
		}
		return null;
	}

	/** Create a new session (empty message list) and persist it. */
	async create(initial?: Partial<ChatSession>): Promise<ChatSession> {
		const now = new Date().toISOString();
		const session: ChatSession = {
			schemaVersion: 1,
			id: initial?.id ?? crypto.randomUUID(),
			type: 'chatsave-session',
			title: initial?.title ?? 'New chat',
			source: initial?.source ?? { kind: 'none' },
			created: initial?.created ?? now,
			updated: initial?.updated ?? now,
			model: initial?.model ?? this.settings.defaultModel,
			presetId: initial?.presetId,
			messages: initial?.messages ?? [],
			archived: initial?.archived ?? false,
		};
		await this.save(session);
		return session;
	}

	/** Append a message and persist. Convenience wrapper for the composer. */
	async appendMessage(session: ChatSession, msg: ChatMessage): Promise<void> {
		session.messages.push(msg);
		session.updated = new Date().toISOString();
		await this.save(session);
	}

	/** Remove a single message from a session and persist. */
	async deleteMessage(session: ChatSession, messageId: string): Promise<void> {
		session.messages = session.messages.filter((m) => m.id !== messageId);
		session.updated = new Date().toISOString();
		await this.save(session);
	}

	/** Atomic-ish save: ensure folder exists, then write the hybrid file. */
	async save(session: ChatSession): Promise<void> {
		session.updated = new Date().toISOString();
		await this.fileMutex(session.id).run(async () => {
			await this.ensureFolder();
			const path = this.sessionPath(session);
			const existing = this.app.vault.getAbstractFileByPath(path);
			const content = serializeSession(session);
			if (existing instanceof TFile) {
				await this.app.vault.modify(existing, content);
			} else {
				await this.app.vault.create(path, content);
			}
		});
	}

	/** Soft-delete: mark `archived: true`; never hard-delete from disk. */
	async deleteSoft(id: string): Promise<void> {
		const session = await this.loadById(id);
		if (!session) return;
		session.archived = true;
		await this.save(session);
	}

	/** Load the current message list as a plain JS array (for mutex tests). */
	async readMessages(id: string): Promise<ChatMessage[]> {
		const session = await this.loadById(id);
		return session?.messages ?? [];
	}

	private async ensureFolder(): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(this.folder);
		if (!existing) {
			await this.app.vault.createFolder(this.folder);
		} else if (!(existing instanceof TFolder)) {
			throw new SessionParseError(
				`Session folder ${this.folder} is not a folder`,
			);
		}
	}
}
