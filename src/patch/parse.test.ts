import { describe, expect, it } from 'vitest';
import { parsePatchResponse } from './parse';

describe('parsePatchResponse', () => {
	it('parses a single SEARCH/REPLACE block', () => {
		const { preface, blocks } = parsePatchResponse(
			'<<<<<<< SEARCH\nold text\n=======\nnew text\n>>>>>>> REPLACE\n',
		);
		expect(preface).toBe('');
		expect(blocks).toEqual([
			{ search: 'old text', replace: 'new text', index: 1, matchError: undefined },
		]);
	});

	it('parses multiple blocks and records the preface', () => {
		const text =
			'Here is a note.\n' +
			'<<<<<<< SEARCH\nfirst\n=======\none\n>>>>>>> REPLACE\n' +
			'<<<<<<< SEARCH\nsecond\n=======\ntwo\n>>>>>>> REPLACE\n';
		const { preface, blocks } = parsePatchResponse(text);
		expect(preface).toBe('Here is a note.\n');
		expect(blocks).toHaveLength(2);
		expect(blocks[0]?.index).toBe(1);
		expect(blocks[1]?.index).toBe(2);
	});

	it('tolerates lowercase markers and CRLF endings', () => {
		const { blocks } = parsePatchResponse(
			'<<<<<<< SEARCH\r\nold\r\n=======\r\nnew\r\n>>>>>>> REPLACE\r\n',
		);
		expect(blocks[0]?.search).toBe('old');
		expect(blocks[0]?.replace).toBe('new');
	});

	it('marks an empty search block', () => {
		const { blocks } = parsePatchResponse(
			'<<<<<<< SEARCH\n=======\nnew\n>>>>>>> REPLACE\n',
		);
		expect(blocks[0]?.matchError).toBe('empty-search');
	});

	it('returns empty blocks for text without any markers', () => {
		const { blocks, preface } = parsePatchResponse('just some prose\n');
		expect(blocks).toEqual([]);
		expect(preface).toBe('just some prose\n');
	});

	it('trims a trailing newline from search and replace', () => {
		const { blocks } = parsePatchResponse(
			'<<<<<<< SEARCH\na\nb\n=======\nc\n>>>>>>> REPLACE\n',
		);
		expect(blocks[0]?.search).toBe('a\nb');
		expect(blocks[0]?.replace).toBe('c');
	});
});
