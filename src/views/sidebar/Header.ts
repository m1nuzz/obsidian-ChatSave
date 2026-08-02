import { setIcon } from 'obsidian';
import type { ChatSaveView } from '../ChatSaveView';

/**
 * Top bar of the ChatSave sidebar: preset selector + fullscreen toggle +
 * "New chat" button. The fullscreen button reflects the current location
 * (sidebar vs main area) so it can always move the chat back.
 */
export class Header {
	private view: ChatSaveView;
	private container: HTMLElement;
	private presetSelect!: HTMLSelectElement;
	private expandBtn!: HTMLButtonElement;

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

		this.expandBtn = el.createEl('button', {
			cls: 'chatsave-expand-btn',
		});
		this.expandBtn.addEventListener('click', () => void this.view.toggleFullscreen());
		this.renderExpandIcon();

		const newBtn = el.createEl('button', {
			text: 'New chat',
			cls: 'chatsave-new-btn',
		});
		newBtn.addEventListener('click', () => void this.view.newSession());

		this.renderPresets();
	}

	/** Icon + tooltip depend on whether the view is in the sidebar or expanded. */
	private renderExpandIcon(): void {
		const inSidebar = this.view.isInSidebar();
		this.expandBtn.empty();
		setIcon(this.expandBtn, inSidebar ? 'maximize-2' : 'panel-right');
		this.expandBtn.setAttribute(
			'aria-label',
			inSidebar ? 'Expand to full screen' : 'Move back to sidebar',
		);
		this.expandBtn.title = inSidebar ? 'Expand to full screen' : 'Move back to sidebar';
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
