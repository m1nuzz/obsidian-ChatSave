import { describe, expect, it } from 'vitest';
import {
	buildContinuationPrompt,
	buildMessages,
	buildPatchPrompt,
	buildSummaryPrompt,
} from './prompts';
import type { ChatSession } from '../types/data-contracts';

function msg(role: 'user' | 'assistant' | 'system', content: string) {
	return {
		id: `m-${Math.random()}`,
		role,
		content,
		timestamp: '2026-01-01T00:00:00.000Z',
	};
}

function session(messages: ChatSession['messages']): ChatSession {
	return {
		schemaVersion: 1,
		id: 's1',
		type: 'chatsave-session',
		title: 'T',
		source: { kind: 'none' },
		created: '2026-01-01T00:00:00.000Z',
		updated: '2026-01-01T00:00:00.000Z',
		model: 'm',
		messages,
		archived: false,
	};
}

describe('buildMessages', () => {
	const opts = { maxHistoryMessages: 2, defaultSystemPrompt: 'Be helpful.' };

	it('prepends the default system prompt when the preset has none', () => {
		const messages = buildMessages(session([]), undefined, opts);
		expect(messages[0]).toEqual({ role: 'system', content: 'Be helpful.' });
	});

	it('uses the preset system prompt when present', () => {
		const messages = buildMessages(session([]), {
			id: 'p1',
			name: 'p',
			baseUrl: 'https://x',
			apiKey: '',
			model: 'm',
			systemPrompt: 'Custom prompt',
		}, opts);
		expect(messages[0]?.content).toBe('Custom prompt');
	});

	it('sends only the last N user/assistant messages', () => {
		const history = [
			msg('user', 'one'),
			msg('assistant', 'two'),
			msg('user', 'three'),
			msg('assistant', 'four'),
			msg('user', 'five'),
		];
		const messages = buildMessages(session(history), undefined, {
			maxHistoryMessages: 2,
			defaultSystemPrompt: '',
		});
		const roles = messages.map((m) => m.role);
		expect(roles).toEqual(['assistant', 'user']);
		expect(messages[0]?.content).toBe('four');
		expect(messages[1]?.content).toBe('five');
	});

	it('drops empty messages', () => {
		const messages = buildMessages(
			session([msg('user', ''), msg('assistant', 'ok')]),
			undefined,
			{ maxHistoryMessages: 10, defaultSystemPrompt: '' },
		);
		expect(messages).toEqual([{ role: 'assistant', content: 'ok' }]);
	});

	it('injects attached files as a leading user message', () => {
		const messages = buildMessages(session([msg('user', 'hello')]), undefined, {
			maxHistoryMessages: 10,
			defaultSystemPrompt: '',
			attachments: [
				{ path: 'notes/todo.md', content: 'buy milk' },
				{ path: 'ideas.md', content: 'an idea' },
			],
		});
		expect(messages[0]?.role).toBe('user');
		expect(messages[0]?.content).toContain('notes/todo.md');
		expect(messages[0]?.content).toContain('buy milk');
		expect(messages[0]?.content).toContain('ideas.md');
		expect(messages[1]?.content).toBe('hello');
	});

	it('omits the attachment message when there are no attachments', () => {
		const messages = buildMessages(session([msg('user', 'hello')]), undefined, {
			maxHistoryMessages: 10,
			defaultSystemPrompt: '',
		});
		expect(messages).toHaveLength(1);
		expect(messages[0]?.content).toBe('hello');
	});
});

describe('buildPatchPrompt', () => {
	it('forces the SEARCH/REPLACE format', () => {
		const messages = buildPatchPrompt('note text', 'fix it', undefined);
		expect(messages[0]?.role).toBe('system');
		expect(messages[0]?.content).toContain('<<<<<<< SEARCH');
		expect(messages[1]?.content).toContain('note text');
		expect(messages[1]?.content).toContain('fix it');
	});

	it('prepends a preset system prompt when configured', () => {
		const messages = buildPatchPrompt('t', 'i', {
			id: 'p1',
			name: 'p',
			baseUrl: 'https://x',
			apiKey: '',
			model: 'm',
			systemPrompt: 'My prompt',
		});
		expect(messages).toHaveLength(3);
		expect(messages[0]?.content).toBe('My prompt');
	});
});

describe('buildSummaryPrompt', () => {
	it('demands the Title + markdown format', () => {
		const messages = buildSummaryPrompt('raw body');
		expect(messages[0]?.content).toContain('Title:');
		expect(messages[1]).toEqual({ role: 'user', content: 'raw body' });
	});

	it('adds a language hint when one is provided', () => {
		const messages = buildSummaryPrompt('raw body', 'Russian');
		expect(messages[0]?.content).toContain('in Russian');
	});

	it('omits the language hint for "auto"', () => {
		const messages = buildSummaryPrompt('raw body', 'auto');
		expect(messages[0]?.content).not.toContain('in auto');
	});
});

describe('buildContinuationPrompt', () => {
	it('passes context above the cursor', () => {
		const messages = buildContinuationPrompt('context...', 'continue');
		expect(messages[1]?.content).toContain('context...');
		expect(messages[1]?.content).toContain('continue');
	});

	it('adds a language hint when one is provided', () => {
		const messages = buildContinuationPrompt('ctx', 'go on', 'French');
		expect(messages[0]?.content).toContain('in French');
	});
});
