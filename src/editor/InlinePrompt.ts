/**
 * Small inline popover with a single text input and Submit. Esc closes,
 * Enter submits.
 */
export class InlinePrompt {
	private container: HTMLDivElement;
	private input: HTMLInputElement;
	private onSubmitCb: (text: string) => void;
	private onCloseCb: () => void;
	private closed = false;

	constructor(opts: {
		placeholder?: string;
		submitLabel?: string;
		x: number;
		y: number;
		onSubmit: (text: string) => void;
		onClose?: () => void;
	}) {
		this.onSubmitCb = opts.onSubmit;
		this.onCloseCb = opts.onClose ?? (() => undefined);

		this.container = document.body.createDiv({ cls: 'chatsave-popover' });
		this.container.style.left = `${opts.x}px`;
		this.container.style.top = `${opts.y}px`;

		this.input = this.container.createEl('input', {
			attr: {
				placeholder: opts.placeholder ?? 'Instruct the AI…',
				autocomplete: 'off',
			},
		});
		this.input.focus();

		const submit = this.container.createEl('button', {
			text: opts.submitLabel ?? 'Submit',
			cls: 'mod-cta',
		});

		this.input.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				this.submit();
			} else if (e.key === 'Escape') {
				this.close();
			}
		});
		submit.addEventListener('click', () => this.submit());
		this.input.addEventListener('blur', () => {
			// Delay so click on submit still registers.
			window.setTimeout(() => {
				if (!this.closed) this.close();
			}, 150);
		});
	}

	private submit(): void {
		const text = this.input.value.trim();
		if (!text) return;
		this.close();
		this.onSubmitCb(text);
	}

	close(): void {
		if (this.closed) return;
		this.closed = true;
		this.onCloseCb();
		this.container.remove();
	}
}
