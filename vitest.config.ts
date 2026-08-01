import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		alias: {
			obsidian: fileURLToPath(
				new URL('./test/__mocks__/obsidian.ts', import.meta.url),
			),
		},
	},
	test: {
		environment: 'jsdom',
		include: ['src/**/*.test.ts'],
		coverage: {
			provider: 'v8',
			reporter: ['text', 'json-summary'],
			include: ['src/ai/**', 'src/patch/**', 'src/session/**'],
			thresholds: {
				lines: 70,
				functions: 70,
				statements: 70,
			},
		},
	},
});
