import { describe, expect, it } from 'vitest';
import { createMutex } from './mutex';

describe('createMutex', () => {
	it('serializes async operations in call order', async () => {
		const order: string[] = [];
		const mutex = createMutex();

		const a = mutex.run(async () => {
			order.push('a-start');
			await new Promise((r) => window.setTimeout(r, 20));
			order.push('a-end');
			return 'a';
		});
		const b = mutex.run(async () => {
			order.push('b-start');
			order.push('b-end');
			return 'b';
		});

		await Promise.all([a, b]);
		// b must not start until a has fully finished.
		expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
	});

	it('continues after a rejected task', async () => {
		const mutex = createMutex();
		const a = mutex.run(async () => {
			throw new Error('boom');
		});
		const b = mutex.run(async () => 'ok');
		await expect(a).rejects.toThrow('boom');
		await expect(b).resolves.toBe('ok');
	});

	it('returns each task result in order', async () => {
		const mutex = createMutex();
		const results = await Promise.all([
			mutex.run(async () => 1),
			mutex.run(async () => 2),
			mutex.run(async () => 3),
		]);
		expect(results).toEqual([1, 2, 3]);
	});
});
