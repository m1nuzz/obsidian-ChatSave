import { Decoration, WidgetType, ViewPlugin, type EditorView } from '@codemirror/view';
import { StateEffect, type Extension, type Range } from '@codemirror/state';
import type ChatSavePlugin from '../main';

/**
 * A CodeMirror 6 widget rendered at the end of the line (or block) showing a
 * sparkles button. It lives in the decoration layer — it is NOT a real text
 * change, so it never affects the document or undo history.
 */
class CursorButtonWidget extends WidgetType {
	constructor(
		private plugin: ChatSavePlugin,
		private onInvoke: () => void,
	) {
		super();
	}

	toDOM(): HTMLElement {
		const btn = createEl('button', { cls: 'chatsave-cursor-btn' });
		btn.setAttribute('aria-label', 'Continue writing with AI');
		btn.createSpan({ text: '✨' });
		btn.addEventListener('mousedown', (e) => e.preventDefault());
		btn.addEventListener('click', (e) => {
			e.stopPropagation();
			this.onInvoke();
		});
		return btn;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

const setCursorButtonEffect = StateEffect.define<Range<Decoration>[]>();

/**
 * Builds the ViewPlugin that tracks the cursor and renders the sparkles widget
 * at the end of the current line (or block).
 */
export function cursorButton(plugin: ChatSavePlugin): Extension {
	return ViewPlugin.fromClass(
		class {
			decorations: ReturnType<typeof Decoration.set> = Decoration.none;
			private widgetPos = -1;

			constructor(private view: EditorView) {
				this.maybeUpdate();
			}

			update(update: import('@codemirror/view').ViewUpdate) {
				for (const tr of update.transactions) {
					for (const effect of tr.effects) {
						if (effect.is(setCursorButtonEffect)) {
							this.decorations = Decoration.set(effect.value);
						}
					}
				}
				if (update.selectionSet || update.docChanged || update.viewportChanged) {
					this.maybeUpdate();
				}
			}

			destroy() {
				this.clearDecoration();
			}

			private maybeUpdate() {
				if (!plugin.settings.showCursorButton) {
					this.clearDecoration();
					return;
				}
				const selection = this.view.state.selection;
				if (selection.ranges.length !== 1 || !selection.main.empty) {
					this.clearDecoration();
					return;
				}
				const head = selection.main.head;
				const doc = this.view.state.doc;

				let pos: number;
				if (plugin.settings.cursorButtonPosition === 'eob') {
					pos = this.endOfBlock(head);
				} else {
					pos = doc.lineAt(head).to;
				}

				if (pos !== this.widgetPos) {
					this.clearDecoration();
					const widget = new CursorButtonWidget(plugin, () => {
						void this.invokeAt(pos);
					});
					const deco = Decoration.widget({ side: 1, block: false, widget });
					this.widgetPos = pos;
					this.view.dispatch({
						effects: setCursorButtonEffect.of([deco.range(pos)]),
					});
				}
			}

			private endOfBlock(head: number): number {
				const doc = this.view.state.doc;
				const startLine = doc.lineAt(head).number;
				const total = doc.lines;
				for (let n = startLine; n <= total; n++) {
					const l = doc.line(n);
					if (n === total && l.text.trim().length > 0) return l.to;
					if (l.text.trim().length === 0) return l.from;
				}
				return doc.line(total).to;
			}

			private clearDecoration() {
				if (this.widgetPos !== -1) {
					this.widgetPos = -1;
					this.view.dispatch({
						effects: setCursorButtonEffect.of([]),
					});
				}
			}

			private async invokeAt(pos: number) {
				const { runContinuation } = await import('./CursorContinuationFlow');
				const { InlinePrompt } = await import('./InlinePrompt');
				const editor = plugin.getObsidianEditor(this.view);
				if (!editor) return;
				const coords = this.view.coordsAtPos(pos);
				new InlinePrompt({
					placeholder: 'Continue writing…',
					x: coords ? coords.left : 0,
					y: coords ? coords.bottom : 0,
					onSubmit: (text) => {
						void runContinuation(plugin, editor, pos, text);
					},
				});
			}
		},
		{
			decorations: (v: { decorations: ReturnType<typeof Decoration.set> }) =>
				v.decorations,
		},
	);
}
