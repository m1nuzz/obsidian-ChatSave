/** Error raised for any AI request failure (network, HTTP status, malformed body). */
export class AIRequestError extends Error {
	readonly status?: number;
	readonly body?: unknown;

	constructor(message: string, opts?: { status?: number; body?: unknown; cause?: unknown }) {
		super(message, opts?.cause ? { cause: opts.cause } : undefined);
		this.name = 'AIRequestError';
		this.status = opts?.status;
		this.body = opts?.body;
	}
}

/** Raised when a streamed response cannot be parsed as SSE. */
export class SSEParseError extends Error {
	constructor(message: string, cause?: unknown) {
		super(message, cause ? { cause } : undefined);
		this.name = 'SSEParseError';
	}
}
