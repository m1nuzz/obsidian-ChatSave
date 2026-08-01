import { describe, expect, it } from 'vitest';
import { parseCategoryResponse, categorizeToFolder } from './categorize';
import { buildCategorizePrompt } from '../prompts';
import type { Preset } from '../../types/data-contracts';

function preset(): Preset {
	return {
		id: 'p1',
		name: 'Test',
		baseUrl: 'https://example.com/v1',
		apiKey: 'k',
		model: 'gpt-4o-mini',
	};
}

describe('parseCategoryResponse', () => {
	it('returns a plain folder', () => {
		expect(parseCategoryResponse('Projects/Research')).toBe('Projects/Research');
	});

	it('strips quotes, backticks and labels', () => {
		expect(parseCategoryResponse('Folder: `Inbox`')).toBe('Inbox');
		expect(parseCategoryResponse('"Notes/Deep"')).toBe('Notes/Deep');
	});

	it('uses only the first line', () => {
		expect(parseCategoryResponse('Projects/Research\nexplanation here')).toBe(
			'Projects/Research',
		);
	});

	it('rejects absolute paths and traversal', () => {
		expect(parseCategoryResponse('/etc')).toBeNull();
		expect(parseCategoryResponse('../../secret')).toBeNull();
		expect(parseCategoryResponse('C:\\Windows')).toBeNull();
	});

	it('returns null for empty input', () => {
		expect(parseCategoryResponse('   ')).toBeNull();
		expect(parseCategoryResponse('')).toBeNull();
	});
});

describe('categorizeToFolder', () => {
	it('returns the parsed folder from the model', async () => {
		const client = {
			chat: async () => ({
				id: 'x',
				role: 'assistant',
				content: 'Projects/AI',
				timestamp: new Date().toISOString(),
			}),
		} as never;
		const result = await categorizeToFolder(client, 'some content', preset());
		expect(result).toBe('Projects/AI');
	});

	it('throws when the model reply is unusable', async () => {
		const client = {
			chat: async () => ({
				id: 'x',
				role: 'assistant',
				content: '/absolute/path',
				timestamp: new Date().toISOString(),
			}),
		} as never;
		await expect(categorizeToFolder(client, 'content', preset())).rejects.toThrow(
			'missing a usable category folder',
		);
	});

	it('builds a system prompt requesting only a folder path', () => {
		const messages = buildCategorizePrompt('meeting notes');
		expect(messages[0]?.role).toBe('system');
		expect(messages[1]).toEqual({ role: 'user', content: 'meeting notes' });
	});
});
