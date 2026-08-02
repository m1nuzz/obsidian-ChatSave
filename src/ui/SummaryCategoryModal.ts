import { App, Modal, Notice, Setting, type ButtonComponent, type TextComponent } from 'obsidian';
import type ChatSavePlugin from '../main';
import type { Preset } from '../types/data-contracts';
import { categorizeToFolder } from '../ai/flows/categorize';
import { AIRequestError } from '../ai/errors';

/** @public */
export interface SummaryCategoryModalOptions {
	/** Chat/note text used to auto-categorize (the raw conversation). */
	content: string;
	/** Default folder shown in the input (may be overridden / cleared). */
	defaultFolder: string;
	/** Preset whose model answers the auto-categorize call. */
	preset: Preset;
}

/** @public */
export interface SummaryCategoryResult {
	/** Target folder path; empty string means the vault root. */
	folder: string;
}

/**
 * Shown on every Summarize. Offers three ways to choose the target:
 *  1. type a folder manually,
 *  2. "No folder" → save at the vault root,
 *  3. "Auto-categorize" → ask the AI to fill the folder field.
 * Resolves with a `SummaryCategoryResult`, or `null` if cancelled.
 */
export class SummaryCategoryModal extends Modal {
	private value: string;
	private resolveFn: ((result: SummaryCategoryResult | null) => void) | null = null;
	private input!: TextComponent;
	private autoBtn!: ButtonComponent;

	constructor(
		app: App,
		private plugin: ChatSavePlugin,
		private options: SummaryCategoryModalOptions,
	) {
		super(app);
		this.value = options.defaultFolder;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Where to save?' });
		contentEl.createEl('p', {
			cls: 'chatsave-category-hint',
			text: 'Type a folder, leave empty for the vault root, or let the AI pick one.',
		});

		new Setting(contentEl)
			.setName('Folder')
			.setDesc('Empty = vault root')
			.addText((text) => {
				this.input = text;
				this.input.setValue(this.value);
				this.input.setPlaceholder(this.options.defaultFolder || 'vault root');
				this.input.onChange((value) => {
					this.value = value;
				});
				this.input.inputEl.addEventListener('keydown', (e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						this.confirm();
					}
				});
			});

		new Setting(contentEl)
			.addButton((button) => {
				this.autoBtn = button.setButtonText('Auto-categorize');
				this.autoBtn.onClick(() => void this.autoCategorize());
			})
			.addButton((button) =>
				button
					.setButtonText('No folder')
					.onClick(() => this.resolveRoot()),
			)
			.addButton((button) =>
				button.setButtonText('Summarize').setCta().onClick(() => this.confirm()),
			)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => this.cancel()),
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}

	ask(): Promise<SummaryCategoryResult | null> {
		return new Promise((resolve) => {
			this.resolveFn = resolve;
			this.open();
		});
	}

	private async autoCategorize(): Promise<void> {
		const content = this.options.content.trim();
		if (!content) {
			new Notice('Nothing to categorize.');
			return;
		}
		this.autoBtn.setDisabled(true);
		this.autoBtn.setButtonText('Categorizing…');
		try {
			const client = this.plugin.clientFor(this.options.preset);
			const folder = await categorizeToFolder(
				client,
				content,
				this.options.preset,
				undefined,
				this.plugin.settings.aiLanguage,
			);
			this.value = folder;
			this.input.setValue(folder);
		} catch (err) {
			const message =
				err instanceof AIRequestError
					? err.message
					: err instanceof Error
						? err.message
						: 'Unknown AI error';
			new Notice(`Auto-categorize failed: ${message}`);
		} finally {
			this.autoBtn.setDisabled(false);
			this.autoBtn.setButtonText('Auto-categorize');
			this.input.inputEl.focus();
		}
	}

	private confirm(): void {
		this.resolve({ folder: this.value.trim() });
		this.close();
	}

	private resolveRoot(): void {
		this.resolve({ folder: '' });
		this.close();
	}

	private cancel(): void {
		this.resolve(null);
		this.close();
	}

	private resolve(result: SummaryCategoryResult | null): void {
		if (this.resolveFn) {
			this.resolveFn(result);
			this.resolveFn = null;
		}
	}
}
