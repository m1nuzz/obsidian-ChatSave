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
 * icon Copy / Delete actions. Native text selection (letters/words) always
 * works while dragging inside a single bubble. Whole-message drag selection
 * only arms once the pointer crosses into a *different* bubble and is only
 * kept for ranges of 2+ messages. Streaming updates the last AI bubble.
 */
export function rangeBetween(ids: string[], fromId: string, toId: string): string[] {
	const a = ids.indexOf(fromId);
	const b = ids.indexOf(toId);
	if (a === -1 || b === -1) return [];
	// Whole-message selection is only meaningful for ranges of 2+ messages.
	if (a === b) return [];
	const lo = Math.min(a, b);
	const hi = Math.max(a, b);
	return ids.slice(lo, hi + 1);
}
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
			this.shiftHeld = e.shiftKey;

			if (target.closest('.chatsave-msg-body')) {
				// Pressing on the message text must keep native selection so
				// the user can highlight letters/words. Message range
				// selection is only armed later, once the drag reaches a
				// *different* message (see onWindowMove).
				return;
			}

			// Pressing on bubble chrome (header / padding / empty area):
			// suppress native selection, but don't select anything yet —
			// whole-message selection is only allowed for ranges of 2+
			// messages. Still dismiss any active selection like a plain click.
			if (!this.shiftHeld) this.clearSelection();
			e.preventDefault();
		});

		// Once message-range selection is armed, reliably stop the browser
		// from creating/extending a native text selection.
		this.el.addEventListener('selectstart', (e) => {
			if (this.dragActive) e.preventDefault();
		});

		this.onWindowMove = (e) => {
			if (!this.mouseDown || !this.dragStartId) return;
			// Hit-test the element under the pointer instead of using e.target:
			// while a native text selection is in progress the browser can keep
			// retargeting mousemove to the element where the press started, so
			// e.target would never leave the starting bubble and message
			// selection would never arm (works only from the header, where
			// preventDefault stops native selection).
			const under = document.elementFromPoint(e.clientX, e.clientY) as
				| HTMLElement
				| null;
			const target = under ?? (e.target as HTMLElement);
			const bubble = target.closest?.('.chatsave-msg') ?? null;
			const currentId = bubble?.getAttribute('data-msg-id') ?? null;

			if (!this.dragActive) {
				// Still inside the starting bubble → let the browser keep
				// doing native text selection (letters/words, multiple lines).
				if (currentId === this.dragStartId) return;
				// Moving over empty space between bubbles keeps the native
				// selection untouched; message selection arms only once the
				// pointer reaches another message.
				if (currentId === null) return;
				this.dragActive = true;
				// Cancel the in-progress native text selection so it doesn't
				// fight the message highlight.
				window.getSelection()?.removeAllRanges();
				if (this.shiftHeld) {
					this.toggleSelect(this.dragStartId, true);
				} else {
					this.clearSelection();
				}
				this.el.addClass('is-drag-selecting');
			}

			if (this.dragActive) {
				e.preventDefault();
				const from = this.dragStartId;
				if (!currentId) return;
				if (this.shiftHeld) {
					this.toggleSelect(currentId, true);
				} else {
					this.selectRange(from, currentId);
				}
			}
		};
		this.onWindowUp = () => {
			this.mouseDown = false;
			this.dragActive = false;
			this.dragStartId = null;
			this.el.removeClass('is-drag-selecting');
			// Whole-message selection is only meaningful for 2+ messages.
			if (this.getSelected().length < 2) {
				this.clearSelection();
			} else {
				this.updateSelectionBar();
			}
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

	/** Select every non-system message between `fromId` and `toId`. Ranges of
	 * a single message (drag never leaving the starting bubble) select nothing. */
	private selectRange(fromId: string, toId: string): void {
		const msgs = this.session?.messages.filter((m) => m.role !== 'system') ?? [];
		const range = rangeBetween(msgs.map((m) => m.id), fromId, toId);
		this.selected.clear();
		this.el.querySelectorAll('.chatsave-msg.is-selected').forEach((n) => {
			n.removeClass('is-selected');
		});
		for (const id of range) {
			this.selected.add(id);
			this.el.querySelector(`.chatsave-msg[data-msg-id="${id}"]`)?.addClass(
				'is-selected',
			);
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
