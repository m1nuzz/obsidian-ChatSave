import { describe, expect, it } from 'vitest';
import { buildContextAbove } from './CursorContinuationFlow';

describe('buildContextAbove', () => {
	it('returns an empty string at offset 0', () => {
		expect(buildContextAbove('hello', 0)).toBe('');
	});

	it('returns nothing when the cursor line is the first line', () => {
		expect(buildContextAbove('hello world', 5)).toBe('');
	});

	it('excludes the cursor line, keeping the block above it', () => {
		const text = 'line one\n\nline two\nline three';
		// cursor at end of "line three"
		expect(buildContextAbove(text, text.length)).toBe('line two');
	});

	it('returns nothing when only the cursor line remains', () => {
		const text = 'para1\n\n\npara2';
		// cursor after "para2": the block above is empty.
		expect(buildContextAbove(text, text.length)).toBe('');
	});

	it('caps at maxChars, keeping the tail', () => {
		const text = 'a'.repeat(3000) + '\nbody';
		const result = buildContextAbove(text, text.length, 100);
		expect(result.length).toBe(100);
		expect(result).toBe('a'.repeat(100));
	});

	it('excludes a mid-line cursor and returns the line above', () => {
		const text = 'alpha\nbeta gamma';
		expect(buildContextAbove(text, 8)).toBe('alpha');
	});

	it('returns the first line when no blank line precedes', () => {
		const text = 'alpha\nbeta';
		expect(buildContextAbove(text, text.length)).toBe('alpha');
	});
});
