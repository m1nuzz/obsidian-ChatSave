/** Raised when a session file cannot be parsed into a ChatSession. */
export class SessionParseError extends Error {
	constructor(message: string, cause?: unknown) {
		super(message, cause ? { cause } : undefined);
		this.name = 'SessionParseError';
	}
}
