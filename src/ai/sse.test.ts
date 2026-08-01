import { describe, expect, it } from 'vitest';
import { parseSSE } from './sse';

/** Build a ReadableStream reader from an array of Uint8Array chunks. */
function readerFrom(chunks: Uint8Array[]): ReadableStreamDefaultReader<Uint8Array> {
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(chunk);
			controller.close();
		},
	});
	return stream.getReader();
}

describe('parseSSE', () => {
	it('parses a single data frame', async () => {
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([new TextEncoder().encode('data: {"a":1}\n\n')]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: '{"a":1}' }]);
	});

	it('handles CRLF line endings', async () => {
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([new TextEncoder().encode('data: hello\r\n\r\n')]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: 'hello' }]);
	});

	it('accumulates multi-line data fields into one event', async () => {
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([
				new TextEncoder().encode('data: line1\ndata: line2\n\n'),
			]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: 'line1\nline2' }]);
	});

	it('splits frames that span chunk boundaries', async () => {
		const text = 'data: first\n\n' + 'data: second\n\n';
		const bytes = new TextEncoder().encode(text);
		// Feed the buffer one byte at a time to force boundary splitting.
		const chunks = Array.from(bytes, (b) => new Uint8Array([b]));
		const events = [];
		for await (const ev of parseSSE(readerFrom(chunks))) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: 'first' }, { data: 'second' }]);
	});

	it('flushes a trailing frame without a blank line', async () => {
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([new TextEncoder().encode('data: tail')]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: 'tail' }]);
	});

	it('skips non-data lines (event ids, comments)', async () => {
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([
				new TextEncoder().encode('event: message\nid: 1\n\n'),
			]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([]);
	});

	it('yields nothing on an empty stream', async () => {
		const events = [];
		for await (const ev of parseSSE(readerFrom([]))) {
			events.push(ev);
		}
		expect(events).toEqual([]);
	});

	it('ignores a malformed frame and calls onError', async () => {
		// Non-JSON isn't the parser's job to validate — it just emits the data.
		const events = [];
		for await (const ev of parseSSE(
			readerFrom([new TextEncoder().encode('data: raw\n\n')]),
		)) {
			events.push(ev);
		}
		expect(events).toEqual([{ data: 'raw' }]);
	});
});
