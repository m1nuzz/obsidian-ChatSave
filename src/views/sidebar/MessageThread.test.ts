import { describe, expect, it, vi, beforeAll } from 'vitest';
import { formatMessageTime, rangeBetween, MessageThread } from './MessageThread';
import type { ChatMessage, ChatSession } from '../../types/data-contracts';
import type { ChatSaveView } from '../ChatSaveView';

/** Obsidian augments HTMLElement with createDiv/createEl/setText/etc. Polyfill
 * the subset MessageThread uses so we can exercise it under jsdom. */
function polyfillObsidianDom(): void {
	const proto = HTMLElement.prototype as unknown as Record<string, unknown>;
	if (proto.__chatsaveDomPolyfilled) return;
	proto.__chatsaveDomPolyfilled = true;

	const createEl = function (
		this: HTMLElement,
		tag: string,
		opts: Record<string, unknown> = {},
	): HTMLElement {
		const el = this.ownerDocument.createElement(tag);
		if (typeof opts.cls === 'string') el.className = opts.cls;
		if (typeof opts.text === 'string') el.textContent = opts.text;
		if (typeof opts.title === 'string') el.setAttribute('title', opts.title);
		this.appendChild(el);
		return el;
	};
	proto.createEl = createEl;
	proto.createDiv = function (this: HTMLElement, opts: Record<string, unknown> = {}) {
		return createEl.call(this, 'div', opts);
	};
	proto.createSpan = function (this: HTMLElement, opts: Record<string, unknown> = {}) {
		return createEl.call(this, 'span', opts);
	};
	proto.setText = function (this: HTMLElement, text: string) {
		this.textContent = text;
	};
	proto.empty = function (this: HTMLElement) {
		while (this.firstChild) this.removeChild(this.firstChild);
	};
	proto.addClass = function (this: HTMLElement, ...classes: string[]) {
		this.classList.add(...classes);
	};
	proto.removeClass = function (this: HTMLElement, ...classes: string[]) {
		this.classList.remove(...classes);
	};
	proto.toggleClass = function (this: HTMLElement, cls: string, on: boolean) {
		this.classList.toggle(cls, on);
	};

	if (typeof document.elementFromPoint !== 'function') {
		Object.defineProperty(document, 'elementFromPoint', {
			configurable: true,
			writable: true,
			value: () => null,
		});
	}
}

function makeMessage(id: string, role: ChatMessage['role'], content: string): ChatMessage {
	return { id, role, content, timestamp: '2026-08-01T10:00:00.000Z' };
}

function makeThread() {
	const container = document.body.createDiv();
	document.body.appendChild(container);
	const view = { plugin: {} } as unknown as ChatSaveView;
	const thread = new MessageThread(view, container);
	thread.render();
	const messages = [
		makeMessage('m1', 'user', 'first message body'),
		makeMessage('m2', 'assistant', 'second message body'),
		makeMessage('m3', 'user', 'third message body'),
	];
	thread.setSession({
		schemaVersion: 1,
		id: 's1',
		type: 'chatsave-session',
		title: 't',
		source: { kind: 'none' },
		created: '2026-08-01T10:00:00.000Z',
		updated: '2026-08-01T10:00:00.000Z',
		model: 'm',
		messages,
		archived: false,
	} as unknown as ChatSession);
	const bubbles = Array.from(container.querySelectorAll<HTMLElement>('.chatsave-msg'));
	const bodies = bubbles.map(
		(b) => b.querySelector<HTMLElement>('.chatsave-msg-body') as HTMLElement,
	);
	return { container, thread, bodies };
}

function dispatch(el: HTMLElement, type: string, clientX = 0, clientY = 0): void {
	el.dispatchEvent(
		new MouseEvent(type, {
			bubbles: true,
			cancelable: true,
			clientX,
			clientY,
			button: 0,
		}),
	);
}

function selectedCount(container: HTMLElement): number {
	return container.querySelectorAll('.chatsave-msg.is-selected').length;
}

beforeAll(() => {
	polyfillObsidianDom();
});

describe('formatMessageTime', () => {
	it('formats a valid ISO timestamp with date and time', () => {
		const out = formatMessageTime('2026-08-01T14:05:00.000Z');
		expect(out).toContain(', ');
		expect(out.split(', ').length).toBe(2);
	});

	it('returns an empty string for invalid input', () => {
		expect(formatMessageTime('not-a-date')).toBe('');
		expect(formatMessageTime('')).toBe('');
	});
});

describe('rangeBetween', () => {
	const ids = ['a', 'b', 'c', 'd'];

	it('returns the inclusive range in forward order', () => {
		expect(rangeBetween(ids, 'a', 'c')).toEqual(['a', 'b', 'c']);
	});

	it('returns the inclusive range in reverse order', () => {
		expect(rangeBetween(ids, 'c', 'a')).toEqual(['a', 'b', 'c']);
	});

	it('selects nothing for a single-message range (2+ rule)', () => {
		expect(rangeBetween(ids, 'b', 'b')).toEqual([]);
	});

	it('returns an empty array for unknown ids', () => {
		expect(rangeBetween(ids, 'x', 'b')).toEqual([]);
		expect(rangeBetween(ids, 'a', 'z')).toEqual([]);
	});

	it('returns an empty array for an empty message list', () => {
		expect(rangeBetween([], 'a', 'b')).toEqual([]);
	});
});

describe('MessageThread drag selection', () => {
	it('arms message selection when dragging from the body into another bubble, even when e.target stays stuck on the start bubble', () => {
		const { container, thread, bodies } = makeThread();
		dispatch(bodies[0]!, 'mousedown', 10, 10);
		// Browsers retarget mousemove to the press origin during native text
		// selection; the fix hit-tests the pointer instead.
		const spy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(bodies[1]!);
		dispatch(bodies[0]!, 'mousemove', 60, 60);
		spy.mockRestore();

		expect(selectedCount(container)).toBe(2);
		expect(thread.getSelected()).toEqual(['m1', 'm2']);

		dispatch(bodies[1]!, 'mouseup', 60, 60);
		expect(container.querySelector('.chatsave-selection-bar')).not.toBeNull();
		expect(thread.copySelected()).toContain('first message body');
		expect(thread.copySelected()).toContain('second message body');
	});

	it('keeps native selection and selects no messages while dragging within one bubble', () => {
		const { container, bodies } = makeThread();
		dispatch(bodies[0]!, 'mousedown', 10, 10);
		const spy = vi.spyOn(document, 'elementFromPoint').mockReturnValue(bodies[0]!);
		dispatch(bodies[0]!, 'mousemove', 30, 30);
		dispatch(bodies[0]!, 'mouseup', 30, 30);
		spy.mockRestore();

		expect(selectedCount(container)).toBe(0);
	});

	it('clears selection when the drag returns to a single message', () => {
		const { container, bodies } = makeThread();
		dispatch(bodies[0]!, 'mousedown', 10, 10);
		const spy = vi.spyOn(document, 'elementFromPoint');
		spy.mockReturnValueOnce(bodies[1]!);
		dispatch(bodies[0]!, 'mousemove', 60, 60);
		spy.mockReturnValueOnce(bodies[0]!);
		dispatch(bodies[0]!, 'mousemove', 20, 20);
		dispatch(bodies[0]!, 'mouseup', 20, 20);
		spy.mockRestore();

		expect(selectedCount(container)).toBe(0);
		expect(container.querySelector('.chatsave-selection-bar')).toBeNull();
	});
});
