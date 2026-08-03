import { Notice } from 'obsidian';
import type ChatSavePlugin from '../main';
import type { ChatSession, Preset } from '../types/data-contracts';
import { summarizeToMarkdown } from '../ai/flows/summarize';
import { SummarizeWriter } from './SummarizeWriter';
import { SummaryCategoryModal } from '../ui/SummaryCategoryModal';
import { AIRequestError } from '../ai/errors';
import { ProgressBar } from '../ui/ProgressBar';

async function runSummaryRequest(
	plugin: ChatSavePlugin,
	session: ChatSession,
	preset: Preset,
	onProgress?: (percent: number) => void,
) {
	const raw = session.messages
		.filter((m) => m.role === 'user' || m.role === 'assistant')
		.map((m) => m.content)
		.join('\n\n');

	if (!raw.trim()) {
		new Notice('Nothing to summarize yet.');
		return { ok: false as const };
	}

	const client = plugin.clientFor(preset);
	try {
		const summary = await summarizeToMarkdown(
			client,
			raw,
			preset,
			undefined,
			plugin.settings.aiLanguage,
			onProgress,
		);
		return { ok: true as const, summary, raw };
	} catch (err) {
		if (err instanceof AIRequestError) {
			new Notice(`Summarize failed: ${err.message}`);
		} else {
			new Notice(`Summarize failed: ${String(err)}`);
		}
		return { ok: false as const };
	}
}

/**
 * Workflow 1: Summarize to File. One-shot AI request → category popup
 * (manual folder OR "Auto-categorize" button) → new note in the chosen
 * folder → pin chat to the new note. Shows a thin progress bar at the bottom
 * while the model streams the summary.
 */
export async function runSummarizeFlow(
	plugin: ChatSavePlugin,
	session: ChatSession,
	preset: Preset,
): Promise<void> {
	const bar = new ProgressBar();
	bar.setText('Summarizing…');
	const result = await runSummaryRequest(plugin, session, preset, (p) =>
		bar.setProgress(p),
	);
	if (!result.ok) {
		bar.remove();
		return;
	}
	bar.setText('Picking folder…');
	bar.setProgress(100);

	const { summary, raw } = result;
	const chosen = await new SummaryCategoryModal(plugin.app, plugin, {
		content: raw,
		defaultFolder: plugin.settings.summaryFolder,
		preset,
	}).ask();
	bar.remove();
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

/**
 * Summarize to Clipboard: runs the same summary request but copies the result
 * to the clipboard instead of creating a file.
 */
export async function runSummarizeToClipboard(
	plugin: ChatSavePlugin,
	session: ChatSession,
	preset: Preset,
): Promise<void> {
	const bar = new ProgressBar();
	bar.setText('Summarizing…');
	const result = await runSummaryRequest(plugin, session, preset, (p) =>
		bar.setProgress(p),
	);
	bar.remove();
	if (!result.ok) return;

	const { summary } = result;
	const text = `# ${summary.title}\n\n${summary.body}`;
	try {
		await navigator.clipboard.writeText(text);
		new Notice('Summary copied to clipboard');
	} catch (err) {
		new Notice(`Could not copy summary: ${String(err)}`);
	}
}
