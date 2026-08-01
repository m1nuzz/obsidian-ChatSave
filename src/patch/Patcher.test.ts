import { describe, expect, it, vi } from 'vitest';
import { Patcher } from './Patcher';
import type { SearchReplaceBlock } from '../types/data-contracts';

function block(search: string, replace: string, index = 1): SearchReplaceBlock {
	return { search, replace, index };
}

function mockEditor() {
	const calls: { replace: string; from: { line: number; ch: number }; to: { line: number; ch: number }; origin?: string }[] = [];
	return {
		editor: {
			getValue: () => 'line one\nline two\nline three\n',
			replaceRange: vi.fn((replace: string, from: unknown, to: unknown, origin?: string) => {
				calls.push({
					replace,
					from: from as { line: number; ch: number },
					to: to as { line: number; ch: number },
					origin,
				});
			}),
		},
		calls,
	};
}

describe('Patcher.prepareBlocks', () => {
	const patcher = new Patcher();

	it('resolves a unique search', () => {
		const results = patcher.prepareBlocks(
			[block('line two', 'replaced')],
			'line one\nline two\nline three\n',
		);
		expect(results).toEqual([
			{
				block: block('line two', 'replaced'),
				status: 'applied',
				range: { from: 9, to: 17 },
			},
		]);
	});

	it('marks not-found blocks', () => {
		const results = patcher.prepareBlocks(
			[block('nope', 'x')],
			'line one\n',
		);
		expect(results[0]).toMatchObject({ status: 'failed', reason: 'not-found' });
	});

	it('marks ambiguous blocks (multiple hits)', () => {
		const results = patcher.prepareBlocks(
			[block('line', 'x')],
			'line one\nline two\n',
		);
		expect(results[0]).toMatchObject({ status: 'failed', reason: 'ambiguous' });
	});

	it('marks empty-search blocks', () => {
		const results = patcher.prepareBlocks(
			[{ search: '', replace: 'x', index: 1, matchError: 'empty-search' }],
			'line one\n',
		);
		expect(results[0]).toMatchObject({ status: 'failed', reason: 'empty-search' });
	});

	it('finds a search at offset zero', () => {
		const results = patcher.prepareBlocks(
			[block('line one', 'start')],
			'line one\nline two\n',
		);
		expect(results[0]).toMatchObject({ status: 'applied', range: { from: 0, to: 8 } });
	});
});

describe('Patcher.apply', () => {
	const patcher = new Patcher();

	it('applies resolved blocks in reverse offset order with +chatsave origin', () => {
		const { editor, calls } = mockEditor();

		const b1 = { ...block('line one', 'A'), resolvedRange: { from: 0, to: 8 } };
		const b2 = { ...block('line three', 'C'), resolvedRange: { from: 18, to: 28 } };
		patcher.apply([b1, b2], editor as never);

		expect(calls.map((c) => c.replace)).toEqual(['C', 'A']);
		expect(calls.every((c) => c.origin === '+chatsave')).toBe(true);
		// line three starts at offset 18 ("line one\nline two\n" is 18 chars).
		expect(calls[0]?.from).toEqual({ line: 2, ch: 0 });
		expect(calls[0]?.to).toEqual({ line: 2, ch: 10 });
		expect(calls[1]?.from).toEqual({ line: 0, ch: 0 });
		expect(calls[1]?.to).toEqual({ line: 0, ch: 8 });
	});

	it('skips blocks without a resolved range', () => {
		const { editor, calls } = mockEditor();
		const resolved = { ...block('line one', 'A'), resolvedRange: { from: 0, to: 8 } };
		const unresolved = block('nope', 'x');
		patcher.apply([unresolved, resolved], editor as never);
		expect(calls).toHaveLength(1);
	});

	it('throws on an invalid range', () => {
		const { editor } = mockEditor();
		const bad = { ...block('x', 'y'), resolvedRange: { from: 5, to: 2 } };
		expect(() => patcher.apply([bad], editor as never)).toThrow(
			'Invalid range for block 1',
		);
	});
});

describe('Patcher.applyViaCM', () => {
	const patcher = new Patcher();

	it('dispatches changes with the chatsave userEvent when a CM view exists', () => {
		const dispatch = vi.fn();
		const editor = {
			cm: { dispatch },
		};
		const view = {
			editor,
		};
		const b1 = { ...block('line one', 'A'), resolvedRange: { from: 0, to: 8 } };
		const b2 = { ...block('line three', 'C'), resolvedRange: { from: 18, to: 28 } };
		patcher.applyViaCM([b1, b2], view as never);

		expect(dispatch).toHaveBeenCalledWith({
			changes: [
				{ from: 18, to: 28, insert: 'C' },
				{ from: 0, to: 8, insert: 'A' },
			],
			userEvent: 'input.chatsave',
		});
	});

	it('falls back to Editor.replaceRange when no CM instance', () => {
		const { editor, calls } = mockEditor();
		const view = { editor };
		const b1 = { ...block('line one', 'A'), resolvedRange: { from: 0, to: 8 } };
		patcher.applyViaCM([b1], view as never);
		expect(calls).toHaveLength(1);
		expect(calls[0]?.origin).toBe('+chatsave');
	});
});
