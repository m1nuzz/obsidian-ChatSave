import type { App } from 'obsidian';

/** Obsidian's `userIgnoreFilters` config key. */
const USER_IGNORE_FILTERS = 'userIgnoreFilters';

/** Runtime config accessor that exists on Vault but is missing from the type defs. */
interface ConfigurableVault {
	getConfig(key: string): unknown;
	setConfig(key: string, value: unknown): void;
}

function patternForFolder(folder: string): string {
	const trimmed = folder.replace(/^\/+|\/+$/g, '');
	if (!trimmed) return '';
	return `/${trimmed}/`;
}

/**
 * Hides the session folder from Obsidian's File Explorer, Quick Switcher,
 * search and graph using the same `userIgnoreFilters` mechanism as the
 * "Excluded files" setting. The user's existing manual entries are preserved
 * and restored on unload.
 */
export class HideFolder {
	private app: App;
	private originalList: string[] = [];

	constructor(app: App) {
		this.app = app;
	}

	private get config(): ConfigurableVault {
		return this.app.vault as unknown as ConfigurableVault;
	}

	/** Read the current ignore list (string or array form). */
	readIgnoreFilters(): string[] {
		const cfg = this.config.getConfig(USER_IGNORE_FILTERS);
		if (Array.isArray(cfg)) {
			return (cfg as unknown as string[]).filter(
				(x) => typeof x === 'string',
			);
		}
		if (typeof cfg === 'string') return [cfg];
		return [];
	}

	/** Record the current list so `restoreUserList` can put it back exactly. */
	snapshot(): void {
		this.originalList = this.readIgnoreFilters();
	}

	/** Add the hide pattern for `folder` to the ignore list. */
	enableHide(folder: string): void {
		const pattern = patternForFolder(folder);
		if (!pattern) return;
		const current = this.readIgnoreFilters();
		if (!current.includes(pattern)) {
			current.push(pattern);
		}
		this.write(current);
	}

	/** Remove the hide pattern for `folder` from the ignore list. */
	disableHide(folder: string): void {
		const pattern = patternForFolder(folder);
		const current = this.readIgnoreFilters();
		const next = current.filter((p) => p !== pattern);
		this.write(next);
	}

	/** Restore the exact list captured by `snapshot()`. */
	restoreUserList(): void {
		this.write(this.originalList);
	}

	private write(list: string[]): void {
		this.config.setConfig(USER_IGNORE_FILTERS, list);
		this.app.workspace.trigger('config-changed');
	}
}
