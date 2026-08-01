import type { ChatMessage } from '../types/data-contracts';

/** Model metadata returned by `GET {baseUrl}/models`. */
export interface ModelInfo {
	id: string;
	created?: number;
	ownedBy?: string;
}

/** OpenAI-compatible request body for `/chat/completions`. */
export interface ChatCompletionRequest {
	model: string;
	messages: { role: string; content: string }[];
	temperature?: number;
	max_tokens?: number;
	stream?: boolean;
}

export interface ChatCompletionResponse {
	id?: string;
	model: string;
	choices?: { message?: { role?: string; content?: string }; finish_reason?: string }[];
	usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

/** Builds a ChatMessage from an OpenAI-style non-streamed completion. */
export function chatMessageFromCompletion(
	completion: ChatCompletionResponse,
	opts: { model: string; presetId?: string; id?: string },
): ChatMessage {
	const content = completion.choices?.[0]?.message?.content ?? '';
	const usage = completion.usage;
	return {
		id: opts.id ?? crypto.randomUUID(),
		role: 'assistant',
		content,
		timestamp: new Date().toISOString(),
		model: opts.model,
		presetId: opts.presetId,
		usage: usage
			? {
					prompt: usage.prompt_tokens,
					completion: usage.completion_tokens,
					total: usage.total_tokens,
				}
			: undefined,
	};
}
