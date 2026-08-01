import type {
	ParsedPatchResponse,
	SearchReplaceBlock,
} from '../types/data-contracts';

/**
 * Parses the Aider/Cline/Gemini search-replace diff format:
 *
 *   <<<<<<< SEARCH
 *   <exact text>
 *   =======
 *   <replacement>
 *   >>>>>>> REPLACE
 *
 * Permissive: accepts lower/upper-case markers, tolerates `\r\n`, and skips
 * unparseable regions (recording them in `preface`).
 */
const SEARCH_REPLACE_RE =
	/(^|\n)<<<<<<<[ \t]*SEARCH[ \t]*\r?\n([\s\S]*?)\r?\n?=======[ \t]*\r?\n([\s\S]*?)\r?\n>>>>>>>[ \t]*REPLACE[ \t]*/gi;

export function parsePatchResponse(text: string): ParsedPatchResponse {
	const blocks: SearchReplaceBlock[] = [];
	let firstContentIndex = -1;
	let match: RegExpExecArray | null;

	const cleaned = text.replace(/\r\n/g, '\n');

	SEARCH_REPLACE_RE.lastIndex = 0;
	while ((match = SEARCH_REPLACE_RE.exec(cleaned)) !== null) {
		if (firstContentIndex === -1) {
			firstContentIndex = match.index + (match[1] === '\n' ? 1 : 0);
		}

		const search = match[2]!.replace(/\n$/, '');
		const replace = match[3]!.replace(/\n$/, '');

		blocks.push({
			search,
			replace,
			index: blocks.length + 1,
			matchError: search.length === 0 ? 'empty-search' : undefined,
		});
	}

	const preface =
		firstContentIndex === -1 ? cleaned : cleaned.slice(0, firstContentIndex);

	return { preface, blocks };
}
