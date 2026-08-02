import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, mergeSettings, detectProvider } from './settings';

describe('mergeSettings', () => {
	it('returns defaults when nothing is loaded', () => {
		const merged = mergeSettings(undefined);
		expect(merged).toEqual(DEFAULT_SETTINGS);
	});

	it('deep-clones defaults so callers cannot mutate them', () => {
		const a = mergeSettings(undefined);
		const b = mergeSettings(undefined);
		a.sessionFolder = 'changed';
		expect(b.sessionFolder).toBe('chatsave');
	});

	it('overlays loaded values on defaults', () => {
		const merged = mergeSettings({ sessionFolder: 'ai-chat' });
		expect(merged.sessionFolder).toBe('ai-chat');
		expect(merged.maxHistoryMessages).toBe(DEFAULT_SETTINGS.maxHistoryMessages);
	});

	it('filters invalid presets and keeps valid ones', () => {
		const merged = mergeSettings({
			presets: [
				{ id: 'good', name: 'G', baseUrl: 'https://x', apiKey: '', model: 'm' },
				null,
				{ id: 42 },
			] as never,
		});
		expect(merged.presets).toHaveLength(1);
		expect(merged.presets[0]?.id).toBe('good');
	});

	it('keeps default presets when loaded presets are missing', () => {
		const merged = mergeSettings({ presets: undefined });
		expect(merged.presets).toEqual(DEFAULT_SETTINGS.presets);
	});
});

describe('detectProvider', () => {
	it('detects OpenAI, Gemini and Claude base URLs', () => {
		expect(detectProvider('https://api.openai.com/v1')).toBe('openai');
		expect(
			detectProvider('https://generativelanguage.googleapis.com/v1beta/openai'),
		).toBe('gemini');
		expect(detectProvider('https://api.anthropic.com/v1')).toBe('claude');
	});

	it('falls back to custom for unknown URLs', () => {
		expect(detectProvider('https://my-proxy.example.com/v1')).toBe('custom');
		expect(detectProvider('')).toBe('custom');
	});
});
