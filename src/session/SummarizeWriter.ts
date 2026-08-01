import { type App, TFile } from 'obsidian';
import type { ChatSession } from '../types/data-contracts';
import { sanitizeTitle } from './SessionStore';
import { SourceLink } from './SourceLink';

/**
 * Writes an AI-summarized note into the target folder and pins the chat to it
 * via `processFrontMatter`. Creates the folder if it doesn't exist.
 */
export class SummarizeWriter {
	private app: App;

	constructor(app: App) {
		this.app = app;
	}

	async writeSummaryNote(
		targetFolder: string,
		title: string,
		body: string,
		session: ChatSession,
	): Promise<TFile> {
		// Re-summarize: if the chat is already pinned to a note, update that
		// file in place instead of creating a new one.
		if (session.source.kind !== 'none' && session.source.notePath) {
			const existing = this.app.vault.getAbstractFileByPath(session.source.notePath);
			if (existing instanceof TFile) {
				await this.app.vault.modify(existing, body.trim() + '\n');
				return existing;
			}
		}

		if (targetFolder) {
			await this.ensureFolder(targetFolder);
		}

		const safeName = sanitizeTitle(title);
		const prefix = targetFolder ? `${targetFolder}/` : '';
		let path = `${prefix}${safeName}.md`;
		let counter = 2;
		while (this.app.vault.getAbstractFileByPath(path)) {
			path = `${prefix}${safeName} ${counter}.md`;
			counter += 1;
		}

		const note = await this.app.vault.create(path, body.trim() + '\n');
		await new SourceLink(this.app).pinToNote(session, note);
		return note;
	}

	private async ensureFolder(targetFolder: string): Promise<void> {
		const existing = this.app.vault.getAbstractFileByPath(targetFolder);
		if (existing) return;
		await this.app.vault.createFolder(targetFolder);
	}
}