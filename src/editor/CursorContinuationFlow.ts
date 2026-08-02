import { Notice, type Editor, type EditorPosition } from 'obsidian';
import type ChatSavePlugin from '../main';
import { buildContinuationPrompt } from '../ai/prompts';
import { PATCH_ORIGIN } from '../patch/Patcher';

export const MAX_CONTEXT_CHARS = 2000;

/**
 * Extract "context above cursor": the current block (from the previous blank
 * line) up to the start of the cursor's line. The current line is excluded —
 * it is what the model is asked to continue. Capped at MAX_CONTEXT_CHARS.
 */
export function buildContextAbove(
	text: string,
	cursorOffset: number,
	maxChars = MAX_CONTEXT_CHARS,
): string {
	if (cursorOffset <= 0) return '';
	const before = text.slice(0, cursorOffset);

	// Start of the line containing the cursor.
	const lineStart = before.lastIndexOf('\n') + 1;

	// Walk back from the current line start to the previous blank line.
	let blockStart = lineStart;
	let searchFrom = lineStart;
	for (;;) {
		const prevNl = text.lastIndexOf('\n', searchFrom - 1);
		if (prevNl === -1) {
			blockStart = 0;
			break;
		}
		const prevLineStart = text.lastIndexOf('\n', prevNl - 1) + 1;
		const prevLine = text.slice(prevLineStart, prevNl);
		if (prevLine.trim().length === 0) {
			blockStart = searchFrom;
			break;
		}
		searchFrom = prevLineStart;
		if (searchFrom <= 0) {
			blockStart = 0;
			break;
		}
	}

	// Strictly above the cursor's line, minus its trailing line break.
	let block = text.slice(blockStart, lineStart).replace(/\n$/, '');
	if (block.length > maxChars) {
		block = block.slice(-maxChars);
	}
	return block;
}

/** Workflow 4: insert AI continuation text at the cursor (single insert, single undo). */
export async function runContinuation(
	plugin: ChatSavePlugin,
	editor: Editor,
	cursorOffset: number,
	instruction: string,
): Promise<void> {
	const preset = plugin.getActivePreset();
	if (!preset) {
		new Notice('Add a preset in ChatSave settings first.');
		return;
	}

	const fullText = editor.getValue();
	const context = buildContextAbove(fullText, cursorOffset);
	const messages = buildContinuationPrompt(
		context,
		instruction,
		plugin.settings.aiLanguage,
	);

	const client = plugin.clientFor(preset);
	let responseText: string;
	try {
		const reply = await client.chat({
			model: preset.model,
			messages,
			presetId: preset.id,
		});
		responseText = reply.content.trim();
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		new Notice(`AI error: ${message}`);
		return;
	}

	if (!responseText) return;

	const pos: EditorPosition = plugin.offsetToPos(editor, cursorOffset);
	editor.replaceRange(responseText, pos, pos, PATCH_ORIGIN);
	new Notice('Inserted. Press Ctrl+Z to undo.');
}
