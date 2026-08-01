import type { App, TFile } from 'obsidian';
import type { ChatSession } from '../types/data-contracts';

type FrontMatter = Record<string, unknown>;

function chatsaveLinks(fm: FrontMatter): string[] {
	const value = fm['chatsave'];
	if (!Array.isArray(value)) return [];
	return value.filter((x): x is string => typeof x === 'string');
}

/**
 * Adds/removes the `chatsave: ["[[id title]]"]` back-link in a source note's
 * frontmatter via `processFrontMatter`. Obsidian's native link-updating handles
 * renames/moves — we never roll our own path rewrites.
 */
export class SourceLink {
	private app: App;

	constructor(app: App) {
		this.app = app;
	}

	/**
	 * Pin a session to a note. The link text is `[[<id> <title>]]`; existing
	 * chatsave links on the note are left untouched (dedup by session id).
	 */
	async pinToNote(session: ChatSession, noteFile: TFile): Promise<void> {
		await this.app.fileManager.processFrontMatter(noteFile, (fm) => {
			const safeFm = fm as FrontMatter;
			const withoutThis = chatsaveLinks(safeFm).filter(
				(x) => !x.includes(`[[${session.id} `),
			);
			withoutThis.push(`[[${session.id} ${session.title}]]`);
			safeFm['chatsave'] = withoutThis;
		});
	}

	/** Remove this session's wikilink from a source note. */
	async unpinFromNote(session: ChatSession, noteFile: TFile): Promise<void> {
		await this.app.fileManager.processFrontMatter(noteFile, (fm) => {
			const safeFm = fm as FrontMatter;
			safeFm['chatsave'] = chatsaveLinks(safeFm).filter(
				(x) => !x.includes(`[[${session.id} `),
			);
		});
	}
}
