/**
 * Minimal SSE parser for OpenAI-compatible streaming.
 * Handles `\n\n` event framing, multi-chunk `data:` lines, `[DONE]` sentinels
 * and malformed chunks (which are logged and skipped).
 */

export interface SSEEvent {
	data: string;
}

/**
 * Consume a ReadableStream byte reader and yield SSE events.
 * Events are separated by blank lines; each `data:` field accumulates until
 * the frame boundary. Both `\n\n` and `\r\n\r\n` terminators are supported.
 */
export async function* parseSSE(
	reader: ReadableStreamDefaultReader<Uint8Array>,
	onError?: (err: unknown) => void,
): AsyncIterableIterator<SSEEvent> {
	const decoder = new TextDecoder();
	let buffer = '';

	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		buffer += decoder.decode(value, { stream: true });

		// Split into complete frames on blank lines.
		let frameEnd: number;
		while ((frameEnd = buffer.indexOf('\n\n')) !== -1) {
			const frame = buffer.slice(0, frameEnd);
			buffer = buffer.slice(frameEnd + 2);
			yield* emitFrame(frame, onError);
		}

		// Handle \r\n\r\n boundaries that span chunk boundaries.
		while (buffer.includes('\r\n\r\n')) {
			const frameEnd2 = buffer.indexOf('\r\n\r\n');
			const frame = buffer.slice(0, frameEnd2);
			buffer = buffer.slice(frameEnd2 + 4);
			yield* emitFrame(frame, onError);
		}
	}

	// Flush remaining buffer as a final event if it contains data lines.
	if (buffer.trim().length > 0) {
		yield* emitFrame(buffer, onError);
	}
}

function* emitFrame(
	frame: string,
	onError?: (err: unknown) => void,
): Generator<SSEEvent> {
	try {
		const dataLines: string[] = [];
		for (const rawLine of frame.split('\n')) {
			const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
			if (line.startsWith('data:')) {
				dataLines.push(line.slice(5).trimStart());
			}
		}
		if (dataLines.length > 0) {
			yield { data: dataLines.join('\n') };
		}
	} catch (err) {
		onError?.(err);
	}
}
