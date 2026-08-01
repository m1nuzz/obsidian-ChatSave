import { describe, expect, it } from 'vitest';
import { TFile } from 'obsidian';
import { SummarizeWriter } from './SummarizeWriter';
import type { ChatSession } from '../types/data-contracts';

/** Build a minimal in-memory vault for the writer. */
function makeVault() {
	const files = new Map<string, string>();
	const makeFile = (path: string) => Object.assign(new TFile(), { path });
	const app = {
		vault: {
			getAbstractFileByPath: (path: string) =>
				files.has(path) ? makeFile(path) : null,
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

function session(overrides: Partial<ChatSession> = {}): ChatSession {
	return {
		schemaVersion: 1,
		id: 'abc-123',
		type: 'chatsave-session',
		title: 'My chat',
		source: { kind: 'none' },
		created: '2026-01-01T00:00:00.000Z',
		updated: '2026-01-01T00:00:00.000Z',
		model: 'gpt-4o-mini',
		messages: [],
		archived: false,
		...overrides,
	};
}

describe('SummarizeWriter', () => {
	it('creates a new note when the session is not pinned', async () => {
		const { app, files } = makeVault();
		const writer = new SummarizeWriter(app);
		const s = session();
		const note = await writer.writeSummaryNote('AI', 'Summary', '# Body', s);
		expect(note.path).toBe('AI/Summary.md');
		expect(files.get('AI/Summary.md')).toBe('# Body\n');
	});

	it('creates a suffixed note when the target name exists', async () => {
		const { app, files } = makeVault();
		files.set('AI/Summary.md', 'old');
		const writer = new SummarizeWriter(app);
		const s = session();
		const note = await writer.writeSummaryNote('AI', 'Summary', '# Body', s);
		expect(note.path).toBe('AI/Summary 2.md');
		expect(files.get('AI/Summary.md')).toBe('old');
	});

	it('updates the pinned note in place on re-summarize', async () => {
		const { app, files } = makeVault();
		files.set('AI/Existing.md', '# Old summary\n');
		const writer = new SummarizeWriter(app);
		const s = session({ source: { kind: 'draft', notePath: 'AI/Existing.md' } });
		const note = await writer.writeSummaryNote('AI', 'New title', '# New summary', s);
		expect(note.path).toBe('AI/Existing.md');
		expect(files.get('AI/Existing.md')).toBe('# New summary\n');
		expect(files.size).toBe(1); // no new file was created
	});

	it('creates a new note when the pinned note was deleted', async () => {
		const { app } = makeVault();
		const writer = new SummarizeWriter(app);
		const s = session({ source: { kind: 'draft', notePath: 'AI/Gone.md' } });
		const note = await writer.writeSummaryNote('AI', 'Title', '# Body', s);
		expect(note.path).toBe('AI/Title.md');
	});

	it('writes to the vault root when no folder is chosen', async () => {
		const { app, files } = makeVault();
		const writer = new SummarizeWriter(app);
		const s = session();
		const note = await writer.writeSummaryNote('', 'Root note', '# Body', s);
		expect(note.path).toBe('Root note.md');
		expect(files.get('Root note.md')).toBe('# Body\n');
	});
});
