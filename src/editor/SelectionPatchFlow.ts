import { Notice, type Editor, type MarkdownView } from 'obsidian';
import type ChatSavePlugin from '../main';
import { parsePatchResponse } from '../patch/parse';
import { buildPatchPrompt } from '../ai/prompts';
import { DiffPreviewModal } from '../patch/DiffPreviewModal';

/**
 * T10: `/ai <instruction>` on the active note. Sends the whole note + the
 * instruction, parses S/R blocks and shows the diff preview.
 */
export async function runPatchOnActiveNote(
	plugin: ChatSavePlugin,
	view: MarkdownView,
	instruction: string,
): Promise<void> {
	const preset = plugin.getActivePreset();
	if (!preset) {
		new Notice('Add a preset in ChatSave settings first.');
		return;
	}

	const editor = view.editor;
	const fullText = editor.getValue();
	const client = plugin.clientFor(preset);
	const messages = buildPatchPrompt(fullText, instruction, preset, plugin.settings.aiLanguage);

	let responseText: string;
	try {
		const reply = await client.chat({
			model: preset.model,
			messages,
			presetId: preset.id,
		});
		responseText = reply.content;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		new Notice(`AI error: ${message}`);
		return;
	}

	const parsed = parsePatchResponse(responseText);
	let blocks = parsed.blocks;
	if (blocks.length === 0 && parsed.fullReplacement) {
		blocks = [
			{ index: 1, search: '', replace: parsed.fullReplacement.replacement },
		];
	}
	if (blocks.length === 0) {
		new Notice('Model did not return a patch.');
		return;
	}

	new DiffPreviewModal(
		plugin.app,
		editor,
		blocks,
		(applied, failed) => {
			if (failed > 0) {
				new Notice(`${failed} of ${blocks.length} block(s) failed.`);
			}
			if (applied > 0) {
				new Notice(`Applied ${applied} block(s). Press Ctrl+Z to undo all.`);
			}
		},
	).open();
}

/**
 * Workflow 3: user selected text → toolbar "AI" button → inline prompt → AI
 * edits → diff preview → apply (scoped to the selection, single undo).
 */
export async function runSelectionPatch(
	plugin: ChatSavePlugin,
	editor: Editor,
	selectedText: string,
	instruction: string,
): Promise<void> {
	const preset = plugin.getActivePreset();
	if (!preset) {
		new Notice('Add a preset in ChatSave settings first.');
		return;
	}

	const fullText = editor.getValue();
	const client = plugin.clientFor(preset);
	const messages = buildPatchPrompt(fullText, instruction, preset, plugin.settings.aiLanguage);

	let responseText: string;
	try {
		const reply = await client.chat({
			model: preset.model,
			messages,
			presetId: preset.id,
		});
		responseText = reply.content;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		new Notice(`AI error: ${message}`);
		return;
	}

	const parsed = parsePatchResponse(responseText);

	let blocks = parsed.blocks;
	if (blocks.length === 0 && parsed.fullReplacement) {
		blocks = [
			{
				index: 1,
				search: selectedText,
				replace: parsed.fullReplacement.replacement,
			},
		];
	}
	if (blocks.length === 0) {
		// Fallback: replace the whole selection with the model's raw response.
		new Notice('Model did not return a patch; replacing selection directly.');
		blocks = [{ index: 1, search: selectedText, replace: responseText }];
	}

	new DiffPreviewModal(
		plugin.app,
		editor,
		blocks,
		(applied, failed) => {
			if (failed > 0) {
				new Notice(`${failed} of ${blocks.length} block(s) failed.`);
			}
			if (applied > 0) {
				new Notice(`Applied ${applied} block(s). Press Ctrl+Z to undo all.`);
			}
		},
	).open();
}
