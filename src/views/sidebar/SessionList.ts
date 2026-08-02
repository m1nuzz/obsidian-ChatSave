import type { ChatSaveView } from '../ChatSaveView';
import type { ChatListEntry } from '../../types/data-contracts';
import { ConfirmModal, PromptModal } from '../../ui/modals';

/**
 * Scrollable list of chat sessions. Clicking a row loads it. Inline rename /
 * delete actions per row.
 */
export class SessionList {
	private view: ChatSaveView;
	private container: HTMLElement;
	private listEl!: HTMLElement;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	async render(): Promise<void> {
		if (this.listEl) this.listEl.remove();
		this.listEl = this.container.createDiv({ cls: 'chatsave-session-list' });
		const entries = await this.view.plugin.store.list();
		if (entries.length === 0) {
			this.listEl.createEl('p', {
				text: 'No sessions yet.',
				cls: 'chatsave-muted',
			});
			return;
		}
		for (const entry of entries) {
			this.renderRow(entry);
		}
	}

	highlight(id: string): void {
		this.listEl.querySelectorAll('.chatsave-session-row').forEach((row) => {
			row.classList.toggle(
				'is-active',
				row.getAttribute('data-session-id') === id,
			);
		});
	}

	private renderRow(entry: ChatListEntry): void {
		const row = this.listEl.createDiv({ cls: 'chatsave-session-row' });
		row.setAttribute('data-session-id', entry.sessionId);

		const titleEl = row.createDiv({ cls: 'chatsave-session-title' });
		titleEl.setText(entry.pinned ? `📌 ${entry.title}` : entry.title);

		const meta = row.createDiv({ cls: 'chatsave-session-meta' });
		meta.setText(
			`${entry.messageCount} msg · ${new Date(entry.updated).toLocaleString()}`,
		);
		if (entry.preview) {
			row.createDiv({ cls: 'chatsave-session-preview' }).setText(entry.preview);
		}

		const actions = row.createDiv({ cls: 'chatsave-session-actions' });
		const renameBtn = actions.createEl('button', { text: '✎' });
		renameBtn.setAttribute('aria-label', 'Rename');
		renameBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			void this.rename(entry.sessionId, entry.title);
		});
		const delBtn = actions.createEl('button', { text: '🗑' });
		delBtn.setAttribute('aria-label', 'Delete');
		delBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			void this.delete(entry.sessionId);
		});

		row.addEventListener('click', () => {
			void this.open(entry.sessionId);
		});
	}

	private async open(id: string): Promise<void> {
		const session = await this.view.plugin.store.loadById(id);
		if (session) this.view.setActiveSession(session);
	}

	private async rename(id: string, current: string): Promise<void> {
		const newTitle = await new PromptModal(this.view.plugin.app, {
			title: 'Rename session',
			initialValue: current,
		}).ask();
		if (!newTitle) return;
		void (async () => {
			const session = await this.view.plugin.store.loadById(id);
			if (!session) return;
			session.title = newTitle;
			await this.view.plugin.store.save(session);
			await this.render();
			void this.view.saveDraft();
		})();
	}

	private async delete(id: string): Promise<void> {
		const confirmed = await new ConfirmModal(this.view.plugin.app, {
			title: 'Delete session',
			message: 'Delete this session? (soft delete, can be recovered)',
			confirmLabel: 'Delete',
		}).ask();
		if (!confirmed) return;
		await this.view.plugin.store.deleteSoft(id);
		if (this.view.getActiveSession()?.id === id) {
			this.view.clearActiveSession();
		}
		await this.render();
	}
}
