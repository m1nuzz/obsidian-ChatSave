import type { Preset } from '../../types/data-contracts';
import { AIRequestError } from '../errors';
import { buildSummaryPrompt } from '../prompts';
import type { AIClient } from '../AIClient';

export interface SummaryResult {
	title: string;
	body: string;
}

/** Parses a model response shaped `Title: <line>\n\n---\n\n<markdown>`. */
export function parseSummaryResponse(raw: string): SummaryResult | null {
	const trimmed = raw.trim();
	const titleMatch = /^Title:\s*(.+?)\s*(?:\n|$)/i.exec(trimmed);
	if (!titleMatch) {
		return null;
	}
	const title = titleMatch[1]!.trim();
	const afterTitle = trimmed.slice(titleMatch[0].length);
	const sep = afterTitle.search(/\n-{3,}\n/);
	if (sep === -1) {
		// Tolerate a bare `---` without surrounding newlines.
		const bare = afterTitle.indexOf('---');
		const body = bare === -1 ? afterTitle.trim() : afterTitle.slice(bare + 3).trim();
		return body ? { title, body } : null;
	}
	const body = afterTitle.slice(sep).replace(/^-{3,}\n/, '').trim();
	return body ? { title, body } : null;
}

/** One-shot AI request producing a title + cleaned-up markdown. */
export async function summarizeToMarkdown(
	client: AIClient,
	raw: string,
	preset: Preset,
	signal?: AbortSignal,
	language?: string,
	onProgress?: (percent: number) => void,
): Promise<SummaryResult> {
	const messages = buildSummaryPrompt(raw, language);
	let completion;
	let received = 0;
	const estimatedTotal = Math.max(500, Math.min(8000, Math.round(raw.length * 0.4)));
	try {
		completion = await client.chatStream({
			model: preset.model,
			messages,
			presetId: preset.id,
			signal,
			onDelta: (delta) => {
				received += delta.length;
				const percent = Math.min(95, Math.round((received / estimatedTotal) * 100));
				onProgress?.(percent);
			},
		});
	} catch (err) {
		if (err instanceof AIRequestError) throw err;
		throw new AIRequestError(`Summary request failed: ${String(err)}`, { cause: err });
	}
	onProgress?.(100);

	const parsed = parseSummaryResponse(completion.content);
	if (!parsed) {
		throw new AIRequestError(
			'Model response missing the required `Title:`/`---` separator',
			{ body: completion.content },
		);
	}
	return parsed;
}
