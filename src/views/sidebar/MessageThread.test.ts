import { describe, expect, it } from 'vitest';
import { formatMessageTime, rangeBetween } from './MessageThread';

describe('formatMessageTime', () => {
	it('formats a valid ISO timestamp with date and time', () => {
		const out = formatMessageTime('2026-08-01T14:05:00.000Z');
		expect(out).toContain(', ');
		expect(out.split(', ').length).toBe(2);
	});

	it('returns an empty string for invalid input', () => {
		expect(formatMessageTime('not-a-date')).toBe('');
		expect(formatMessageTime('')).toBe('');
	});
});

describe('rangeBetween', () => {
	const ids = ['a', 'b', 'c', 'd'];

	it('returns the inclusive range in forward order', () => {
		expect(rangeBetween(ids, 'a', 'c')).toEqual(['a', 'b', 'c']);
	});

	it('returns the inclusive range in reverse order', () => {
		expect(rangeBetween(ids, 'c', 'a')).toEqual(['a', 'b', 'c']);
	});

	it('selects nothing for a single-message range (2+ rule)', () => {
		expect(rangeBetween(ids, 'b', 'b')).toEqual([]);
	});

	it('returns an empty array for unknown ids', () => {
		expect(rangeBetween(ids, 'x', 'b')).toEqual([]);
		expect(rangeBetween(ids, 'a', 'z')).toEqual([]);
	});

	it('returns an empty array for an empty message list', () => {
		expect(rangeBetween([], 'a', 'b')).toEqual([]);
	});
});
