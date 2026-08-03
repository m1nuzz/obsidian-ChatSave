import { Notice, setIcon } from 'obsidian';
import type { ChatSaveView } from '../ChatSaveView';
import type { ChatMessage, ChatSession } from '../../types/data-contracts';
import { ConfirmModal } from '../../ui/modals';

/** Format an ISO timestamp as `DD.MM.YYYY, HH:MM`. */
export function formatMessageTime(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	const date = d.toLocaleDateString();
	const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	return `${date}, ${time}`;
}

/**
 * Messenger-style thread. Each message renders as a bubble with an author
 * ("User" / "AI"), a date-time header and the message body, plus per-message
 * icon Copy / Delete actions. Supports Telegram-style drag-to-select for batch
 * copying; pressing on the message *body* keeps native text selection so you
 * can still select letters/words. Streaming updates the last AI bubble.
 */
export class MessageThread {
	private view: ChatSaveView;
	private container: HTMLElement;
	private el!: HTMLElement;
	private session: ChatSession | null = null;
	private lastAiBody: HTMLElement | null = null;
	/** Message ids currently selected (drag-to-select). */
	private selected = new Set<string>();
	/** Id of the bubble where the drag started. */
	private dragStartId: string | null = null;
	/** True while the left button is held down. */
	private mouseDown = false;
	/** True once the drag became a message-range selection. */
	private dragActive = false;
	private startX = 0;
	private startY = 0;
	private shiftHeld = false;
	private onWindowMove: ((e: MouseEvent) => void) | null = null;
	private onWindowUp: (() => void) | null = null;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	render(): void {
		this.el = this.container.createDiv({ cls: 'chatsave-thread' });
		this.el.addEventListener('mousedown', (e) => {
			const target = e.target as HTMLElement;
			// Ignore presses on the message actions row.
			if (target.closest('.chatsave-msg-actions')) return;
			const bubble = target.closest('.chatsave-msg');
			if (!bubble || !this.session) return;
			const id = bubble.getAttribute('data-msg-id');
			if (!id) return;

			this.mouseDown = true;
			this.dragStartId = id;
			this.dragActive = false;
			this.startX = e.clientX;
			this.startY = e.clientY;
			this.shiftHeld = e.shiftKey;

			if (target.closest('.chatsave-msg-body')) {
				// Pressing on the text keeps native selection: do NOT call
				// preventDefault, so the browser can select letters/words.
				// Message range selection only kicks in once the drag crosses
				// into a different bubble (see onWindowMove).
				return;
			}

			// Pressing on bubble chrome (header / padding / empty area):
			// select the message right away like Telegram.
			this.dragActive = true;
			if (!this.shiftHeld) this.clearSelection();
			this.toggleSelect(id, true);
			this.el.addClass('is-drag-selecting');
			e.preventDefault();
		});

		this.onWindowMove = (e) => {
			if (!this.mouseDown || !this.dragStartId) return;
			const target = e.target as HTMLElement;
			const bubble = target.closest?.('.chatsave-msg') ?? null;
			const currentId = bubble?.getAttribute('data-msg-id') ?? null;

			if (!this.dragActive) {
				// We're inside a bubble body doing native text selection.
				// Only switch to message range selection when the pointer
				// leaves the starting bubble (or strays far from it).
				const dx = e.clientX - this.startX;
				const dy = e.clientY - this.startY;
				if (currentId === this.dragStartId && dx * dx + dy * dy < 25) {
					return;
				}
				this.dragActive = true;
				// Cancel the in-progress native text selection so it doesn't
				// fight the message highlight.
				window.getSelection()?.removeAllRanges();
				if (!this.shiftHeld) this.clearSelection();
				this.el.addClass('is-drag-selecting');
			}

			if (this.dragActive) {
				e.preventDefault();
				const from = this.dragStartId;
				if (currentId) {
					if (this.shiftHeld) {
						this.toggleSelect(currentId, true);
					} else {
						this.selectRange(from, currentId);
					}
				}
			}
		};
		this.onWindowUp = () => {
			this.mouseDown = false;
			this.dragActive = false;
			this.dragStartId = null;
			this.el.removeClass('is-drag-selecting');
			this.updateSelectionBar();
		};
		window.addEventListener('mousemove', this.onWindowMove);
		window.addEventListener('mouseup', this.onWindowUp);
	}

