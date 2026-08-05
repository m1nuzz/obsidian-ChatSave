import { ItemView, WorkspaceLeaf } from 'obsidian';
import type ChatSavePlugin from '../main';
import type { ChatSession } from '../types/data-contracts';
import { Header } from './sidebar/Header';
import { SessionList } from './sidebar/SessionList';
import { Composer } from './sidebar/Composer';
import { PinBar } from './sidebar/PinBar';
import { MessageThread } from './sidebar/MessageThread';

export const VIEW_TYPE_CHATSAVE = 'chatsave-view';

export class ChatSaveView extends ItemView {
	plugin: ChatSavePlugin;
	private header!: Header;
	private sessionList!: SessionList;
	private composer!: Composer;
	private pinBar!: PinBar;
	private messageThread!: MessageThread;
	private activeSession: ChatSession | null = null;
	private draftKey = '';

	getViewType(): string {
		return VIEW_TYPE_CHATSAVE;
	}

	getDisplayText(): string {
		return 'ChatSave';
	}

	getIcon(): string {
		return 'message-square';
	}

	constructor(leaf: WorkspaceLeaf, plugin: ChatSavePlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1] as HTMLElement;
		container.empty();
		container.addClass('chatsave-sidebar');

		this.header = new Header(this, container);
		this.pinBar = new PinBar(this, container);
		this.sessionList = new SessionList(this, container);
		this.messageThread = new MessageThread(this, container);
		this.composer = new Composer(this, container);

		this.header.render();
		this.pinBar.render();
		await this.sessionList.render();
		this.messageThread.render();
		this.composer.render();

		await this.restoreLastActive();
	}

	async onClose(): Promise<void> {
		this.messageThread?.destroy?.();
		this.composer?.saveDraft?.();
	}

	async restoreLastActive(): Promise<void> {
		const lastId = this.plugin.settings.activeSessionId;
		if (lastId) {
			const session = await this.plugin.store.loadById(lastId);
			if (session && !session.archived) {
				this.setActiveSession(session);
				return;
			}
		}
		const list = await this.plugin.store.list();
		if (list.length > 0) {
			const first = list[0];
			if (first) {
				const session = await this.plugin.store.loadById(first.sessionId);
				if (session) this.setActiveSession(session);
			}
		}
	}

	setActiveSession(session: ChatSession): void {
		this.activeSession = session;
		this.plugin.settings.activeSessionId = session.id;
		void this.plugin.saveSettings();
		this.composer.setSession(session);
		this.pinBar.update(session);
		this.messageThread.setSession(session);
		this.sessionList.highlight(session.id);
	}

	/** Clear the active session (e.g. the last one was deleted). */
	clearActiveSession(): void {
		this.activeSession = null;
		this.plugin.settings.activeSessionId = undefined;
		void this.plugin.saveSettings();
		this.composer.clearSession();
		this.pinBar.clear();
		this.messageThread.setSession(null);
	}

	getActiveSession(): ChatSession | null {
		return this.activeSession;
	}

	async newSession(): Promise<void> {
		const session = await this.plugin.store.create({
			title: 'New chat',
			model: this.plugin.settings.defaultModel,
			presetId: this.plugin.getActivePreset()?.id,
		});
		this.setActiveSession(session);
		await this.sessionList.render();
	}

	/** Update the message thread from the active session (after appends). */
	refreshMessages(): void {
		this.messageThread.setSession(this.activeSession);
	}

	/** Stream a delta into the last AI bubble. */
	streamDelta(content: string): void {
		this.messageThread.updateLastAssistant(content);
	}

	/**
	 * True when this view instance lives in the right sidebar (as opposed to
	 * the main workspace area after expanding to full screen).
	 */
	isInSidebar(): boolean {
		return this.leaf.getRoot() === this.plugin.app.workspace.rightSplit;
	}

	/**
	 * Toggle between the right sidebar and the main workspace area. The header
	 * button reflects the current state so it can always bring the chat back.
	 */
	async toggleFullscreen(): Promise<void> {
		if (this.isInSidebar()) {
			await this.expand();
		} else {
			await this.collapseToSidebar();
		}
	}

	/**
	 * Expand the chat to fill the main workspace area (not an OS window).
	 * Opens the same view in a main-area leaf and detaches the sidebar leaf.
	 */
	async expand(): Promise<void> {
		const { workspace } = this.plugin.app;
		const mainLeaf = workspace.getLeaf(true);
		await mainLeaf.setViewState({ type: VIEW_TYPE_CHATSAVE, active: true });
		workspace.setActiveLeaf(mainLeaf, { focus: true });
		if (this.leaf) {
			this.leaf.detach();
		}
	}

	/** Move the chat back into the right sidebar (from full screen). */
	async collapseToSidebar(): Promise<void> {
		const { workspace } = this.plugin.app;
		const leaf = workspace.getRightLeaf(false);
		if (!leaf) return;
		await leaf.setViewState({ type: VIEW_TYPE_CHATSAVE, active: true });
		workspace.setActiveLeaf(leaf, { focus: true });
		workspace.rightSplit?.expand();
		if (this.leaf && this.leaf !== leaf) {
			this.leaf.detach();
		}
	}

	async refreshList(): Promise<void> {
		await this.sessionList.render();
	}

	/** Re-render chrome that depends on settings (e.g. the preset dropdown). */
	refreshSettings(): void {
		this.header?.renderPresets();
	}

	async saveDraft(): Promise<void> {
		this.composer?.saveDraft?.();
	}
}
