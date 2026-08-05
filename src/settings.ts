import { App, PluginSettingTab, Setting } from 'obsidian';
import type ChatSavePlugin from './main';
import type { PluginSettings, Preset } from './types/data-contracts';

/** Known provider base URLs for the endpoint quick-pick. */
export const PROVIDER_ENDPOINTS: Record<Exclude<Preset['provider'], undefined>, string> = {
	openai: 'https://api.openai.com/v1',
	gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
	claude: 'https://api.anthropic.com/v1',
	groq: 'https://api.groq.com/openai/v1',
	cerebras: 'https://api.cerebras.ai/v1',
	custom: '',
};

/** Infer which provider a base URL belongs to, else `custom`. */
export function detectProvider(baseUrl: string): Preset['provider'] {
	const url = baseUrl.toLowerCase();
	if (url.includes('openai.com')) return 'openai';
	if (url.includes('googleapis.com') || url.includes('generativelanguage')) {
		return 'gemini';
	}
	if (url.includes('anthropic.com')) return 'claude';
	if (url.includes('groq.com')) return 'groq';
	if (url.includes('cerebras.ai')) return 'cerebras';
	return 'custom';
}

export const DEFAULT_SETTINGS: PluginSettings = {
	sessionFolder: 'chatsave',
	hideSessionFolder: true,
	sessionFileNameTemplate: '{id} {title}.md',
	presets: [],
	activePresetId: '',
	activeSessionId: undefined,
	defaultModel: 'gpt-4o-mini',
	systemPrompt: 'You are a helpful assistant embedded in Obsidian.',
	streamResponses: true,
	maxHistoryMessages: 12,
	aiLanguage: 'English',
	summaryFolder: 'AI',
	pinLinkTemplate: '[[{id} {title}]]',
	showSelectionToolbar: true,
	showCursorButton: true,
	cursorButtonPosition: 'eol',
	showAiModeButton: true,
	showSummarizeButton: true,
	showCopyAllButton: true,
	showSummarizeClipboardButton: true,
};

/**
 * Merge settings loaded from disk onto the defaults. Missing keys fall back to
 * defaults; user-provided arrays (presets) are preserved in full.
 */
export function mergeSettings(
	loaded: Partial<PluginSettings> | undefined,
	defaults: PluginSettings = DEFAULT_SETTINGS,
): PluginSettings {
	if (!loaded) {
		return structuredClone(defaults);
	}
	const merged: PluginSettings = {
		...structuredClone(defaults),
		...loaded,
	};
	merged.presets = Array.isArray(loaded.presets)
		? loaded.presets.filter((p) => p && typeof p.id === 'string')
		: structuredClone(defaults.presets);
	return merged;
}

export class ChatSaveSettingTab extends PluginSettingTab {
	plugin: ChatSavePlugin;

	constructor(app: App, plugin: ChatSavePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		this.renderGeneral(containerEl);
		this.renderPresets(containerEl);
	}

