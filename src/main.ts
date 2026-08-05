import { Editor, MarkdownView, Notice, Plugin, WorkspaceLeaf, type EditorPosition } from 'obsidian';
import { AIClient } from './ai/AIClient';
import type { ModelInfo } from './ai/types';
import { SessionStore } from './session/SessionStore';
import { ChatSaveView, VIEW_TYPE_CHATSAVE } from './views/ChatSaveView';
import {
	ChatSaveSettingTab,
	mergeSettings,
} from './settings';
import type { PluginSettings, Preset, ChatSession } from './types/data-contracts';
import { HideFolder } from './vault/HideFolder';
import { registerEditorExtensions } from './editor/registerEditorExtensions';

export default class ChatSavePlugin extends Plugin {
	settings!: PluginSettings;
	store!: SessionStore;
	hideFolder!: HideFolder;
	/** One client per preset, created on demand. */
	private clients = new Map<string, AIClient>();
	lastEditor!: Editor;

	async onload() {
		const loaded = (await this.loadData()) as Partial<PluginSettings> | undefined;
		this.settings = mergeSettings(loaded);
		await this.saveData(this.settings);

		this.store = new SessionStore(this.app, this.settings);
		this.hideFolder = new HideFolder(this.app);

		await this.refreshFolderHide();

		this.addRibbonIcon('message-square', 'ChatSave', () => {
			void this.activateView();
		});

		this.registerView(
			VIEW_TYPE_CHATSAVE,
			(leaf: WorkspaceLeaf) => new ChatSaveView(leaf, this),
		);

		this.addCommand({
			id: 'open-chat',
			name: 'Open chat',
			callback: () => void this.activateView(),
		});

		this.addSettingTab(new ChatSaveSettingTab(this.app, this));

		this.registerEditorExtensions();

		this.app.workspace.onLayoutReady(() => {
			void this.activateView();
		});
	}

	onunload(): void {
		this.hideFolder?.restoreUserList();
	}

	async refreshFolderHide(): Promise<void> {
		if (!this.settings.hideSessionFolder) {
			this.hideFolder.disableHide(this.settings.sessionFolder);
			return;
		}
		this.hideFolder.snapshot();
		this.hideFolder.enableHide(this.settings.sessionFolder);
	}

	/** Open (or reveal) the ChatSave view in the main workspace area. */
	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_CHATSAVE)[0];
		if (!leaf) {
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({ type: VIEW_TYPE_CHATSAVE, active: true });
		}
		workspace.setActiveLeaf(leaf, { focus: true });
	}

	/** Get (creating if needed) an AIClient for a preset's current config. */
	clientFor(preset: Preset): AIClient {
		const key = `${preset.baseUrl}\u0000${preset.apiKey}`;
		let client = this.clients.get(key);
		if (!client) {
			client = new AIClient({ baseUrl: preset.baseUrl, apiKey: preset.apiKey });
			this.clients.set(key, client);
		}
		return client;
	}

	clearClients(): void {
		this.clients.clear();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.refreshOpenViews();
	}

	/** Notify every open ChatSave view that settings changed (e.g. presets). */
	private refreshOpenViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CHATSAVE)) {
			if (leaf.view instanceof ChatSaveView) {
				leaf.view.refreshSettings();
			}
		}
	}

	/** Live fetch of `GET {baseUrl}/models` for a preset. */
	async fetchModels(preset: Preset): Promise<ModelInfo[]> {
		const client = this.clientFor(preset);
		return client.listModels();
	}

	/** Quick connectivity check against the preset's endpoint. */
	async testEndpoint(preset: Preset): Promise<{ ok: boolean; message: string }> {
		const client = this.clientFor(preset);
		try {
			const models = await client.listModels();
			return { ok: true, message: `Connected (${models.length} models)` };
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			return { ok: false, message };
		}
	}

	getActivePreset(): Preset | undefined {
		return this.settings.presets.find(
			(p) => p.id === this.settings.activePresetId,
		);
	}

	/** T10: `/ai <instruction>` flow — patch the active note. */
	async runAiPatch(instruction: string): Promise<void> {
		const { runPatchOnActiveNote } = await import('./editor/SelectionPatchFlow');
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (!view) {
			this.notify('Open a note to edit it with AI.');
			return;
		}
		await runPatchOnActiveNote(this, view, instruction);
	}

	/** T09: Summarize-to-File workflow. */
	async runSummarize(session: ChatSession, preset: Preset): Promise<void> {
		const { runSummarizeFlow } = await import('./session/SummarizeFlow');
		await runSummarizeFlow(this, session, preset);
	}

	/** Summarize-to-Clipboard workflow: copies the summary, creates no file. */
	async runSummarizeToClipboard(session: ChatSession, preset: Preset): Promise<void> {
		const { runSummarizeToClipboard } = await import('./session/SummarizeFlow');
		await runSummarizeToClipboard(this, session, preset);
	}

	/** Get the Obsidian Editor from a CM6 editor view (T11/T12). */
	getObsidianEditor: (cmView: import('@codemirror/view').EditorView) => Editor | null =
		() => null;

	/** Convert a character offset to an EditorPosition (T12). */
	offsetToPos: (editor: Editor, offset: number) => EditorPosition = (editor, offset) => {
		const text = editor.getValue();
		let line = 0;
		let ch = 0;
		for (let i = 0; i < Math.min(offset, text.length); i++) {
			if (text[i] === '\n') {
				line += 1;
				ch = 0;
			} else {
				ch += 1;
			}
		}
		return { line, ch };
	};

	private registerEditorExtensions(): void {
		registerEditorExtensions(this);
	}

	notify(message: string, timeout = 3000): void {
		new Notice(message, timeout);
	}
}
