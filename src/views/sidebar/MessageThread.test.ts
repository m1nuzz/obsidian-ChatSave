import { describe, expect, it } from 'vitest';
import { formatMessageTime } from './MessageThread';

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
