import { Editor, type EditorPosition, type MarkdownView } from 'obsidian';
import type {
	PatchResult,
	SearchReplaceBlock,
} from '../types/data-contracts';
import { PatchError } from './errors';

/** Origin string used for every replaceRange call — merges multi-block edits into one Ctrl+Z. */
export const PATCH_ORIGIN = '+chatsave';

export interface ResolvedBlock extends SearchReplaceBlock {
	resolvedRange: { from: number; to: number };
}

/**
 * Applies search/replace blocks to an Obsidian `Editor` in reverse offset
 * order, synchronously, so a single Ctrl+Z undoes the whole patch.
 */
export class Patcher {
	/**
	 * Resolve each block against the source text. Marks `not-found` (0 hits) or
	 * `ambiguous` (>1 hits). Returns results in block order.
	 */
	prepareBlocks(blocks: SearchReplaceBlock[], source: string): PatchResult[] {
		const results: PatchResult[] = [];
		for (const block of blocks) {
			if (block.matchError === 'empty-search' || block.search.length === 0) {
				results.push({ block, status: 'failed', reason: 'empty-search' });
				continue;
			}

			let from = source.indexOf(block.search);
			if (from === -1) {
				results.push({ block, status: 'failed', reason: 'not-found' });
				continue;
			}

			// Count occurrences; more than one makes the block ambiguous.
			let count = 0;
			let idx = from;
			while (idx !== -1) {
				count += 1;
				idx = source.indexOf(block.search, idx + block.search.length);
			}
			if (count > 1) {
				results.push({ block, status: 'failed', reason: 'ambiguous' });
				continue;
			}

			results.push({
				block,
				status: 'applied',
				range: { from, to: from + block.search.length },
			});
		}
		return results;
	}

	/**
	 * Apply resolved blocks to the editor. Blocks must be pre-resolved (via
	 * `prepareBlocks`). Sorts by offset descending and applies in a single
	 * synchronous loop — no awaits between calls — with `+chatsave` origin.
	 */
	apply(blocks: SearchReplaceBlock[], editor: Editor): void {
		const withRange = blocks.filter(
			(b): b is ResolvedBlock =>
				b.resolvedRange !== undefined && b.matchError === undefined,
		);
		const sorted = [...withRange].sort(
			(a, b) => b.resolvedRange.from - a.resolvedRange.from,
		);
		for (const block of sorted) {
			const { from, to } = block.resolvedRange;
			if (from < 0 || to < from) {
				throw new PatchError(
					`Invalid range for block ${block.index}: ${from}-${to}`,
				);
			}
			const fromPos = this.offsetToPos(editor, from);
			const toPos = this.offsetToPos(editor, to);
			editor.replaceRange(block.replace, fromPos, toPos, PATCH_ORIGIN);
		}
	}

	private offsetToPos(editor: Editor, offset: number): EditorPosition {
		if (typeof (editor as { offsetToPos?: (o: number) => EditorPosition }).offsetToPos === 'function') {
			return (editor as { offsetToPos: (o: number) => EditorPosition }).offsetToPos(offset);
		}
		// Fallback: compute from the document text.
		const text = editor.getValue();
		let line = 0;
		let ch = 0;
		for (let i = 0; i < Math.min(offset, text.length); i++) {
			if (text[i] === '\n') {
				line += 1;
				ch = 0;
			} else {
				ch += 1;
			}
		}
		return { line, ch };
	}

	/**
	 * Apply via CodeMirror 6 `EditorView.dispatch` with a `userEvent`
	 * annotation so the edits merge into a single undo group. Used when we have
	 * the CM view directly (large files / live-preview).
	 */
	applyViaCM(blocks: SearchReplaceBlock[], view: MarkdownView): void {
		// @ts-expect-error — undocumented access to the CM6 editor instance.
		const editorView = view.editor.cm as import('@codemirror/view').EditorView;
		if (!editorView) {
			this.apply(blocks, view.editor);
			return;
		}

		const withRange = blocks.filter(
			(b): b is ResolvedBlock =>
				b.resolvedRange !== undefined && b.matchError === undefined,
		);
		const sorted = [...withRange].sort(
			(a, b) => b.resolvedRange.from - a.resolvedRange.from,
		);

		const changes = sorted.map((block) => ({
			from: block.resolvedRange.from,
			to: block.resolvedRange.to,
			insert: block.replace,
		}));

		editorView.dispatch({
			changes,
			userEvent: 'input.chatsave',
		});
	}
}
