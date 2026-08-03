import type { ChatMessage, ChatSession, Preset } from '../types/data-contracts';

export interface PromptMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

/**
 * Build the message list sent to the model from a session and the active
 * preset. The system prompt is taken from the preset when the message was
 * sent (per-message `presetId`), falling back to the global setting.
 */
export function buildMessages(
	session: ChatSession,
	preset: Preset | undefined,
	opts: {
		maxHistoryMessages: number;
		defaultSystemPrompt: string;
		/** Optional attached-note / @mention file contents the AI can edit. */
		attachments?: { path: string; content: string }[];
	},
): PromptMessage[] {
	const messages: PromptMessage[] = [];
	const systemPrompt =
		preset?.systemPrompt?.trim() || opts.defaultSystemPrompt || undefined;
	if (systemPrompt) {
		messages.push({ role: 'system', content: systemPrompt });
	}

	if (opts.attachments && opts.attachments.length > 0) {
		const context = opts.attachments
			.map(
				(att) =>
					`--- ${att.path} ---\n${att.content.slice(0, 20000)}`,
			)
			.join('\n\n');
		messages.push({
			role: 'user',
			content: `Attached files you may reference or edit:\n\n${context}`,
		});
	}

	// Last N user/assistant messages (skip system/tool roles for context).
	const history = session.messages
		.filter((m) => m.role === 'user' || m.role === 'assistant')
		.slice(-opts.maxHistoryMessages);

	for (const msg of history) {
		if (!msg.content.trim()) continue;
		messages.push({
			role: msg.role === 'user' ? 'user' : 'assistant',
			content: msg.content,
		});
	}
	return messages;
}

/** System prompt that forces the Aider/Cline search/replace output format. */
export function buildPatchPrompt(
	noteText: string,
	instruction: string,
	preset: Preset | undefined,
	language?: string,
): PromptMessage[] {
	const languageHint =
		language && language.toLowerCase() !== 'auto'
			? `\nWrite the replacement text in ${language}.`
			: '';
	const system: PromptMessage = {
		role: 'system',
		content:
			'You are a precise editor. Apply the user\'s instruction to the provided note. ' +
			'Use ONLY `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE` blocks. ' +
			'Each SEARCH block must contain the exact text to find in the note, and ' +
			'each REPLACE block the replacement. Do not explain. Do not output anything ' +
			'outside the blocks.' + languageHint,
	};
	const user: PromptMessage = {
		role: 'user',
		content: `Instruction: ${instruction}\n\n--- Note content ---\n${noteText}`,
	};
	if (preset?.systemPrompt?.trim()) {
		return [{ role: 'system', content: preset.systemPrompt.trim() }, system, user];
	}
	return [system, user];
}

/** System prompt that forces `Title: <one line>\n\n---\n\n<markdown>` output. */
export function buildSummaryPrompt(
	raw: string,
	language?: string,
): PromptMessage[] {
	const system: PromptMessage = {
		role: 'system',
		content:
			'You summarize notes. Output ONLY in this exact format:\n' +
			'Title: <one line title>\n\n---\n\n<cleaned-up markdown body>\n' +
			'No other text before or after.' +
			(language && language.toLowerCase() !== 'auto'
				? `\nWrite the title and body in ${language}.`
				: ''),
	};
	const user: PromptMessage = {
		role: 'user',
		content: raw,
	};
	return [system, user];
}

/** System prompt for cursor continuation. */
export function buildContinuationPrompt(
	contextAbove: string,
	instruction: string,
	language?: string,
): PromptMessage[] {
	const languageHint =
		language && language.toLowerCase() !== 'auto'
			? `\nWrite the continuation in ${language}.`
			: '';
	const system: PromptMessage = {
		role: 'system',
		content:
			'You continue writing from the user\'s cursor. Reproduce the context given, ' +
			'then continue the text naturally. Output ONLY the text to insert — no ' +
			'explanations, no code fences.' + languageHint,
	};
	const user: PromptMessage = {
		role: 'user',
		content: `Instruction: ${instruction}\n\n--- Context above cursor ---\n${contextAbove}`,
	};
	return [system, user];
}

/** System prompt that asks the model to pick a single, short folder/category
 * name (e.g. `Projects/Research`) for the given content. The response is
 * parsed by `parseCategoryResponse` in the categorize flow.
 */
export function buildCategorizePrompt(
	content: string,
	language?: string,
): PromptMessage[] {
	const system: PromptMessage = {
		role: 'system',
		content:
			'You choose a folder/category for a note in an Obsidian vault. Output ONLY one ' +
			'short category folder path (slash-separated, e.g. `Projects/Research` or ' +
			'`Inbox`). Do not use quotes, a leading slash, or any extra text.' +
			(language && language.toLowerCase() !== 'auto'
				? `\nWrite the folder name in ${language}.`
				: ''),
	};
	const user: PromptMessage = {
		role: 'user',
		content,
	};
	return [system, user];
}

/** Extract a per-message preset id used at send time (T08 contract). */
export function presetIdForMessage(msg: ChatMessage): string | undefined {
	return msg.presetId;
}
