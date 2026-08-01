import type {
	ChatMessage,
	ChatSession,
	SessionSource,
} from '../types/data-contracts';
import { SessionParseError } from './errors';

// ---------------------------------------------------------------------------
// Frontmatter handling
// ---------------------------------------------------------------------------

/** Keys this plugin owns in the session frontmatter. Everything else is preserved verbatim. */
export const OWNED_FRONTMATTER_KEYS = [
	'type',
	'id',
	'source',
	'title',
	'created',
	'updated',
	'model',
	'presetId',
	'archived',
] as const;

export interface FrontmatterParse {
	/** Parsed scalar values for owned keys. */
	owned: Record<string, string>;
	/** Verbatim raw blocks of unknown top-level keys, ready to re-emit. */
	extraBlocks: string[];
}

/** Escape a value as a double-quoted YAML scalar when needed. */
function yamlScalar(value: string): string {
	// Plain scalars may contain spaces, but must not start with a flow
	// indicator, contain quotes, a colon-space, or a leading/trailing space.
	const plain =
		value.length > 0 &&
		value === value.trim() &&
		!/^[-?:,[\]{}#&*!|>'"%@`]/.test(value) &&
		!/["']/.test(value) &&
		!value.includes(': ');
	if (plain) {
		return value;
	}
	return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function unquote(value: string): string {
	const v = value.trim();
	if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
		return v.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
	}
	if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
		return v.slice(1, -1).replace(/''/g, "'");
	}
	return v;
}

/**
 * Split raw frontmatter (between the two `---` fences) into owned-key scalars
 * and verbatim blocks for every unknown top-level key. Block detection is
 * line-based: a top-level key starts at column 0; all following indented lines
 * belong to it. This guarantees unknown keys (e.g. `tags: [ai, important]`)
 * round-trip byte-for-byte.
 */
export function parseFrontmatter(frontmatterRaw: string): FrontmatterParse {
	const lines = frontmatterRaw.split('\n');
	const owned: Record<string, string> = {};
	const extraBlocks: string[] = [];

	let currentBlock: string[] | null = null;

	for (const line of lines) {
		const isTopLevel = line.length === 0 || line[0] !== ' ' && line[0] !== '\t';
		if (isTopLevel) {
			if (currentBlock) {
				extraBlocks.push(currentBlock.join('\n'));
			}
			const colonIdx = line.indexOf(':');
			if (colonIdx === -1) {
				currentBlock = line.length === 0 ? null : [line];
				continue;
			}
			const key = line.slice(0, colonIdx).trim();
			const value = line.slice(colonIdx + 1).trim();
			if ((OWNED_FRONTMATTER_KEYS as readonly string[]).includes(key)) {
				owned[key] = unquote(value);
				currentBlock = null;
			} else {
				currentBlock = [line];
			}
		} else {
			currentBlock = currentBlock ?? [line];
			currentBlock.push(line);
		}
	}
	if (currentBlock) {
		extraBlocks.push(currentBlock.join('\n'));
	}

	return { owned, extraBlocks };
}

/** Build a single owned frontmatter line, or null if the value is empty. */
function ownedLine(key: string, value: string | undefined): string | null {
	if (value === undefined || value === '') return null;
	return `${key}: ${yamlScalar(value)}`;
}

/**
 * Build the `---`-fenced frontmatter block from a session plus preserved
 * verbatim blocks of unknown keys.
 */
export function buildFrontmatter(
	session: ChatSession,
	extraBlocks: string[] = [],
): string {
	const lines: string[] = [];
	lines.push(ownedLine('type', session.type) ?? 'type: chatsave-session');
	lines.push(ownedLine('id', session.id) ?? '');
	lines.push(ownedLine('source', sourceToFrontmatter(session.source)) ?? '');
	lines.push(ownedLine('title', session.title) ?? '');
	lines.push(ownedLine('created', session.created) ?? '');
	lines.push(ownedLine('updated', session.updated) ?? '');
	lines.push(ownedLine('model', session.model) ?? '');
	lines.push(ownedLine('presetId', session.presetId) ?? '');
	lines.push(ownedLine('archived', String(session.archived)) ?? '');

	for (const block of extraBlocks) {
		if (block.trim().length > 0) lines.push(block);
	}

	const body = lines.filter((l) => l !== '').join('\n');
	return `---\n${body}\n---`;
}

// ---------------------------------------------------------------------------
// SessionSource <-> frontmatter string
// ---------------------------------------------------------------------------

export function sourceToFrontmatter(source: SessionSource): string {
	if (source.kind === 'none') return 'none';
	return `[[${source.notePath}]]`;
}

export function sourceFromFrontmatter(value: string | undefined): SessionSource {
	if (!value || value === 'none' || value === '') return { kind: 'none' };
	const path = value.replace(/^\[\[/, '').replace(/\]\]$/, '');
	return { kind: 'draft', notePath: path };
}

// ---------------------------------------------------------------------------
// Data block (JSON codeblock) — Single Source of Truth
// ---------------------------------------------------------------------------

export function buildDataBlock(session: ChatSession): string {
	const payload = JSON.stringify(
		{ messages: session.messages },
		null,
		'\t',
	);
	return `\`\`\`chatsave-data\n${payload}\n\`\`\``;
}

export function parseDataBlock(dataRaw: string): ChatMessage[] {
	try {
		const parsed = JSON.parse(dataRaw) as { messages?: ChatMessage[] };
		if (!Array.isArray(parsed.messages)) {
			throw new SessionParseError('chatsave-data block missing "messages" array');
		}
		return parsed.messages;
	} catch (err) {
		if (err instanceof SessionParseError) throw err;
		throw new SessionParseError('chatsave-data block is not valid JSON', err);
	}
}

// ---------------------------------------------------------------------------
// History callouts (regenerated preview — never authoritative)
// ---------------------------------------------------------------------------

const CALLOUT_ROLE: Record<string, string> = {
	user: 'chatsave-user',
	assistant: 'chatsave-ai',
	system: 'chatsave-ai',
	tool: 'chatsave-ai',
};

function calloutFor(msg: ChatMessage): string {
	const role = CALLOUT_ROLE[msg.role] ?? 'chatsave-ai';
	const contentLines = msg.content.split('\n');
	const first = contentLines[0] ?? '';
	const rest = contentLines.slice(1);
	const out = [`> [!${role}] ${first}`];
	for (const line of rest) {
		out.push(`> ${line}`);
	}
	return out.join('\n');
}

export function buildHistoryCallouts(messages: ChatMessage[]): string {
	if (messages.length === 0) return '## History';
	const body = messages.map(calloutFor).join('\n\n');
	return `## History\n\n${body}`;
}

// ---------------------------------------------------------------------------
// Whole-file serialization / deserialization
// ---------------------------------------------------------------------------

export interface ParsedSessionFile {
	session: ChatSession;
	extraFrontmatterBlocks: string[];
}

/**
 * Deserialize a raw `.md` session file. Splits on `^---$` fences and the
 * ` ```chatsave-data ` codeblock. Tolerant: missing frontmatter, missing data
 * block, or empty messages all produce a session rather than throwing; a data
 * block that is present but unparseable throws SessionParseError.
 */
export function deserializeSession(raw: string, fallbackId: string): ParsedSessionFile {
	const fenceRe = /^---[ \t]*$/gm;
	const match = fenceRe.exec(raw);
	let frontmatterRaw: string;
	let rest: string;
	if (match && match.index === 0) {
		const firstLineEnd = raw.indexOf('\n');
		const secondFence = raw.indexOf('\n---', firstLineEnd + 1);
		if (secondFence === -1) {
			frontmatterRaw = '';
			rest = raw;
		} else {
			frontmatterRaw = raw.slice(firstLineEnd + 1, secondFence + 1);
			rest = raw.slice(secondFence + 5);
		}
	} else {
		frontmatterRaw = '';
		rest = raw;
	}

	const { owned, extraBlocks } = parseFrontmatter(frontmatterRaw);

	const dataStart = rest.indexOf('```chatsave-data');
	let messages: ChatMessage[] = [];
	if (dataStart !== -1) {
		const dataBlockStart = dataStart + '```chatsave-data'.length;
		const dataEnd = rest.indexOf('```', dataBlockStart);
		if (dataEnd === -1) {
			throw new SessionParseError('Unterminated chatsave-data codeblock');
		}
		const dataRaw = rest.slice(dataBlockStart, dataEnd).trim();
		messages = parseDataBlock(dataRaw);
	}

	const now = new Date().toISOString();
	const session: ChatSession = {
		schemaVersion: 1,
		id: owned['id'] || fallbackId,
		type: (owned['type'] as ChatSession['type']) || 'chatsave-session',
		title: owned['title'] || 'Untitled session',
		source: sourceFromFrontmatter(owned['source']),
		created: owned['created'] || now,
		updated: owned['updated'] || now,
		model: owned['model'] || '',
		presetId: owned['presetId'] || undefined,
		messages,
		archived: owned['archived'] === 'true',
	};

	return { session, extraFrontmatterBlocks: extraBlocks };
}

/** Serialize a session to the hybrid on-disk layout. */
export function serializeSession(
	session: ChatSession,
	extraFrontmatterBlocks: string[] = [],
): string {
	const frontmatter = buildFrontmatter(session, extraFrontmatterBlocks);
	const dataBlock = buildDataBlock(session);
	const history = buildHistoryCallouts(session.messages);
	return `${frontmatter}\n\n${dataBlock}\n\n${history}\n`;
}
