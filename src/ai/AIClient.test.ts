import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIClient } from './AIClient';

/** Wrap raw SSE text into a Response with a readable body stream. */
function sseResponse(text: string, init?: { status?: number }): Response {
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(text));
			controller.close();
		},
	});
	return new Response(stream, {
		status: init?.status ?? 200,
		headers: { 'Content-Type': 'text/event-stream' },
	});
}

function jsonResponse(body: unknown, init?: { status?: number }): Response {
	return new Response(JSON.stringify(body), {
		status: init?.status ?? 200,
		headers: { 'Content-Type': 'application/json' },
	});
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('AIClient', () => {
	it('listModels maps /models payload to ModelInfo', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			jsonResponse({
				data: [
					{ id: 'gpt-4o-mini', created: 123, owned_by: 'openai' },
					{ id: 'gpt-4o', created: 456 },
				],
			}),
		);
		vi.stubGlobal('fetch', fetchMock);

		const client = new AIClient({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-test' });
		const models = await client.listModels();
		expect(models).toEqual([
			{ id: 'gpt-4o-mini', created: 123, ownedBy: 'openai' },
			{ id: 'gpt-4o', created: 456, ownedBy: undefined },
		]);

		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://api.openai.com/v1/models');
		const headers = new Headers(init.headers);
		expect(headers.get('Authorization')).toBe('Bearer sk-test');
	});

	it('listModels tolerates a missing data array', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({})));
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		await expect(client.listModels()).resolves.toEqual([]);
	});

	it('chat sends a POST and maps the completion', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(
				jsonResponse({
					model: 'gpt-4o-mini',
					choices: [{ message: { role: 'assistant', content: 'Hi!' } }],
					usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
				}),
			),
		);
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		const msg = await client.chat({
			model: 'gpt-4o-mini',
			messages: [{ role: 'user', content: 'hello' }],
			presetId: 'p1',
		});
		expect(msg.role).toBe('assistant');
		expect(msg.content).toBe('Hi!');
		expect(msg.presetId).toBe('p1');
		expect(msg.model).toBe('gpt-4o-mini');
		expect(msg.usage?.total).toBe(7);
	});

	it('chatStream accumulates deltas and stops at [DONE]', async () => {
		const text = [
			'data: {"model":"gpt-4o-mini","choices":[{"delta":{"content":"Hel"}}]}\n\n',
			'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
			'data: [DONE]\n\n',
		].join('');
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(sseResponse(text)));
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		const deltas: string[] = [];
		const models: string[] = [];
		const msg = await client.chatStream({
			model: 'fallback',
			messages: [],
			onDelta: (d) => deltas.push(d),
			onModel: (m) => models.push(m),
		});
		expect(deltas).toEqual(['Hel', 'lo']);
		expect(models).toEqual(['gpt-4o-mini']);
		expect(msg.content).toBe('Hello');
		expect(msg.model).toBe('gpt-4o-mini');
	});

	it('chatStream uses the fallback model when the stream omits it', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(sseResponse('data: [DONE]\n\n')),
		);
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		const msg = await client.chatStream({ model: 'm1', messages: [] });
		expect(msg.model).toBe('m1');
		expect(msg.content).toBe('');
	});

	it('chatStream throws AIRequestError on malformed JSON', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(sseResponse('data: {not json}\n\n')),
		);
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		await expect(client.chatStream({ model: 'm1', messages: [] })).rejects.toThrow(
			'Stream contained malformed JSON',
		);
	});

	it('surfaces HTTP errors with status', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn().mockResolvedValue(jsonResponse({ error: 'bad' }, { status: 401 })),
		);
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		await expect(client.chat({ model: 'm1', messages: [] })).rejects.toThrow(
			'API request failed with status 401',
		);
	});

	it('wraps network failures as AIRequestError', async () => {
		vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		await expect(client.chat({ model: 'm1', messages: [] })).rejects.toThrow(
			'Network error: fetch failed',
		);
	});

	it('normalizes a trailing slash on baseUrl', () => {
		const client = new AIClient({ baseUrl: 'https://x.test/v1/', apiKey: '' });
		expect(client.getConfig().baseUrl).toBe('https://x.test/v1');
	});

	it('throws AIRequestError when the stream has no body', async () => {
		vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
		const client = new AIClient({ baseUrl: 'https://x.test/v1', apiKey: '' });
		await expect(client.chatStream({ model: 'm1', messages: [] })).rejects.toThrow(
			'Response has no body stream',
		);
	});
});
