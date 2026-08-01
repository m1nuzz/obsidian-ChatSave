import { describe, expect, it } from 'vitest';
import { parseSummaryResponse } from './summarize';

describe('parseSummaryResponse', () => {
	it('parses the standard format', () => {
		const result = parseSummaryResponse(
			'Title: My summary\n\n---\n\nThis is the body.',
		);
		expect(result).toEqual({ title: 'My summary', body: 'This is the body.' });
	});

	it('parses with CRLF and extra whitespace', () => {
		const result = parseSummaryResponse(
			'Title:  Spaced  \r\n\r\n---\r\n\r\n  body here  ',
		);
		expect(result).toEqual({ title: 'Spaced', body: 'body here' });
	});

	it('tolerates a bare --- separator', () => {
		const result = parseSummaryResponse('Title: T\n---\nbody');
		expect(result).toEqual({ title: 'T', body: 'body' });
	});

	it('returns null without a Title line', () => {
		expect(parseSummaryResponse('Just prose')).toBeNull();
	});

	it('returns null when the body is empty', () => {
		expect(parseSummaryResponse('Title: T\n\n---\n\n   ')).toBeNull();
	});
});
