import { Notice } from 'obsidian';
import type { ChatSaveView } from '../ChatSaveView';
import type { ChatMessage, ChatSession } from '../../types/data-contracts';
import { buildMessages } from '../../ai/prompts';

type MarkdownAction = 'bold' | 'italic' | 'code' | 'codeblock' | 'list';

/**
 * Composer: markdown toolbar + textarea + character counter + Send button.
 *
 * Draft-board behaviour (default): "Send" / Enter just append the message to
 * the chat log (chatsave-data JSON + callout preview). The AI is only invoked
 * when the "AI mode" toggle is on, via "/ai <instruction>", or through the
 * "Summarize to file" button.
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
			if (e.key === 'Enter' && !e.shiftKey) {
				e.preventDefault();
				void this.send();
			}
		});

		const footer = el.createDiv({ cls: 'chatsave-composer-footer' });
		this.counterEl = footer.createDiv({ cls: 'chatsave-counter' });
		this.counterEl.setText('0');
		this.textarea.addEventListener('input', () => {
			this.counterEl.setText(String(this.textarea.value.length));
		});

		const buttons = footer.createDiv({ cls: 'chatsave-composer-buttons' });

		this.aiModeBtn = buttons.createEl('button', {
			text: 'AI mode: off',
			cls: 'chatsave-ai-mode-btn',
		});
		this.aiModeBtn.addEventListener('click', () => {
			this.setAiMode(!this.aiMode);
		});

		const summarizeBtn = buttons.createEl('button', {
			text: 'Summarize to file',
			cls: 'chatsave-summarize-btn',
		});
		summarizeBtn.addEventListener('click', () => void this.summarize());

		const copyAllBtn = buttons.createEl('button', {
			text: 'Copy all messages',
			cls: 'chatsave-copy-all-btn',
		});
		copyAllBtn.addEventListener('click', () => void this.copyAllMessages());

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
		this.activeSession = session;
		this.textarea.value = '';
		this.counterEl.setText('0');
	}

	/** Clear the active session (e.g. the last one was deleted). */
	clearSession(): void {
		this.activeSession = null;
		this.textarea.value = '';
		this.counterEl.setText('0');
	}

	saveDraft(): void {
		// Preserve the user's in-progress text on close; T06 keeps it simple.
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
	}

	private setAiMode(on: boolean): void {
		this.aiMode = on;
		this.aiModeBtn.setText(on ? 'AI mode: on' : 'AI mode: off');
		this.aiModeBtn.toggleClass('is-active', on);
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
			await this.view.plugin.runAiPatch(instruction);
			return;
		}

		this.textarea.value = '';
		this.counterEl.setText('0');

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
		const messages = buildMessages(session, preset, {
			maxHistoryMessages: this.view.plugin.settings.maxHistoryMessages,
			defaultSystemPrompt: this.view.plugin.settings.systemPrompt,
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
}
