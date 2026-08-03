import { describe, expect, it } from 'vitest';
import { SessionStore, sanitizeTitle } from './SessionStore';
import type { PluginSettings } from '../types/data-contracts';
import { TFile } from 'obsidian';

function settings(overrides: Partial<PluginSettings> = {}): PluginSettings {
	return {
		sessionFolder: 'chatsave',
		hideSessionFolder: true,
		sessionFileNameTemplate: '{id} {title}.md',
		presets: [],
		activePresetId: '',
		defaultModel: 'gpt-4o-mini',
		systemPrompt: 'You are a helpful assistant.',
		streamResponses: true,
		maxHistoryMessages: 12,
		aiLanguage: 'English',
		summaryFolder: 'AI',
		pinLinkTemplate: '[[{id} {title}]]',
		showSelectionToolbar: true,
		showCursorButton: true,
		cursorButtonPosition: 'eol',
		showAiModeButton: true,
		showSummarizeButton: true,
		showSummarizeClipboardButton: true,
		showCopyAllButton: true,
		...overrides,
	};
}

/** Build a minimal in-memory vault for the store. */
function makeVault() {
	const files = new Map<string, string>();
	const makeFile = (path: string) => Object.assign(new TFile(), { path });
	const app = {
		vault: {
			getFiles: () =>
				Array.from(files.keys()).map(
					(p) => makeFile(p),
				),
			getAbstractFileByPath: (path: string) =>
				files.has(path) ? makeFile(path) : null,
			read: async (file: TFile) => files.get(file.path) ?? '',
			create: async (path: string, content: string) => {
				files.set(path, content);
				return makeFile(path);
			},
			modify: async (file: TFile, content: string) => {
				files.set(file.path, content);
			},
			createFolder: async () => undefined,
		},
		fileManager: {
			processFrontMatter: async () => undefined,
		},
	} as never;
	return { app, files };
}

describe('sanitizeTitle', () => {
	it('strips path and markdown-reserved characters', () => {
		expect(sanitizeTitle('a/b:c*?')).toBe('a b c');
	});
	it('collapses whitespace', () => {
		expect(sanitizeTitle('  lots   of   space  ')).toBe('lots of space');
	});
	it('falls back to Untitled for an empty title', () => {
		expect(sanitizeTitle('///')).toBe('Untitled');
	});
});

describe('SessionStore', () => {
	it('create persists a session file and returns it', async () => {
		const { app, files } = makeVault();
		const store = new SessionStore(app, settings());
		const session = await store.create({ title: 'Hello' });
		expect(session.id).toBeTruthy();
		expect(session.messages).toEqual([]);
		expect(files.has(`chatsave/${session.id} Hello.md`)).toBe(true);
	});

	it('appendMessage persists a message and bumps updated', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		const session = await store.create();
		const before = session.updated;
		await store.appendMessage(session, {
			id: 'm1',
			role: 'user',
			content: 'hello',
			timestamp: '2026-01-01T00:00:00.000Z',
		});
		expect(session.messages).toHaveLength(1);
		const reloaded = await store.loadById(session.id);
		expect(reloaded?.messages[0]?.content).toBe('hello');
		expect(session.updated >= before).toBe(true);
	});

	it('list returns entries sorted by updated desc', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		const s1 = await store.create({ title: 'Older' });
		await store.appendMessage(s1, {
			id: 'm1',
			role: 'assistant',
			content: 'some preview text',
			timestamp: '2026-01-01T00:00:00.000Z',
		});
		await new Promise((r) => window.setTimeout(r, 5));
		const s2 = await store.create({ title: 'Newer' });
		const entries = await store.list();
		expect(entries).toHaveLength(2);
		expect(entries[0]?.sessionId).toBe(s2.id);
		expect(entries.find((e) => e.sessionId === s1.id)?.preview).toBe(
			'some preview text',
		);
		expect(entries.find((e) => e.sessionId === s1.id)?.pinned).toBe(false);
	});

	it('deleteSoft marks archived instead of deleting', async () => {
		const { app, files } = makeVault();
		const store = new SessionStore(app, settings());
		const session = await store.create();
		await store.deleteSoft(session.id);
		expect(files.has(`chatsave/${session.id} New chat.md`)).toBe(true);
		const reloaded = await store.loadById(session.id);
		expect(reloaded?.archived).toBe(true);
	});

	it('list excludes archived sessions', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		const active = await store.create({ title: 'Active' });
		const archived = await store.create({ title: 'Archived' });
		await store.deleteSoft(archived.id);
		const entries = await store.list();
		expect(entries).toHaveLength(1);
		expect(entries[0]?.sessionId).toBe(active.id);
	});

	it('deleteMessage removes a single message and persists', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		const session = await store.create();
		await store.appendMessage(session, {
			id: 'keep',
			role: 'user',
			content: 'keep me',
			timestamp: '2026-01-01T00:00:00.000Z',
		});
		await store.appendMessage(session, {
			id: 'remove',
			role: 'user',
			content: 'drop me',
			timestamp: '2026-01-01T00:00:00.000Z',
		});
		await store.deleteMessage(session, 'remove');
		const reloaded = await store.loadById(session.id);
		expect(reloaded?.messages.map((m) => m.id)).toEqual(['keep']);
	});

	it('loadById returns null for a missing session', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		await expect(store.loadById('nope')).resolves.toBeNull();
	});

	it('serializes writes through the per-session mutex (no last-write-wins)', async () => {
		const { app } = makeVault();
		const store = new SessionStore(app, settings());
		const session = await store.create();
		const writes = Array.from({ length: 5 }, (_, i) =>
			store.appendMessage(session, {
				id: `m${i}`,
				role: 'user',
				content: `msg ${i}`,
				timestamp: '2026-01-01T00:00:00.000Z',
			}),
		);
		await Promise.all(writes);
		const reloaded = await store.loadById(session.id);
		expect(reloaded?.messages.map((m) => m.content)).toEqual([
			'msg 0',
			'msg 1',
			'msg 2',
			'msg 3',
			'msg 4',
		]);
	});

	it('uses the template to build paths', async () => {
		const { app, files } = makeVault();
		const store = new SessionStore(
			app,
			settings({ sessionFileNameTemplate: '{title}-{id}' }),
		);
		const session = await store.create({ title: 'My Session' });
		expect(files.has(`chatsave/My Session-${session.id}.md`)).toBe(true);
	});
});
