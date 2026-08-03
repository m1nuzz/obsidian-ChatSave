/**
 * Thin progress bar pinned to the bottom of the screen. Used to show
 * summarization progress without covering the chat.
 */
export class ProgressBar {
	private el: HTMLElement;
	private fill: HTMLElement;
	private label: HTMLElement;
	private percent = 0;
	private text = '';

	constructor() {
		this.el = document.body.createDiv({ cls: 'chatsave-progress' });
		const track = this.el.createDiv({ cls: 'chatsave-progress-fill-wrap' });
		this.fill = track.createDiv({ cls: 'chatsave-progress-fill' });
		this.label = this.el.createDiv({ cls: 'chatsave-progress-label' });
		this.setProgress(0);
	}

	/** 0..100. */
	setProgress(percent: number): void {
		const clamped = Math.max(0, Math.min(100, percent));
		this.fill.style.width = `${clamped}%`;
		this.percent = clamped;
		this.renderLabel();
	}

	/** Sets the prefix text shown before the percentage (e.g. "Summarizing…"). */
	setText(text: string): void {
		this.text = text;
		this.renderLabel();
	}

	private renderLabel(): void {
		this.label.setText(
			`${this.text}${this.text ? ' ' : ''}${Math.round(this.percent)}%`,
		);
	}

	remove(): void {
		this.el.remove();
	}
}
