import type { ChatSaveView } from '../ChatSaveView';
import type { ChatMessage, ChatSession } from '../../types/data-contracts';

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
 * ("User" / "AI"), a date-time header and the message body. Auto-scrolls to
 * the newest message; streaming updates the last AI bubble in place.
 */
export class MessageThread {
	private view: ChatSaveView;
	private container: HTMLElement;
	private el!: HTMLElement;
	private session: ChatSession | null = null;
	private lastAiBody: HTMLElement | null = null;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	render(): void {
		this.el = this.container.createDiv({ cls: 'chatsave-thread' });
	}

	setSession(session: ChatSession | null): void {
		this.session = session;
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

	private renderMessages(messages: ChatMessage[]): void {
		if (!this.el) return;
		this.el.empty();
		this.lastAiBody = null;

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
	}

	private scrollToBottom(): void {
		this.el.scrollTop = this.el.scrollHeight;
	}

	private scrollToBottomIfNear(): void {
		const distance = this.el.scrollHeight - this.el.scrollTop - this.el.clientHeight;
		if (distance < 120) this.scrollToBottom();
	}
}
