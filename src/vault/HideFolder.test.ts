import { describe, expect, it, vi } from 'vitest';
import { HideFolder } from './HideFolder';

/** Build a fake App whose vault supports getConfig/setConfig. */
function makeApp(initial: unknown) {
	const state = { store: initial };
	const trigger = vi.fn();
	const app = {
		vault: {
			getConfig: (key: string) => (key === 'userIgnoreFilters' ? state.store : undefined),
			setConfig: (key: string, value: unknown) => {
				if (key === 'userIgnoreFilters') state.store = value;
			},
		},
		workspace: { trigger },
	} as never;
	return { app, store: state, trigger };
}

describe('HideFolder', () => {
	it('reads an array of ignore filters', () => {
		const { app } = makeApp(['/custom/', '/chatsave/']);
		const hide = new HideFolder(app);
		expect(hide.readIgnoreFilters()).toEqual(['/custom/', '/chatsave/']);
	});

	it('reads a single string as one filter', () => {
		const { app } = makeApp('/chatsave/');
		const hide = new HideFolder(app);
		expect(hide.readIgnoreFilters()).toEqual(['/chatsave/']);
	});

	it('returns an empty list for missing config', () => {
		const { app } = makeApp(undefined);
		const hide = new HideFolder(app);
		expect(hide.readIgnoreFilters()).toEqual([]);
	});

	it('enableHide appends the pattern once and preserves user entries', () => {
		const { app, store, trigger } = makeApp(['/custom/']);
		const hide = new HideFolder(app);
		hide.enableHide('chatsave');
		expect(store.store).toEqual(['/custom/', '/chatsave/']);
		expect(trigger).toHaveBeenCalledWith('config-changed');
	});

	it('enableHide does not duplicate an existing pattern', () => {
		const { app, store } = makeApp(['/chatsave/']);
		const hide = new HideFolder(app);
		hide.enableHide('chatsave');
		expect(store.store).toEqual(['/chatsave/']);
	});

	it('normalizes folder slashes into a pattern', () => {
		const { app, store } = makeApp([]);
		const hide = new HideFolder(app);
		hide.enableHide('/chatsave/');
		expect(store.store).toEqual(['/chatsave/']);
	});

	it('disableHide removes only the matching pattern', () => {
		const { app, store } = makeApp(['/chatsave/', '/custom/']);
		const hide = new HideFolder(app);
		hide.disableHide('chatsave');
		expect(store.store).toEqual(['/custom/']);
	});

	it('restoreUserList writes back the exact snapshot list', () => {
		const { app, store } = makeApp(['/a/', '/b/']);
		const hide = new HideFolder(app);
		hide.snapshot();
		hide.enableHide('chatsave');
		expect(store.store).toEqual(['/a/', '/b/', '/chatsave/']);
		hide.restoreUserList();
		expect(store.store).toEqual(['/a/', '/b/']);
	});

	it('enableHide with an empty folder is a no-op', () => {
		const { app, store } = makeApp([]);
		const hide = new HideFolder(app);
		hide.enableHide('///');
		expect(store.store).toEqual([]);
	});
});
