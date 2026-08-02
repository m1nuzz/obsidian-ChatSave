import type { Preset } from '../../types/data-contracts';
import { AIRequestError } from '../errors';
import { buildCategorizePrompt } from '../prompts';
import type { AIClient } from '../AIClient';

/** Parses a model reply into a safe relative folder path, or `null`. */
export function parseCategoryResponse(raw: string): string | null {
	const line = raw.trim().split('\n')[0]?.trim() ?? '';
	if (!line) return null;

	// Strip surrounding quotes, backticks, bullets and the leading `Folder: ` label.
	let folder = line.replace(/^["'`\-*\s]+/, '').replace(/["'`\s]+$/, '');
	folder = folder.replace(/^[Ff]older:\s*/i, '');
	folder = folder.replace(/^["'`\s]+/, '').replace(/["'`\s]+$/, '');
	folder = folder.trim();

	// Reject anything that could escape the vault (absolute paths / traversal).
	if (folder.startsWith('/') || folder.includes('..')) return null;
	if (folder.startsWith('\\') || /^[A-Za-z]:/.test(folder)) return null;

	return folder || null;
}

/** One-shot AI request producing a suggested category folder path. */
export async function categorizeToFolder(
	client: AIClient,
	content: string,
	preset: Preset,
	signal?: AbortSignal,
	language?: string,
): Promise<string> {
	const messages = buildCategorizePrompt(content, language);
	let completion;
	try {
		completion = await client.chat({
			model: preset.model,
			messages,
			presetId: preset.id,
			signal,
		});
	} catch (err) {
		if (err instanceof AIRequestError) throw err;
		throw new AIRequestError(`Categorize request failed: ${String(err)}`, { cause: err });
	}

	const folder = parseCategoryResponse(completion.content);
	if (!folder) {
		throw new AIRequestError(
			'Model response missing a usable category folder',
			{ body: completion.content },
		);
	}
	return folder;
}
