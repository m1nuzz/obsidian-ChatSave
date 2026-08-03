import { MarkdownView, Notice } from 'obsidian';
import type { ChatSaveView } from '../ChatSaveView';
import type { ChatMessage, ChatSession } from '../../types/data-contracts';
import { buildMessages } from '../../ai/prompts';

type MarkdownAction = 'bold' | 'italic' | 'code' | 'codeblock' | 'list';

interface MentionState {
	/** Offset of the `@` character in the textarea value. */
	start: number;
	/** Query text typed after the `@`. */
	query: string;
}

/**
 * Composer: markdown toolbar + textarea + character counter + Send button.
 *
 * Draft-board behaviour (default): "Send" / Enter just append the message to
 * the chat log (chatsave-data JSON + callout preview). The AI is only invoked
 * when the "AI mode" toggle is on, via "/ai <instruction>", through the
 * "Summarize to file" / "Summarize to clipboard" buttons, or the inline ✨
 * button. A paperclip attaches the currently-open note so the AI can edit it;
 * typing `@name` opens a file-mention picker.
 */
export class Composer {
	private view: ChatSaveView;
	private container: HTMLElement;
	private textarea!: HTMLTextAreaElement;
	private counterEl!: HTMLElement;
	private sendBtn!: HTMLButtonElement;
	private streamBtn!: HTMLButtonElement;
	private aiModeBtn!: HTMLButtonElement;
	private activeSession: ChatSession | null = null;
	private streaming = false;
	private aiMode = false;
	private abortController: AbortController | null = null;
	/** Unsent drafts per session id, preserved when switching chats. */
	private drafts = new Map<string, string>();
	private attachBtn!: HTMLButtonElement;
	/** File-mention popup state. */
	private mentionEl: HTMLElement | null = null;
	private mentionState: MentionState | null = null;
	private mentionItems: HTMLElement[] = [];
	private mentionIndex = 0;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	render(): void {
		const el = this.container.createDiv({ cls: 'chatsave-composer' });

		this.renderToolbar(el);

		this.textarea = el.createEl('textarea', {
			cls: 'chatsave-composer-input',
			attr: { placeholder: 'Type a message… (/ai <instruction> edits the active note)' },
		});
		this.textarea.addEventListener('keydown', (e) => {
			if (this.mentionEl) {
				this.handleMentionKeydown(e);
				return;
			}
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				void this.send();
			}
		});
		this.textarea.addEventListener('input', () => {
			this.counterEl.setText(String(this.textarea.value.length));
			this.updateMentionPopup();
		});
		this.textarea.addEventListener('blur', () => {
			// Give the popup a beat to receive a click before closing.
			window.setTimeout(() => this.closeMentionPopup(), 150);
		});

		const footer = el.createDiv({ cls: 'chatsave-composer-footer' });
		this.counterEl = footer.createDiv({ cls: 'chatsave-counter' });
		this.counterEl.setText('0');

		const buttons = footer.createDiv({ cls: 'chatsave-composer-buttons' });

		const settings = this.view.plugin.settings;
		if (settings.showAiModeButton) {
			this.aiModeBtn = buttons.createEl('button', {
				text: 'AI mode: off',
				cls: 'chatsave-ai-mode-btn',
			});
			this.aiModeBtn.addEventListener('click', () => {
				this.setAiMode(!this.aiMode);
			});
		}

		if (settings.showSummarizeButton) {
			const summarizeBtn = buttons.createEl('button', {
				text: 'Summarize to file',
				cls: 'chatsave-summarize-btn',
			});
			summarizeBtn.addEventListener('click', () => void this.summarize());
		}

		if (settings.showSummarizeClipboardButton) {
			const summarizeClipBtn = buttons.createEl('button', {
				text: 'Summarize to clipboard',
				cls: 'chatsave-summarize-clip-btn',
			});
			summarizeClipBtn.addEventListener('click', () =>
				void this.summarizeToClipboard(),
			);
		}

		if (settings.showCopyAllButton) {
			const copyAllBtn = buttons.createEl('button', {
				text: 'Copy all messages',
				cls: 'chatsave-copy-all-btn',
			});
			copyAllBtn.addEventListener('click', () => void this.copyAllMessages());
		}

