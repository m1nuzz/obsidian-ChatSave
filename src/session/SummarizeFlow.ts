import { Notice } from 'obsidian';
import type ChatSavePlugin from '../main';
import type { ChatSession, Preset } from '../types/data-contracts';
import { summarizeToMarkdown } from '../ai/flows/summarize';
import { SummarizeWriter } from './SummarizeWriter';
import { SummaryCategoryModal } from '../ui/SummaryCategoryModal';
import { AIRequestError } from '../ai/errors';

/**
 * Workflow 1: Summarize to File. One-shot AI request → category popup
 * (manual folder OR "Auto-categorize" button) → new note in the chosen
 * folder → pin chat to the new note.
 */
export async function runSummarizeFlow(
	plugin: ChatSavePlugin,
	session: ChatSession,
	preset: Preset,
): Promise<void> {
	const raw = session.messages
		.filter((m) => m.role === 'user' || m.role === 'assistant')
		.map((m) => m.content)
		.join('\n\n');

	if (!raw.trim()) {
		new Notice('Nothing to summarize yet.');
		return;
	}

	const client = plugin.clientFor(preset);
	let summary;
	try {
		summary = await summarizeToMarkdown(
			client,
			raw,
			preset,
			undefined,
			plugin.settings.aiLanguage,
		);
	} catch (err) {
		if (err instanceof AIRequestError) {
			new Notice(`Summarize failed: ${err.message}`);
		} else {
			new Notice(`Summarize failed: ${String(err)}`);
		}
		return;
	}

	const chosen = await new SummaryCategoryModal(plugin.app, plugin, {
		content: raw,
		defaultFolder: plugin.settings.summaryFolder,
		preset,
	}).ask();
	if (chosen === null) return;
	const targetFolder = chosen.folder;
	// Remember the last folder as a convenience, but keep it only when non-empty.
	plugin.settings.summaryFolder = targetFolder || 'AI';
	await plugin.saveSettings();

	const writer = new SummarizeWriter(plugin.app);
	let note;
	try {
		note = await writer.writeSummaryNote(
			targetFolder,
			summary.title,
			summary.body,
			session,
		);
	} catch (err) {
		new Notice(`Could not write summary note: ${String(err)}`);
		return;
	}

	session.source = { kind: 'draft', notePath: note.path };
	await plugin.store.save(session);

	new Notice(`Summary saved to ${note.path}`);
}
