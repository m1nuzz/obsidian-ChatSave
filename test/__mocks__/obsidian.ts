import { vi } from 'vitest';

/**
 * A minimal stand-in for the `obsidian` module. The real package ships only
 * type definitions (no runtime code), so any module under test that imports
 * from 'obsidian' needs these stubs at runtime.
 */

export const App = class App {};
export const Plugin = class Plugin {
	registerEvent() {}
	registerDomEvent() {}
	registerInterval() {}
	registerEditorExtension() {}
	loadData = vi.fn(async () => undefined);
	saveData = vi.fn(async () => undefined);
	addCommand() {}
	addRibbonIcon() {}
	addSettingTab() {}
	registerView() {}
};
export const PluginSettingTab = class PluginSettingTab {
	app: App;
	constructor(app: App) {
		this.app = app;
	}
};
export const Setting = class Setting {
	constructor(containerEl: HTMLElement) {
		containerEl;
	}
	setName() {
		return this;
	}
	setDesc() {
		return this;
	}
	setHeading() {
		return this;
	}
	addText() {
		return this;
	}
	addToggle() {
		return this;
	}
	addSlider() {
		return this;
	}
	addDropdown() {
		return this;
	}
	addButton() {
		return this;
	}
	addTextArea() {
		return this;
	}
};
export const Modal = class Modal {
	app: App;
	constructor(app: App) {
		this.app = app;
	}
	contentEl = document.createElement('div');
	open() {}
	close() {}
};
export const Notice = class Notice {};
export const setIcon = () => {};
export const ItemView = class ItemView {};
export const WorkspaceLeaf = class WorkspaceLeaf {};
export const MarkdownView = class MarkdownView {
	editor: Editor | null = null;
};
export const TFile = class TFile {
	path: string;
	basename: string;
	extension: string;
	constructor(path = 'file.md') {
		this.path = path;
		this.basename = path.split('/').pop()?.replace(/\.md$/, '') ?? 'file';
		this.extension = 'md';
	}
};
export const TFolder = class TFolder {
	path: string;
	constructor(path = 'folder') {
		this.path = path;
	}
};
export const Editor = class Editor {};
