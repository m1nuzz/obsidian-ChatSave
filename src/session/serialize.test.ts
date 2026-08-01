import { describe, expect, it } from 'vitest';
import {
	buildFrontmatter,
	buildHistoryCallouts,
	deserializeSession,
	parseDataBlock,
	parseFrontmatter,
	serializeSession,
	sourceFromFrontmatter,
	sourceToFrontmatter,
} from './serialize';
import type { ChatSession } from '../types/data-contracts';

function makeSession(overrides: Partial<ChatSession> = {}): ChatSession {
	return {
		schemaVersion: 1,
		id: 's1',
		type: 'chatsave-session',
		title: 'My chat',
		source: { kind: 'none' },
		created: '2026-01-01T00:00:00.000Z',
		updated: '2026-01-01T00:00:00.000Z',
		model: 'gpt-4o-mini',
		presetId: 'p1',
		messages: [],
		archived: false,
		...overrides,
	};
}

describe('parseFrontmatter', () => {
	it('collects owned keys and preserves extra blocks verbatim', () => {
		const raw = [
			'type: chatsave-session',
			'id: s1',
			'tags: [ai, important]',
			'  - nested line',
			'title: "My chat"',
			'',
		].join('\n');
		const { owned, extraBlocks } = parseFrontmatter(raw);
		expect(owned['id']).toBe('s1');
		expect(owned['title']).toBe('My chat');
		expect(extraBlocks).toEqual(['tags: [ai, important]\n  - nested line']);
	});

	it('handles missing frontmatter', () => {
		const { owned, extraBlocks } = parseFrontmatter('');
		expect(owned).toEqual({});
		expect(extraBlocks).toEqual([]);
	});
});

describe('sourceToFrontmatter / sourceFromFrontmatter', () => {
	it('round-trips a draft note link', () => {
		expect(sourceToFrontmatter({ kind: 'draft', notePath: 'Notes/Foo' })).toBe(
			'[[Notes/Foo]]',
		);
		expect(sourceFromFrontmatter('[[Notes/Foo]]')).toEqual({
			kind: 'draft',
			notePath: 'Notes/Foo',
		});
	});

	it('maps none to empty', () => {
		expect(sourceToFrontmatter({ kind: 'none' })).toBe('none');
		expect(sourceFromFrontmatter('none')).toEqual({ kind: 'none' });
		expect(sourceFromFrontmatter(undefined)).toEqual({ kind: 'none' });
	});
});

describe('buildFrontmatter', () => {
	it('writes owned keys in a stable order plus extra blocks', () => {
		const fm = buildFrontmatter(makeSession(), ['tags: [x]']);
		expect(fm.startsWith('---\ntype: chatsave-session\n')).toBe(true);
		expect(fm).toContain('id: s1');
		expect(fm).toContain('title: My chat');
		expect(fm).toContain('tags: [x]');
		expect(fm.endsWith('---')).toBe(true);
	});

	it('quotes a title that needs escaping', () => {
		const fm = buildFrontmatter(makeSession({ title: 'He said "hi"' }));
		expect(fm).toContain('title: "He said \\"hi\\""');
	});
});

describe('buildDataBlock / parseDataBlock', () => {
	it('round-trips messages', () => {
		const messages = [
			{
				id: 'm1',
				role: 'user',
				content: 'hello',
				timestamp: '2026-01-01T00:00:00.000Z',
			},
		];
		const block = `\`\`\`chatsave-data\n${JSON.stringify({ messages }, null, '\t')}\n\`\`\``;
		const raw = block
			.split('\n')
			.slice(1, -1)
			.join('\n');
		expect(parseDataBlock(raw)).toEqual(messages);
	});

	it('throws on an invalid data block', () => {
		expect(() => parseDataBlock('not json')).toThrow(
			'chatsave-data block is not valid JSON',
		);
	});

	it('throws when messages is not an array', () => {
		expect(() => parseDataBlock('{"foo": 1}')).toThrow(
			'missing "messages" array',
		);
	});
});

describe('buildHistoryCallouts', () => {
	it('returns a bare heading for an empty history', () => {
		expect(buildHistoryCallouts([])).toBe('## History');
	});

	it('wraps messages in callouts with the right roles', () => {
		const out = buildHistoryCallouts([
			{
				id: 'm1',
				role: 'user',
				content: 'first line\nsecond line',
				timestamp: '2026-01-01T00:00:00.000Z',
			},
		]);
		expect(out).toContain('> [!chatsave-user] first line');
		expect(out).toContain('> second line');
	});
});

describe('serializeSession / deserializeSession', () => {
	it('round-trips a full session', () => {
		const session = makeSession({
			messages: [
				{
					id: 'm1',
					role: 'user',
					content: 'hi',
					timestamp: '2026-01-01T00:00:00.000Z',
				},
			],
		});
		const raw = serializeSession(session, ['tags: [note]']);
		const { session: parsed, extraFrontmatterBlocks } =
			deserializeSession(raw, 'fallback');
		expect(parsed.id).toBe('s1');
		expect(parsed.title).toBe('My chat');
		expect(parsed.messages).toEqual(session.messages);
		expect(parsed.presetId).toBe('p1');
		expect(extraFrontmatterBlocks).toEqual(['tags: [note]']);
	});

	it('uses the fallback id when the file has no id', () => {
		const raw = '---\ntype: chatsave-session\n---\n\nbody\n';
		const { session } = deserializeSession(raw, 'fallback-id');
		expect(session.id).toBe('fallback-id');
		expect(session.messages).toEqual([]);
	});

	it('throws on an unterminated data codeblock', () => {
		const raw = '---\nid: s1\n---\n\n```chatsave-data\n{"messages": []}\n';
		expect(() => deserializeSession(raw, 'f')).toThrow(
			'Unterminated chatsave-data codeblock',
		);
	});

	it('preserves quoted values when round-tripping', () => {
		const session = makeSession({ title: 'Needs "quotes"' });
		const { session: parsed } = deserializeSession(
			serializeSession(session),
			'f',
		);
		expect(parsed.title).toBe('Needs "quotes"');
	});

	it('reads archived flag', () => {
		const { session } = deserializeSession(
			serializeSession(makeSession({ archived: true })),
			'f',
		);
		expect(session.archived).toBe(true);
	});
});
