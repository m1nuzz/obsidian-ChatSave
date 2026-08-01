import obsidianmd from 'eslint-plugin-obsidianmd';
import { DEFAULT_BRANDS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/brands.js';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'scripts/version-bump.mjs',
		'vitest.config.ts',
		'test',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
				...globals.node,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: [
						'eslint.config.mts',
						'manifest.json',
						'vitest.config.ts',
					],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		// Rule overrides below document deliberate deviations from the
		// recommended config. See plan.md risk register entries for rationale.
		files: ['src/**/*.ts'],
		rules: {
			// SSE streaming requires fetch(); requestUrl cannot consume a
			// ReadableStream incrementally. Frozen decision #? (see plan.md).
			'no-restricted-globals': 'off',
			// Declarative settings API (getSettingDefinitions) needs Obsidian
			// 1.13+; minAppVersion is frozen at 1.5.0 (see plan.md).
			'obsidianmd/settings-tab/prefer-setting-definitions': 'off',
			'obsidianmd/ui/sentence-case': [
				'warn',
				{
					enforceCamelCaseLower: true,
					brands: [...DEFAULT_BRANDS, 'ChatSave'],
					ignoreRegex: ['^https?://', '^sk-', '^gpt-'],
				},
			],
		},
	},
	{
		files: ['src/**/*.test.ts'],
		languageOptions: {
			globals: {
				...globals.vitest,
			},
		},
	},
);
