import { Modal, App } from 'obsidian';
import type { Editor } from 'obsidian';
import type { SearchReplaceBlock } from '../types/data-contracts';
import { Patcher } from './Patcher';

interface PreviewEntry {
	block: SearchReplaceBlock;
	accepted: boolean;
}

/**
 * Shows each search/replace block side by side with Apply / Skip controls.
 * "Apply all" runs the accepted blocks in one synchronous pass.
 */
export class DiffPreviewModal extends Modal {
	private entries: PreviewEntry[] = [];
	private editor: Editor;
	private source: string;

	constructor(
		app: App,
		editor: Editor,
		blocks: SearchReplaceBlock[],
		private onResult?: (applied: number, failed: number) => void,
	) {
		super(app);
		this.editor = editor;
		this.source = editor.getValue();
		this.entries = blocks.map((block) => ({ block, accepted: true }));
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('chatsave-diff-modal');

		contentEl.createEl('h2', { text: 'AI patch preview' });

		const failed = this.entries.filter(
			(e) => e.block.matchError !== undefined,
		).length;
		if (failed > 0) {
			contentEl.createEl('p', {
				text: `${failed} of ${this.entries.length} block(s) failed to match. Review them below.`,
				cls: 'chatsave-diff-warning',
			});
		}

		for (const entry of this.entries) {
			this.renderEntry(contentEl, entry);
		}

		const footer = contentEl.createDiv({ cls: 'chatsave-diff-footer' });
		footer.createEl('button', { text: 'Cancel' })
			.addEventListener('click', () => this.close());
		footer.createEl('button', { text: 'Apply all accepted', cls: 'mod-cta' })
			.addEventListener('click', () => this.apply());
	}

	private renderEntry(container: HTMLElement, entry: PreviewEntry): void {
		const { block } = entry;
		const row = container.createDiv({ cls: 'chatsave-diff-row' });
		row.createEl('h3', { text: `Block ${block.index}` });

		if (block.matchError) {
			row.createEl('p', {
				text: this.describeError(block),
				cls: 'chatsave-diff-error',
			});
			return;
		}

		const columns = row.createDiv({ cls: 'chatsave-diff-columns' });
		const searchCol = columns.createDiv({ cls: 'chatsave-diff-col' });
		searchCol.createDiv({ text: 'Search', cls: 'chatsave-diff-label' });
		const searchPre = searchCol.createEl('pre', { cls: 'chatsave-diff-pre' });
		searchPre.setText(block.search);

		const replaceCol = columns.createDiv({ cls: 'chatsave-diff-col' });
		replaceCol.createDiv({ text: 'Replace', cls: 'chatsave-diff-label' });
		const replacePre = replaceCol.createEl('pre', { cls: 'chatsave-diff-pre' });
		replacePre.setText(block.replace);

		const controls = row.createDiv({ cls: 'chatsave-diff-controls' });
		const skipBtn = controls.createEl('button', {
			text: entry.accepted ? 'Skip' : 'Apply',
		});
		skipBtn.addEventListener('click', () => {
			entry.accepted = !entry.accepted;
			skipBtn.setText(entry.accepted ? 'Skip' : 'Apply');
		});
	}

	private describeError(block: SearchReplaceBlock): string {
		switch (block.matchError) {
			case 'not-found':
				return `Search text was not found in the note.`;
			case 'ambiguous':
				return `Search text appears multiple times. Disabled — refine the prompt.`;
			case 'empty-search':
				return `Block has an empty search. Disabled.`;
			default:
				return 'Block failed to match.';
		}
	}

	private apply(): void {
		const accepted = this.entries
			.filter((e) => e.accepted && e.block.matchError === undefined)
			.map((e) => e.block);

		const patcher = new Patcher();
		const prepared = patcher.prepareBlocks(accepted, this.source);
		const ok = prepared
			.filter((r) => r.status === 'applied')
			.map((r) => ({ ...r.block, resolvedRange: r.range }));

		let applied = 0;
		let failed = 0;
		if (ok.length > 0) {
			patcher.apply(ok, this.editor);
			applied = ok.length;
		}
		failed = prepared.filter((r) => r.status === 'failed').length;

		this.onResult?.(applied, failed);
		this.close();
	}
}
