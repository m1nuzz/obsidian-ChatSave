import { App, Modal, Setting } from 'obsidian';

/** @public */
export interface PromptModalOptions {
	title: string;
	placeholder?: string;
	initialValue?: string;
	okLabel?: string;
}

/**
 * Minimal replacement for `window.prompt()`. Use it for inline rename /
 * folder-pick flows instead of the browser prompt so the modal matches
 * Obsidian's look and feels consistent on mobile.
 */
export class PromptModal extends Modal {
	private value: string;
	private resolveFn: ((result: string | null) => void) | null = null;

	constructor(
		app: App,
		private options: PromptModalOptions,
	) {
		super(app);
		this.value = options.initialValue ?? '';
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: this.options.title });

		new Setting(contentEl).addText((input) => {
			input
				.setPlaceholder(this.options.placeholder ?? '')
				.setValue(this.value)
				.onChange((value) => {
					this.value = value;
				});
			const inputEl = input.inputEl;
			inputEl.select();
			inputEl.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					this.confirm();
				}
			});
			inputEl.focus();
		});

		new Setting(contentEl)
			.addButton((button) =>
				button
					.setButtonText(this.options.okLabel ?? 'OK')
					.setCta()
					.onClick(() => this.confirm()),
			)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => this.cancel()),
			);
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** Resolves with the trimmed input, or `null` if cancelled. */
	ask(): Promise<string | null> {
		return new Promise((resolve) => {
			this.resolveFn = resolve;
			this.open();
		});
	}

	private confirm(): void {
		this.resolve(this.value.trim());
		this.close();
	}

	private cancel(): void {
		this.resolve(null);
		this.close();
	}

	private resolve(result: string | null): void {
		if (this.resolveFn) {
			this.resolveFn(result);
			this.resolveFn = null;
		}
	}
}

/** @public */
export interface ConfirmModalOptions {
	title: string;
	message: string;
	confirmLabel?: string;
}

/**
 * Minimal replacement for `window.confirm()`. Resolves `true` when the user
 * confirms, `false` otherwise.
 */
export class ConfirmModal extends Modal {
	private resolveFn: ((value: boolean) => void) | null = null;
	private keyHandler: ((e: KeyboardEvent) => void) | null = null;

	constructor(
		app: App,
		private options: ConfirmModalOptions,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: this.options.title });
		contentEl.createEl('p', { text: this.options.message });

		this.keyHandler = (e: KeyboardEvent) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				this.confirm();
			} else if (e.key === 'Escape') {
				e.preventDefault();
				this.cancel();
			}
		};
		contentEl.addEventListener('keydown', this.keyHandler);

		new Setting(contentEl)
			.addButton((button) =>
				button
					.setButtonText(this.options.confirmLabel ?? 'OK')
					.setWarning()
					.onClick(() => this.confirm()),
			)
			.addButton((button) =>
				button.setButtonText('Cancel').onClick(() => this.cancel()),
			);
	}

	onClose(): void {
		if (this.keyHandler) {
			this.contentEl.removeEventListener('keydown', this.keyHandler);
			this.keyHandler = null;
		}
		this.contentEl.empty();
	}

	ask(): Promise<boolean> {
		return new Promise((resolve) => {
			this.resolveFn = resolve;
			this.open();
		});
	}

	private confirm(): void {
		this.resolve(true);
		this.close();
	}

	private cancel(): void {
		this.resolve(false);
		this.close();
	}

	private resolve(value: boolean): void {
		if (this.resolveFn) {
			this.resolveFn(value);
			this.resolveFn = null;
		}
	}
}
