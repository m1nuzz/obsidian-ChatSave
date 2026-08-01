/** Serialize per-file async operations so rapid writes never last-write-win. */
export function createMutex() {
	let tail: Promise<unknown> = Promise.resolve();
	return {
		run<T>(fn: () => Promise<T>): Promise<T> {
			const next = tail.then(fn, fn);
			tail = next.catch(() => undefined);
			return next;
		},
	};
}