	/** Remove global listeners so the view can unload cleanly. */
	destroy(): void {
		if (this.onWindowMove) window.removeEventListener('mousemove', this.onWindowMove);
		if (this.onWindowUp) window.removeEventListener('mouseup', this.onWindowUp);
		this.onWindowMove = null;
		this.onWindowUp = null;
	}

	setSession(session: ChatSession | null): void {
		this.session = session;
		this.selected.clear();
		this.renderMessages(session?.messages ?? []);
	}

	/**
	 * Update the last assistant bubble in place (used while streaming so we
	 * don't rebuild the whole thread on every token).
	 */
	updateLastAssistant(content: string): void {
		if (!this.lastAiBody) return;
		this.lastAiBody.setText(content || '…');
		this.scrollToBottomIfNear();
	}

	/** Selected message ids (drag-to-select). */
	getSelected(): string[] {
		return this.session?.messages
			.filter((m) => m.role !== 'system' && this.selected.has(m.id))
			.map((m) => m.id) ?? [];
	}

	/** Content of all selected messages, oldest first. */
	copySelected(): string {
		const msgs = this.session?.messages ?? [];
		const selectedIds = new Set(this.getSelected());
		return msgs
			.filter((m) => m.role !== 'system' && selectedIds.has(m.id))
			.map((m) => m.content)
			.filter((c) => c.trim().length > 0)
			.join('\n\n');
	}

	clearSelection(): void {
		this.selected.clear();
		if (!this.el) return;
		this.el.querySelectorAll('.chatsave-msg.is-selected').forEach((n) => {
			n.removeClass('is-selected');
		});
		this.removeSelectionBar();
	}

	private renderMessages(messages: ChatMessage[]): void {
		if (!this.el) return;
		this.el.empty();
		this.lastAiBody = null;
		this.removeSelectionBar();

		if (messages.length === 0) {
			this.el.createDiv({
				cls: 'chatsave-thread-empty',
				text: 'No messages yet. Send a message to start a draft.',
			});
			return;
		}

		for (const msg of messages) {
			if (msg.role === 'system') continue;
			this.renderMessage(msg);
		}
		this.scrollToBottom();
	}

