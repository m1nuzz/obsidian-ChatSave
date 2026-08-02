import { TFile } from 'obsidian';
import type { ChatSaveView } from '../ChatSaveView';
import type { ChatSession } from '../../types/data-contracts';
import { SourceLink } from '../../session/SourceLink';

/**
 * Top bar showing the note a session is pinned to (Workflow pin). Clicking the
 * note name opens it; clicking the pin icon detaches the session so a new one
 * can be started.
 */
export class PinBar {
	private view: ChatSaveView;
	private container: HTMLElement;
	private el!: HTMLElement;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	render(): void {
		this.el = this.container.createDiv({ cls: 'chatsave-pinbar' });
		this.el.addClass('is-hidden');
	}

	update(session: ChatSession | null): void {
		if (!session || session.source.kind === 'none') {
			this.el.addClass('is-hidden');
			return;
		}		this.el.empty();
		this.el.removeClass('is-hidden');

		const notePath = session.source.notePath;
		const abstract = this.view.plugin.app.vault.getAbstractFileByPath(notePath);
		const noteFile = abstract instanceof TFile ? abstract : null;

		const name = this.el.createEl('button', {
			cls: 'chatsave-pinbar-note',
		});
		name.setText(notePath);
		name.setAttribute('aria-label', `Open ${notePath}`);
		name.addEventListener('click', () => void this.openNote(noteFile, notePath));

		const unpin = this.el.createEl('button', {
			cls: 'chatsave-pinbar-unpin',
			text: '📌',
		});
		unpin.setAttribute('aria-label', 'Unpin from note');
		unpin.title = 'Unpin from note';
		unpin.addEventListener('click', () => void this.unpin(session, noteFile, notePath));
	}

	private async openNote(noteFile: TFile | null, notePath: string): Promise<void> {
		let file = noteFile;
		if (!file) {
			const abstract = this.view.plugin.app.vault.getAbstractFileByPath(notePath);
			file = abstract instanceof TFile ? abstract : null;
		}
		if (file) {
			await this.view.plugin.app.workspace.getLeaf().openFile(file);
		} else {
			this.view.plugin.notify(`Note not found: ${notePath}`);
		}
	}

	/** Hide the pin bar (no pinned note). */
	clear(): void {
		if (this.el) this.el.addClass('is-hidden');
	}

	private async unpin(
		session: ChatSession,
		noteFile: TFile | null,
		notePath: string,
	): Promise<void> {
		if (noteFile) {
			await new SourceLink(this.view.plugin.app).unpinFromNote(session, noteFile);
		}
		session.source = { kind: 'none' };
		await this.view.plugin.store.save(session);
		this.view.setActiveSession(session);
		this.view.plugin.notify(`Unpinned from ${notePath}`);
	}
}
