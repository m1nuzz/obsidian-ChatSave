import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';
import type ChatSavePlugin from '../main';

/**
 * A CodeMirror 6 ViewPlugin that shows a floating "AI" button above the
 * current selection. The button lives in `document.body` (not the editor DOM)
 * so live-preview re-renders don't destroy it, positioned via `coordsAtPos`.
 */
export function selectionToolbar(plugin: ChatSavePlugin) {
	return ViewPlugin.fromClass(
		class {
			private button: HTMLButtonElement | null = null;
			private hiddenByScroll = false;

			constructor(private view: EditorView) {
				this.maybeUpdate();
			}

			update(update: ViewUpdate) {
				if (update.selectionSet || update.docChanged) {
					this.maybeUpdate();
				}
				if (update.focusChanged && !this.view.hasFocus) {
					this.hide();
				}
			}

			destroy() {
				this.hide();
			}

			private maybeUpdate() {
				if (!plugin.settings.showSelectionToolbar) {
					this.hide();
					return;
				}
				const { selection } = this.view.state;
				if (selection.ranges.length !== 1) {
					this.hide();
					return;
				}
				const range = selection.main;
				if (range.empty) {
					this.hide();
					return;
				}

				const headRect = this.view.coordsAtPos(range.head);
				const anchorRect = this.view.coordsAtPos(range.anchor);
				if (!headRect && !anchorRect) {
					this.hide();
					return;
				}

				const rect = headRect ?? anchorRect!;
				this.show(rect);
			}

			private show(rect: { left: number; top: number }) {
				if (!this.button) {
					this.button = document.body.createEl('button', {
						text: 'AI',
						cls: 'chatsave-selection-btn',
					});
					this.button.addEventListener('mousedown', (e) => e.preventDefault());
					this.button.addEventListener('click', () => {
						void this.openPrompt();
					});
				}
				const scrollY = window.scrollY;
				this.button.style.left = `${rect.left}px`;
				this.button.style.top = `${rect.top + scrollY - 8}px`;
				this.button.removeClass('is-hidden');
			}

			private hide() {
				this.button?.addClass('is-hidden');
			}

			private async openPrompt() {
				this.hide();
				const view = this.view;
				const range = view.state.selection.main;
				const selectedText = view.state.sliceDoc(range.from, range.to);

				const editor = plugin.getObsidianEditor(view);
				if (!editor) return;

				const { InlinePrompt } = await import('./InlinePrompt');
				const { runSelectionPatch } = await import('./SelectionPatchFlow');
				const rect = view.coordsAtPos(range.head);
				const prompt = new InlinePrompt({
					placeholder: 'Instruct the AI on this selection…',
					x: rect ? rect.left : 0,
					y: rect ? rect.bottom : 0,
					onSubmit: (text) => {
						void runSelectionPatch(plugin, editor, selectedText, text);
					},
				});
				// Keep a reference so the flow can reposition if needed.
				(window as unknown as { __chatsavePrompt?: InstanceType<typeof InlinePrompt> }).__chatsavePrompt = prompt;
			}
		},
		{},
	);
}
