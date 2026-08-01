import { Editor, MarkdownView, type EditorPosition, type MarkdownFileInfo } from 'obsidian';
import type ChatSavePlugin from '../main';
import { selectionToolbar } from './SelectionToolbar';
import { cursorButton } from './CursorButton';

/**
 * Registers the CM6 editor extensions (selection toolbar + cursor button) via
 * Obsidian's `registerEditorExtension`, which safely scopes them to markdown
 * editors and cleans them up on unload.
 */
export function registerEditorExtensions(plugin: ChatSavePlugin): void {
	plugin.registerEditorExtension(selectionToolbar(plugin));
	plugin.registerEditorExtension(cursorButton(plugin));

	plugin.addCommand({
		id: 'apply-patch',
		name: 'Apply last AI patch',
		editorCallback: (editor: Editor, _ctx: MarkdownView | MarkdownFileInfo) => {
			plugin.lastEditor = editor;
		},
	});

	// Helpers the editor flows rely on.
	plugin.getObsidianEditor = (cmView: import('@codemirror/view').EditorView) => {
		const mdView = plugin.app.workspace.getActiveViewOfType(MarkdownView);
		if (!mdView) return null;
		const cm = (mdView.editor as { cm?: import('@codemirror/view').EditorView }).cm;
		if (cm === cmView) return mdView.editor;
		return null;
	};

	plugin.offsetToPos = (editor: Editor, offset: number): EditorPosition => {
		if (
			typeof (editor as { offsetToPos?: (o: number) => EditorPosition })
				.offsetToPos === 'function'
		) {
			return (
				editor as { offsetToPos: (o: number) => EditorPosition }
			).offsetToPos(offset);
		}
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
	};
}