	private renderGeneral(containerEl: HTMLElement): void {
		new Setting(containerEl).setName('Storage').setHeading();

		new Setting(containerEl)
			.setName('Session folder')
			.setDesc('Folder where chat sessions are stored. Hidden from the file explorer.')
			.addText((text) =>
				text
					.setValue(this.plugin.settings.sessionFolder)
					.onChange(async (value) => {
						this.plugin.settings.sessionFolder = value.trim() || 'chatsave';
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Hide session folder')
			.setDesc('Keep the session folder hidden via Obsidian’s excluded-files mechanism.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.hideSessionFolder)
					.onChange(async (value) => {
						this.plugin.settings.hideSessionFolder = value;
						await this.plugin.saveSettings();
						await this.plugin.refreshFolderHide();
					}),
			);

		new Setting(containerEl).setName('Summary output').setHeading();

		new Setting(containerEl)
			.setName('Default summary folder')
			.setDesc('Pre-filled folder when summarizing. You can change it or pick “no folder” each time.')
			.addText((text) =>
				text
					.setValue(this.plugin.settings.summaryFolder)
					.onChange(async (value) => {
						this.plugin.settings.summaryFolder = value.trim() || 'AI';
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName('Chat behaviour').setHeading();

		new Setting(containerEl)
			.setName('Stream responses')
			.setDesc('Paint assistant responses token-by-token while generating.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.streamResponses)
					.onChange(async (value) => {
						this.plugin.settings.streamResponses = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Max history messages')
			.setDesc('How many prior messages are sent to the model as context.')
			.addSlider((slider) =>
				slider
					.setLimits(2, 60, 2)
					.setValue(this.plugin.settings.maxHistoryMessages)
					.setDynamicTooltip()
					.onChange(async (value) => {
						this.plugin.settings.maxHistoryMessages = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('AI note language')
			.setDesc('Language the AI should write summaries and notes in.')
			.addDropdown((dropdown) => {
				const languages = [
					'Auto',
					'English',
					'Russian',
					'German',
					'French',
					'Spanish',
					'Italian',
					'Portuguese',
					'Dutch',
					'Polish',
					'Ukrainian',
					'Japanese',
					'Chinese',
					'Korean',
				];
				for (const lang of languages) {
					dropdown.addOption(lang, lang);
				}
				dropdown.setValue(this.plugin.settings.aiLanguage);
				dropdown.onChange(async (value) => {
					this.plugin.settings.aiLanguage = value;
					await this.plugin.saveSettings();
				});
			});

		new Setting(containerEl).setName('Composer buttons').setHeading();
		new Setting(containerEl)
			.setName('Show AI mode toggle')
			.setDesc('Show the "AI mode" switch under the chat input.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showAiModeButton)
					.onChange(async (value) => {
						this.plugin.settings.showAiModeButton = value;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName('Show "summarize to file"')
			.setDesc('Show the "summarize to file" button under the chat input.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showSummarizeButton)
					.onChange(async (value) => {
						this.plugin.settings.showSummarizeButton = value;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName('Show "summarize to clipboard"')
			.setDesc('Show the "summarize to clipboard" button under the chat input.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showSummarizeClipboardButton)
					.onChange(async (value) => {
						this.plugin.settings.showSummarizeClipboardButton = value;
						await this.plugin.saveSettings();
					}),
			);
		new Setting(containerEl)
			.setName('Show "copy all messages"')
			.setDesc('Show the "copy all messages" button under the chat input.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showCopyAllButton)
					.onChange(async (value) => {
						this.plugin.settings.showCopyAllButton = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl).setName('Editor integration').setHeading();

		new Setting(containerEl)
			.setName('Show selection toolbar')
			.setDesc('Show a floating “AI” button when text is selected in a note.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showSelectionToolbar)
					.onChange(async (value) => {
						this.plugin.settings.showSelectionToolbar = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Show Cursor button')
			.setDesc('Show an inline ✨ button at the end of the line to continue writing.')
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.showCursorButton)
					.onChange(async (value) => {
						this.plugin.settings.showCursorButton = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName('Cursor button position')
			.setDesc('Where the continuation button appears.')
			.addDropdown((dropdown) =>
				dropdown
					.addOption('eol', 'End of line')
					.addOption('eob', 'End of block')
					.setValue(this.plugin.settings.cursorButtonPosition)
					.onChange(async (value) => {
						this.plugin.settings.cursorButtonPosition = value as 'eol' | 'eob';
						await this.plugin.saveSettings();
					}),
			);
	}

	private renderPresets(containerEl: HTMLElement): void {
		new Setting(containerEl).setName('Presets').setHeading();

		const listEl = containerEl.createDiv({ cls: 'chatsave-preset-list' });

		const rerender = () => {
			listEl.empty();
			const presets = this.plugin.settings.presets;
			if (presets.length === 0) {
				listEl.createEl('p', {
					text: 'No presets yet. Add one to start chatting.',
					cls: 'chatsave-muted',
				});
			}
			for (const preset of presets) {
				this.renderPresetRow(listEl, preset, rerender);
			}
		};

		new Setting(containerEl)
			.setName('New preset')
			.setDesc('Create a new named bundle of base URL, API key and model.')
			.addButton((button) =>
				button
					.setButtonText('+ new preset')
					.setCta()
					.onClick(async () => {
						const preset: Preset = {
							id: crypto.randomUUID(),
							name: 'New preset',
							baseUrl: 'https://api.openai.com/v1',
							apiKey: '',
							model: this.plugin.settings.defaultModel,
						};
						this.plugin.settings.presets.push(preset);
						if (!this.plugin.getActivePreset()) {
							this.plugin.settings.activePresetId = preset.id;
						}
						await this.plugin.saveSettings();
						rerender();
					}),
			);

		rerender();
	}

	private renderPresetRow(
		containerEl: HTMLElement,
		preset: Preset,
		rerender: () => void,
	): void {
		const isActive = preset.id === this.plugin.settings.activePresetId;
		const section = containerEl.createDiv({ cls: 'chatsave-preset-row' });
		const heading = section.createDiv({ cls: 'chatsave-preset-heading' });
		let presetProviderDropdown:
			| import('obsidian').DropdownComponent
			| undefined;

		const nameEl = heading.createEl('strong', {
			text: isActive ? `${preset.name} (active)` : preset.name,
		});
		heading.createDiv({
			cls: 'chatsave-preset-actions',
		});

		const updateHeading = () => {
			nameEl.setText(
				preset.id === this.plugin.settings.activePresetId
					? `${preset.name} (active)`
					: preset.name,
			);
		};

		new Setting(section)
			.setName('Name')
			.addText((text) =>
				text
					.setValue(preset.name)
					.onChange(async (value) => {
						preset.name = value.trim() || 'Untitled preset';
						updateHeading();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(section)
			.setName('Base URL')
			.setDesc('Pick a provider to auto-fill the endpoint, or type a custom one.')
			.addDropdown((dropdown) => {
				dropdown
					.addOption('openai', 'OpenAI')
					.addOption('gemini', 'Gemini')
					.addOption('claude', 'Claude')
					.addOption('groq', 'Groq')
					.addOption('cerebras', 'Cerebras')
					.addOption('custom', 'Custom')
					.setValue(detectProvider(preset.baseUrl) ?? 'custom')
					.onChange(async (value) => {
						if (value === 'custom') return;
						const provider = value as Exclude<Preset['provider'], undefined>;
						preset.provider = provider;
						preset.baseUrl = PROVIDER_ENDPOINTS[provider] ?? '';
						await this.plugin.saveSettings();
						rerender();
					});
				presetProviderDropdown = dropdown;
			})
			.addText((text) =>
				text
					.setPlaceholder('https://api.openai.com/v1')
					.setValue(preset.baseUrl)
					.onChange(async (value) => {
						preset.baseUrl = value.trim();
						preset.provider = detectProvider(value) ?? 'custom';
						presetProviderDropdown?.setValue(preset.provider);
						await this.plugin.saveSettings();
					}),
			)
			.addButton((button) =>
				button
					.setButtonText('Test endpoint')
					.setWarning()
					.onClick(async () => {
						const result = await this.plugin.testEndpoint(preset);
						new (await import('obsidian')).Notice(
							result.ok
								? `Endpoint OK: ${result.message}`
								: `Endpoint failed: ${result.message}`,
						);
					}),
			);

		new Setting(section)
			.setName('API key')
			.setDesc('Stored locally in plugin data.json. Never logged.')
			.addText((text) => {
				text.inputEl.type = 'password';
				text.setPlaceholder('sk-…')
					.setValue(preset.apiKey)
					.onChange(async (value) => {
						preset.apiKey = value.trim();
						await this.plugin.saveSettings();
					});
			});

		new Setting(section)
			.setName('Model')
			.setDesc('Model ID sent to the API. You can type a custom ID not in the list.')
			.addText((text) =>
				text
					.setPlaceholder('gpt-4o-mini')
					.setValue(preset.model)
					.onChange(async (value) => {
						preset.model = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(section)
			.setName('System prompt')
			.setDesc('Optional per-preset system prompt (overrides the default).')
			.addTextArea((text) =>
				text
					.setValue(preset.systemPrompt ?? '')
					.onChange(async (value) => {
						preset.systemPrompt = value;
						await this.plugin.saveSettings();
					}),
			);

		const rowActions = section.createDiv({ cls: 'chatsave-preset-actions' });

		new Setting(rowActions)
			.setName('Set as active')
			.addButton((button) =>
				button
					.setButtonText(isActive ? 'Active' : 'Set as active')
					.setCta()
					.setDisabled(isActive)
					.onClick(async () => {
						this.plugin.settings.activePresetId = preset.id;
						await this.plugin.saveSettings();
						rerender();
					}),
			);

		new Setting(rowActions)
			.setName('Fetch models')
			.setDesc(
				preset.cachedAt
					? `Last fetched: ${new Date(preset.cachedAt).toLocaleString()}`
					: 'Query GET {baseUrl}/models',
			)
			.addButton((button) =>
				button
					.setButtonText('Fetch models')
					.onClick(async () => {
						try {
							const models = await this.plugin.fetchModels(preset);
							preset.cachedModels = models;
							preset.cachedAt = new Date().toISOString();
							await this.plugin.saveSettings();
							new (await import('obsidian')).Notice(
								`Fetched ${models.length} models`,
							);
						} catch (err) {
							const message =
								err instanceof Error ? err.message : String(err);
							new (await import('obsidian')).Notice(`Failed to fetch models: ${message}`);
						}
						rerender();
					}),
			);

		new Setting(rowActions)
			.setName('Delete preset')
			.addButton((button) =>
				button
					.setButtonText('Delete')
					.setWarning()
					.onClick(async () => {
						this.plugin.settings.presets = this.plugin.settings.presets.filter(
							(p) => p.id !== preset.id,
						);
						if (this.plugin.settings.activePresetId === preset.id) {
							this.plugin.settings.activePresetId = '';
						}
						await this.plugin.saveSettings();
						rerender();
					}),
			);
	}
}