		this.sendBtn = buttons.createEl('button', {
			text: 'Send',
			cls: 'mod-cta chatsave-send-btn',
		});
		this.sendBtn.addEventListener('click', () => void this.send());

		this.streamBtn = buttons.createEl('button', {
			text: 'Stop',
			cls: 'chatsave-stop-btn',
		});
		this.streamBtn.addClass('is-hidden');
		this.streamBtn.addEventListener('click', () => this.stop());
	}

	setSession(session: ChatSession): void {
		// Preserve the current unsent text for the previous session before
		// switching, then restore the target session's draft.
		if (this.activeSession && this.activeSession.id !== session.id) {
			this.drafts.set(this.activeSession.id, this.textarea.value);
		}
		this.activeSession = session;
		this.textarea.value = this.drafts.get(session.id) ?? '';
		this.counterEl.setText(String(this.textarea.value.length));
		this.closeMentionPopup();
	}

	/** Clear the active session (e.g. the last one was deleted). */
	clearSession(): void {
		if (this.activeSession) {
			this.drafts.set(this.activeSession.id, this.textarea.value);
		}
		this.activeSession = null;
		this.textarea.value = '';
		this.counterEl.setText('0');
		this.closeMentionPopup();
	}

	saveDraft(): void {
		if (this.activeSession) {
			this.drafts.set(this.activeSession.id, this.textarea.value);
		}
	}

	private renderToolbar(el: HTMLElement): void {
		const toolbar = el.createDiv({ cls: 'chatsave-md-toolbar' });
		const actions: { id: MarkdownAction; label: string; title: string }[] = [
			{ id: 'bold', label: 'B', title: 'Bold' },
			{ id: 'italic', label: 'I', title: 'Italic' },
			{ id: 'code', label: '</>', title: 'Inline code' },
			{ id: 'codeblock', label: '{ }', title: 'Code block' },
			{ id: 'list', label: '•-', title: 'Bullet list' },
		];
		for (const action of actions) {
			const btn = toolbar.createEl('button', {
				text: action.label,
				cls: 'chatsave-md-btn',
			});
			btn.setAttribute('aria-label', action.title);
			btn.setAttribute('title', action.title);
			btn.addEventListener('click', (e) => {
				e.preventDefault();
				this.applyMarkdown(action.id);
				this.textarea.focus();
			});
		}

		this.attachBtn = toolbar.createEl('button', {
			text: '📎',
			cls: 'chatsave-md-btn chatsave-attach-btn',
		});
		this.attachBtn.setAttribute('aria-label', 'Attach the open note');
		this.attachBtn.setAttribute('title', 'Attach the open note');
		this.attachBtn.addEventListener('click', (e) => {
			e.preventDefault();
			void this.attachActiveNote();
		});

		const aiInlineBtn = toolbar.createEl('button', {
			text: '✨',
			cls: 'chatsave-md-btn chatsave-inline-ai-btn',
		});
		aiInlineBtn.setAttribute('aria-label', 'Send with AI');
		aiInlineBtn.setAttribute('title', 'Send with AI');
		aiInlineBtn.addEventListener('click', (e) => {
			e.preventDefault();
			void this.sendWithAi();
		});
	}

	private setAiMode(on: boolean): void {
		this.aiMode = on;
		if (this.aiModeBtn) {
			this.aiModeBtn.setText(on ? 'AI mode: on' : 'AI mode: off');
			this.aiModeBtn.toggleClass('is-active', on);
		}
	}

	private async sendWithAi(): Promise<void> {
		if (!this.textarea.value.trim()) return;
		const prev = this.aiMode;
		this.aiMode = true;
		if (this.aiModeBtn) this.aiModeBtn.setText('AI mode: on');
		if (this.aiModeBtn) this.aiModeBtn.addClass('is-active');
		try {
			await this.send();
		} finally {
			this.aiMode = prev;
			if (this.aiModeBtn) {
				this.aiModeBtn.setText(prev ? 'AI mode: on' : 'AI mode: off');
				this.aiModeBtn.toggleClass('is-active', prev);
			}
		}
	}

	private async attachActiveNote(): Promise<void> {
		const mdView = this.view.plugin.app.workspace.getActiveViewOfType(MarkdownView);
		const file = mdView?.file;
		if (!file) {
			new Notice('Open a note to attach it.');
			return;
		}
		if (!this.activeSession) {
			// Auto-create a session so there is somewhere to attach the note.
			const preset = this.view.plugin.getActivePreset();
			const session = await this.view.plugin.store.create({
				title: 'New chat',
				model: this.view.plugin.settings.defaultModel,
				presetId: preset?.id,
			});
			this.view.setActiveSession(session);
			await this.view.refreshList();
		}
		const session = this.activeSession;
		if (!session) return;
		session.source = { kind: 'editor', notePath: file.path };
		await this.view.plugin.store.save(session);
		this.view.setActiveSession(session);
		new Notice(`Attached ${file.path}`);
	}

	// ---------------------------------------------------------------------
	// File-mention autocomplete (`@name`)
	// ---------------------------------------------------------------------

	private updateMentionPopup(): void {
		const state = this.findMentionToken();
		if (!state) {
			this.closeMentionPopup();
			return;
		}
		this.mentionState = state;

		const files = this.view.plugin.app.vault
			.getMarkdownFiles()
			.filter((f) =>
				f.basename.toLowerCase().includes(state.query.toLowerCase()),
			)
			.slice(0, 10);

		if (files.length === 0) {
			this.closeMentionPopup();
			return;
		}

		if (!this.mentionEl || !this.mentionEl.isConnected) {
			this.mentionEl = this.container.createDiv({
				cls: 'chatsave-mention-popup',
			});
			this.textarea.after(this.mentionEl);
		}
		this.mentionEl.empty();
		this.mentionItems = [];
		this.mentionIndex = 0;
		for (const file of files) {
			const item = this.mentionEl.createDiv({
				cls: 'chatsave-mention-item',
			});
			item.setText(file.basename);
			item.setAttribute('title', file.path);
			item.addEventListener('click', () => {
				this.acceptMention(file.path, file.basename);
			});
			this.mentionItems.push(item);
		}
		this.highlightMentionItem(0);
	}

	/**
	 * If the text before the caret ends in `@query`, return the token offsets;
	 * the query may contain letters, digits and underscores (no whitespace).
	 */
	private findMentionToken(): MentionState | null {
		const ta = this.textarea;
		const caret = ta.selectionStart;
		const before = ta.value.slice(0, caret);
		const at = before.lastIndexOf('@');
		if (at === -1) return null;
		// Only treat it as a mention if it starts at a word boundary.
		if (at > 0 && /\S/.test(before[at - 1]!)) return null;
		const after = before.slice(at + 1);
		if (/\s/.test(after)) return null;
		return { start: at, query: after };
	}

	private handleMentionKeydown(e: KeyboardEvent): void {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			this.mentionIndex = Math.min(
				this.mentionItems.length - 1,
				this.mentionIndex + 1,
			);
			this.highlightMentionItem(this.mentionIndex);
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			this.mentionIndex = Math.max(0, this.mentionIndex - 1);
			this.highlightMentionItem(this.mentionIndex);
		} else if (e.key === 'Enter' || e.key === 'Tab') {
			e.preventDefault();
			const file = this.mentionItems[this.mentionIndex];
			if (file) this.acceptMention(file.getAttribute('title') ?? '', file.textContent ?? '');
		} else if (e.key === 'Escape') {
			e.preventDefault();
			this.closeMentionPopup();
		}
	}

	private highlightMentionItem(index: number): void {
		this.mentionItems.forEach((item, i) => {
			item.toggleClass('is-active', i === index);
		});
	}

	private acceptMention(path: string, basename: string): void {
		if (!this.mentionState) return;
		const ta = this.textarea;
		const start = this.mentionState.start;
		const caret = ta.selectionStart;
		const value = ta.value;
		const mention = `@[[${path}|${basename}]]`;
		ta.value = value.slice(0, start) + mention + value.slice(caret);
		const newCaret = start + mention.length;
		ta.setSelectionRange(newCaret, newCaret);
		this.counterEl.setText(String(ta.value.length));
		this.closeMentionPopup();
		this.textarea.focus();
	}

	private closeMentionPopup(): void {
		this.mentionEl?.remove();
		this.mentionEl = null;
		this.mentionState = null;
		this.mentionItems = [];
		this.mentionIndex = 0;
	}

	/**
	 * Resolve attached note + `@[[path]]` mentions in the text into file
	 * contents the AI can reference or edit.
	 */
	private async collectAttachments(text: string): Promise<{ path: string; content: string }[]> {
		const vault = this.view.plugin.app.vault;
		const attachments: { path: string; content: string }[] = [];
		const seen = new Set<string>();

		const addFile = async (path: string) => {
			if (seen.has(path)) return;
			const file = vault.getAbstractFileByPath(path);
			if (!file || file.constructor.name !== 'TFile') return;
			seen.add(path);
			const content = await vault.read(file as import('obsidian').TFile);
			attachments.push({ path, content });
		};

		const session = this.activeSession;
		if (session && session.source.kind !== 'none') {
			await addFile(session.source.notePath);
		}

		const mentionRe = /@\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
		let match: RegExpExecArray | null;
		while ((match = mentionRe.exec(text))) {
			await addFile(match[1]!);
		}
		return attachments;
	}

	private async send(): Promise<void> {
		const raw = this.textarea.value;
		if (!raw.trim()) return;
		if (this.streaming) return;

		// Auto-create a session on first send so the composer works immediately
		// (e.g. on first launch when no session exists yet).
		if (!this.activeSession) {
			const preset = this.view.plugin.getActivePreset();
			const session = await this.view.plugin.store.create({
				title: 'New chat',
				model: this.view.plugin.settings.defaultModel,
				presetId: preset?.id,
			});
			this.view.setActiveSession(session);
			await this.view.refreshList();
		}
		const session = this.activeSession;
		if (!session) return;

		// Slash command: /ai <instruction> edits the active note (T10).
		if (raw.trimStart().startsWith('/ai ')) {
			const instruction = raw.trimStart().slice(4);
			this.textarea.value = '';
			this.counterEl.setText('0');
			this.drafts.delete(session.id);
			await this.view.plugin.runAiPatch(instruction);
			return;
		}

		this.textarea.value = '';
		this.counterEl.setText('0');
		this.drafts.delete(session.id);

		const preset = this.view.plugin.getActivePreset();
		const userMsg: ChatMessage = {
			id: crypto.randomUUID(),
			role: 'user',
			content: raw,
			timestamp: new Date().toISOString(),
			presetId: preset?.id,
			model: preset?.model ?? this.view.plugin.settings.defaultModel,
		};
		await this.view.plugin.store.appendMessage(session, userMsg);
		await this.view.refreshList();
		this.view.refreshMessages();

		// Draft-board behaviour: the AI is only called when "AI mode" is on.
		if (!this.aiMode) return;
		if (!preset) {
			new Notice('Add a preset in ChatSave settings first.');
			return;
		}

		this.abortController = new AbortController();
		this.streaming = true;
		this.sendBtn.addClass('is-hidden');
		this.streamBtn.removeClass('is-hidden');

		const client = this.view.plugin.clientFor(preset);
		const attachments = await this.collectAttachments(raw);
		const messages = buildMessages(session, preset, {
			maxHistoryMessages: this.view.plugin.settings.maxHistoryMessages,
			defaultSystemPrompt: this.view.plugin.settings.systemPrompt,
			attachments,
		});

		const placeholder: ChatMessage = {
			id: crypto.randomUUID(),
			role: 'assistant',
			content: '',
			timestamp: new Date().toISOString(),
			presetId: preset.id,
			model: preset.model,
		};
		session.messages.push(placeholder);
		this.view.refreshMessages();

		try {
			let streamed = '';
			const reply = this.view.plugin.settings.streamResponses
				? await client.chatStream({
						model: preset.model,
						messages,
						presetId: preset.id,
						signal: this.abortController.signal,
						onDelta: (delta) => {
							streamed += delta;
							placeholder.content = streamed;
							this.view.streamDelta(streamed);
						},
					})
				: await client.chat({
						model: preset.model,
						messages,
						presetId: preset.id,
						signal: this.abortController.signal,
					});

			placeholder.content = reply.content;
			placeholder.model = reply.model;
			placeholder.usage = reply.usage;
			placeholder.id = reply.id;
		} catch (err) {
			const message =
				err instanceof Error ? err.message : 'Unknown AI error';
			if (this.abortController?.signal.aborted) {
				new Notice('Stopped');
			} else {
				new Notice(`AI error: ${message}`);
			}
			// Keep partial text if any.
		}

		this.streaming = false;
		this.abortController = null;
		this.sendBtn.removeClass('is-hidden');
		this.streamBtn.addClass('is-hidden');

		await this.view.plugin.store.save(session);
		await this.view.refreshList();
		this.view.refreshMessages();
	}

	/**
	 * Wrap the textarea selection (or the caret position) in markdown.
	 * The raw markdown is stored in the session JSON and rendered by the
	 * callout preview, so no special escaping is needed.
	 */
	private applyMarkdown(action: MarkdownAction): void {
		const ta = this.textarea;
		const start = ta.selectionStart;
		const end = ta.selectionEnd;
		const selected = ta.value.slice(start, end);

		switch (action) {
			case 'bold': {
				const text = `**${selected || 'bold'}**`;
				ta.value = this.replaceSelection(ta, text);
				ta.setSelectionRange(
					start + 2,
					start + 2 + (selected.length || 'bold'.length),
				);
				break;
			}
			case 'italic': {
				const text = `*${selected || 'italic'}*`;
				ta.value = this.replaceSelection(ta, text);
				ta.setSelectionRange(
					start + 1,
					start + 1 + (selected.length || 'italic'.length),
				);
				break;
			}
			case 'code': {
				const text = `\`${selected || 'code'}\``;
				ta.value = this.replaceSelection(ta, text);
				ta.setSelectionRange(
					start + 1,
					start + 1 + (selected.length || 'code'.length),
				);
				break;
			}
			case 'codeblock': {
				const text = `\`\`\`\n${selected || 'code'}\n\`\`\``;
				ta.value = this.replaceSelection(ta, text);
				ta.setSelectionRange(
					start + 4,
					start + 4 + (selected.length || 'code'.length),
				);
				break;
			}
			case 'list': {
				const body = selected.length > 0 ? selected : 'item';
				const text = body
					.split('\n')
					.map((line) => `- ${line}`)
					.join('\n');
				ta.value = this.replaceSelection(ta, text);
				break;
			}
		}
		this.counterEl.setText(String(ta.value.length));
	}

	private replaceSelection(ta: HTMLTextAreaElement, text: string): string {
		const start = ta.selectionStart;
		const end = ta.selectionEnd;
		return ta.value.slice(0, start) + text + ta.value.slice(end);
	}

	private stop(): void {
		this.abortController?.abort();
	}

	private async copyAllMessages(): Promise<void> {
		if (!this.activeSession) {
			new Notice('No active session to copy.');
			return;
		}
		const text = this.activeSession.messages
			.filter((m) => m.role === 'user' || m.role === 'assistant')
			.map((m) => m.content)
			.filter((c) => c.trim().length > 0)
			.join('\n\n');
		if (!text) {
			new Notice('Nothing to copy.');
			return;
		}
		await navigator.clipboard.writeText(text);
		new Notice('All messages copied');
	}

	private async summarize(): Promise<void> {
		if (!this.activeSession) return;
		const preset = this.view.plugin.getActivePreset();
		if (!preset) {
			new Notice('Add a preset in ChatSave settings first.');
			return;
		}
		await this.view.plugin.runSummarize(this.activeSession, preset);
	}

	private async summarizeToClipboard(): Promise<void> {
		if (!this.activeSession) return;
		const preset = this.view.plugin.getActivePreset();
		if (!preset) {
			new Notice('Add a preset in ChatSave settings first.');
			return;
		}
		await this.view.plugin.runSummarizeToClipboard(this.activeSession, preset);
	}
}
