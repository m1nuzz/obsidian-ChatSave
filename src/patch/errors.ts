/** Raised when a patch cannot be applied to the editor. */
export class PatchError extends Error {
	constructor(message: string, cause?: unknown) {
		super(message, cause ? { cause } : undefined);
		this.name = 'PatchError';
	}
}