	private renderMessage(msg: ChatMessage): void {
		const isUser = msg.role === 'user';
		const bubble = this.el.createDiv({
			cls: `chatsave-msg ${isUser ? 'chatsave-msg-user' : 'chatsave-msg-ai'}`,
		});
		bubble.setAttribute('data-msg-id', msg.id);

		const header = bubble.createDiv({ cls: 'chatsave-msg-header' });
		header.createSpan({ cls: 'chatsave-msg-author', text: isUser ? 'User' : 'AI' });
		header.createSpan({
			cls: 'chatsave-msg-time',
			text: formatMessageTime(msg.timestamp),
		});

		const body = bubble.createDiv({ cls: 'chatsave-msg-body' });
		body.setText(msg.content || (isUser ? '' : '…'));

		if (!isUser) {
			this.lastAiBody = body;
		}

		const actions = bubble.createDiv({ cls: 'chatsave-msg-actions' });
		const copyBtn = actions.createEl('button', {
			cls: 'chatsave-msg-action chatsave-msg-action-copy',
		});
		copyBtn.setAttribute('aria-label', 'Copy message');
		copyBtn.setAttribute('title', 'Copy message');
		setIcon(copyBtn, 'copy');
		copyBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			void this.copyMessage(msg);
		});
		const delBtn = actions.createEl('button', {
			cls: 'chatsave-msg-action chatsave-msg-action-delete',
		});
		delBtn.setAttribute('aria-label', 'Delete message');
		delBtn.setAttribute('title', 'Delete message');
		setIcon(delBtn, 'trash-2');
		delBtn.addEventListener('click', (e) => {
			e.stopPropagation();
			void this.deleteMessage(msg.id);
		});
	}

	private async copyMessage(msg: ChatMessage): Promise<void> {
		if (!msg.content.trim()) {
			new Notice('Nothing to copy.');
			return;
		}
		await navigator.clipboard.writeText(msg.content);
		new Notice('Message copied');
	}

	private async deleteMessage(messageId: string): Promise<void> {
		if (!this.session) return;
		const confirmed = await new ConfirmModal(this.view.plugin.app, {
			title: 'Delete message',
			message: 'Delete this message?',
			confirmLabel: 'Delete',
		}).ask();
		if (!confirmed) return;
		const session = this.session;
		await this.view.plugin.store.deleteMessage(session, messageId);
		this.selected.delete(messageId);
		this.view.refreshMessages();
		await this.view.refreshList();
	}

	private toggleSelect(id: string, selected: boolean): void {
		if (selected) {
			this.selected.add(id);
		} else {
			this.selected.delete(id);
		}
		const bubble = this.el.querySelector(`.chatsave-msg[data-msg-id="${id}"]`);
		bubble?.toggleClass('is-selected', selected);
		this.updateSelectionBar();
	}

	/** Select every non-system message whose index lies between `fromId` and `toId`. */
	private selectRange(fromId: string, toId: string): void {
		const msgs = this.session?.messages.filter((m) => m.role !== 'system') ?? [];
		const indexOf = new Map(msgs.map((m, i) => [m.id, i]));
		const a = indexOf.get(fromId);
		const b = indexOf.get(toId);
		if (a === undefined || b === undefined) return;
		const lo = Math.min(a, b);
		const hi = Math.max(a, b);
		this.selected.clear();
		this.el.querySelectorAll('.chatsave-msg.is-selected').forEach((n) => {
			n.removeClass('is-selected');
		});
		for (let i = lo; i <= hi; i++) {
			const m = msgs[i];
			if (m) {
				this.selected.add(m.id);
				this.el.querySelector(`.chatsave-msg[data-msg-id="${m.id}"]`)?.addClass(
					'is-selected',
				);
			}
		}
		this.updateSelectionBar();
	}

	private selectionBar: HTMLElement | null = null;

	private removeSelectionBar(): void {
		this.selectionBar?.remove();
		this.selectionBar = null;
	}

	private updateSelectionBar(): void {
		const count = this.getSelected().length;
		if (count === 0) {
			this.removeSelectionBar();
			return;
		}
		if (!this.selectionBar || !this.selectionBar.isConnected) {
			this.selectionBar = this.container.createDiv({
				cls: 'chatsave-selection-bar',
			});
			this.el.after(this.selectionBar);
			this.selectionBar.createDiv({ cls: 'chatsave-selection-count' });
			const copyBtn = this.selectionBar.createEl('button', {
				cls: 'mod-cta chatsave-selection-copy',
			});
			copyBtn.addEventListener('click', () => {
				void this.copySelectedToClipboard();
			});
			const clearBtn = this.selectionBar.createEl('button', {
				text: 'Clear',
			});
			clearBtn.addEventListener('click', () => {
				this.clearSelection();
				this.updateSelectionBar();
			});
		}
		const countEl = this.selectionBar.querySelector('.chatsave-selection-count');
		if (countEl) countEl.setText(`${count} selected`);
		const copyBtn = this.selectionBar.querySelector<HTMLButtonElement>(
			'.chatsave-selection-copy',
		);
		if (copyBtn) copyBtn.setText(`Copy selected (${count})`);
	}

	private async copySelectedToClipboard(): Promise<void> {
		const text = this.copySelected();
		if (!text) {
			new Notice('No text to copy.');
			return;
		}
		await navigator.clipboard.writeText(text);
		new Notice(`Copied ${this.getSelected().length} messages`);
		this.clearSelection();
		this.updateSelectionBar();
	}

	private scrollToBottom(): void {
		this.el.scrollTop = this.el.scrollHeight;
	}

	private scrollToBottomIfNear(): void {
		const distance = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight;
		if (distance < 120) this.scrollToBottom();
	}
}
