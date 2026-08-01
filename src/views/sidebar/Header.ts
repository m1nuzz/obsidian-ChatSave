import type { ChatSaveView } from '../ChatSaveView';

/**
 * Top bar of the ChatSave sidebar: preset selector + "New chat" button.
 */
export class Header {
	private view: ChatSaveView;
	private container: HTMLElement;
	private presetSelect!: HTMLSelectElement;

	constructor(view: ChatSaveView, container: HTMLElement) {
		this.view = view;
		this.container = container;
	}

	render(): void {
		const el = this.container.createDiv({ cls: 'chatsave-header' });

		this.presetSelect = el.createEl('select', { cls: 'chatsave-preset-select' });
		this.presetSelect.addEventListener('change', () => {
			const id = this.presetSelect.value;
			this.view.plugin.settings.activePresetId = id;
			void this.view.plugin.saveSettings();
		});

		const expandBtn = el.createEl('button', {
			text: '⛶',
			cls: 'chatsave-expand-btn',
		});
		expandBtn.setAttribute('aria-label', 'Expand to full screen (within Obsidian)');
		expandBtn.setAttribute('title', 'Expand to full screen');
		expandBtn.addEventListener('click', () => void this.view.expand());

		const newBtn = el.createEl('button', {
			text: 'New chat',
			cls: 'chatsave-new-btn',
		});
		newBtn.addEventListener('click', () => void this.view.newSession());

		this.renderPresets();
	}

	renderPresets(): void {
		if (!this.presetSelect) return;
		this.presetSelect.empty();
		const presets = this.view.plugin.settings.presets;
		for (const preset of presets) {
			const opt = this.presetSelect.createEl('option', {
				text: preset.name,
				value: preset.id,
			});
			if (preset.id === this.view.plugin.settings.activePresetId) {
				opt.selected = true;
			}
		}
		if (presets.length === 0) {
			this.presetSelect.createEl('option', {
				text: 'No preset — add in settings',
				value: '',
			});
		}
	}
}
