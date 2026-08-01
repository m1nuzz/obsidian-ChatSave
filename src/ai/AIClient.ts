import { AIRequestError } from './errors';
import { chatMessageFromCompletion } from './types';
import { parseSSE } from './sse';
import type {
	ChatCompletionRequest,
	ChatCompletionResponse,
	ModelInfo,
} from './types';
import type { ChatMessage } from '../types/data-contracts';

export interface AIClientOptions {
	baseUrl: string;
	apiKey: string;
}

export interface ChatOptions {
	model: string;
	messages: { role: string; content: string }[];
	temperature?: number;
	maxTokens?: number;
	presetId?: string;
	stream?: boolean;
	signal?: AbortSignal;
	/** Called for each streamed delta when `stream` is true. */
	onDelta?: (delta: string) => void;
	/** Called once the model id is known from a streaming response. */
	onModel?: (model: string) => void;
}

/**
 * Thin OpenAI-compatible REST client. Base URL is expected to already include
 * the API version prefix, e.g. `https://api.openai.com/v1`.
 */
export class AIClient {
	private baseUrl: string;
	private apiKey: string;

	constructor(opts: AIClientOptions) {
		this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
		this.apiKey = opts.apiKey;
	}

	getConfig(): AIClientOptions {
		return { baseUrl: this.baseUrl, apiKey: this.apiKey };
	}

	async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
		const res = await this.request(`/models`, { method: 'GET', signal });
		const body = (await res.json()) as { data?: { id: string; created?: number; owned_by?: string }[] };
		const models = Array.isArray(body.data) ? body.data : [];
		return models.map((m) => ({
			id: m.id,
			created: m.created,
			ownedBy: m.owned_by,
		}));
	}

	async chat(opts: ChatOptions): Promise<ChatMessage> {
		const payload = this.buildPayload(opts, false);
		const res = await this.request('/chat/completions', {
			method: 'POST',
			body: JSON.stringify(payload),
			signal: opts.signal,
		});
		const completion = (await res.json()) as ChatCompletionResponse;
		return chatMessageFromCompletion(completion, {
			model: opts.model,
			presetId: opts.presetId,
		});
	}

	async chatStream(opts: ChatOptions): Promise<ChatMessage> {
		const payload = this.buildPayload(opts, true);
		const res = await this.request('/chat/completions', {
			method: 'POST',
			body: JSON.stringify(payload),
			signal: opts.signal,
		});
		if (!res.body) {
			throw new AIRequestError('Response has no body stream');
		}

		const reader = res.body.getReader();
		let content = '';
		let model = opts.model;

		try {
			for await (const chunk of parseSSE(reader)) {
				if (chunk.data === '[DONE]') break;
				const json = JSON.parse(chunk.data) as {
					model?: string;
					choices?: {
						delta?: { content?: string | null };
						finish_reason?: string | null;
					}[];
				};
				if (json.model) {
					model = json.model;
					opts.onModel?.(model);
				}
				const delta = json.choices?.[0]?.delta?.content;
				if (delta) {
					content += delta;
					opts.onDelta?.(delta);
				}
			}
		} catch (err) {
			if (opts.signal?.aborted) {
				// Abort is a normal user action: return what we have.
				return this.partialMessage(content, opts, model);
			}
			if (err instanceof SyntaxError) {
				throw new AIRequestError('Stream contained malformed JSON', { cause: err });
			}
			throw err;
		}

		return this.partialMessage(content, opts, model);
	}

	private partialMessage(content: string, opts: ChatOptions, model: string): ChatMessage {
		return {
			id: crypto.randomUUID(),
			role: 'assistant',
			content,
			timestamp: new Date().toISOString(),
			model,
			presetId: opts.presetId,
		};
	}

	private buildPayload(opts: ChatOptions, stream: boolean): ChatCompletionRequest {
		return {
			model: opts.model,
			messages: opts.messages,
			...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
			...(opts.maxTokens !== undefined ? { max_tokens: opts.maxTokens } : {}),
			stream,
		};
	}

	private async request(
		path: string,
		init: RequestInit,
	): Promise<Response> {
		let res: Response;
		try {
			res = await fetch(`${this.baseUrl}${path}`, {
				...init,
				headers: {
					'Content-Type': 'application/json',
					...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
					...(init.headers ?? {}),
				},
			});
		} catch (err) {
			const cause = err instanceof Error ? err : new Error(String(err));
			throw new AIRequestError(`Network error: ${cause.message}`, { cause });
		}

		if (!res.ok) {
			let body: unknown;
			try {
				body = await res.json();
			} catch {
				body = await res.text().catch(() => undefined);
			}
			throw new AIRequestError(
				`API request failed with status ${res.status}`,
				{ status: res.status, body },
			);
		}
		return res;
	}
}
