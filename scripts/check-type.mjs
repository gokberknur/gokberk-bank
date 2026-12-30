// Type lint — keeps a type role from being applied half-way.
//
// Why this exists: a type role is ONE token holding a whole `font` value (family, weight, size and
// leading together). There are two ways to end up with less than the role, and both are silent.
// The old form of this mistake, a role's size without its line-height, spread to 165 rules across
// 65 files before anyone measured it.
//
// THE RULES — two, deliberately narrow:
//   1. A role token (`--gok-type-*`, or `--gok-density-control-type`) is read by `font` and by
//      nothing else. `font-size: var(--gok-type-body-small)` is invalid, so the browser drops it and
//      the text keeps whatever size cascaded down; the token lint sees a real token and accepts it.
//      The `-tracking` tokens belong to `letter-spacing` and are exempt.
//   2. In a rule whose `font` reads a role, no `font-size`, `line-height`, `font-weight`,
//      `font-family` or `font-variant-numeric` comes before it. `font` resets all five, so an
//      earlier one does nothing: a medium label turns regular, a money column loses its tabular
//      figures.
//
// It does NOT insist on the role's own weight or leading. A glyph centred with `line-height: 1`
// (an emoji, a badge count, a chevron) or a medium label is a real and correct thing: state it
// after the `font` line.
//
// Scope: `<style>` blocks in .svelte plus .css files.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const EXTS = ['.svelte', '.css'];

// PERMANENT, reasoned exceptions. Empty, and it should stay that way: both rules ask only for the
// right property and the right order, which is always possible. Add an entry with a reason, not
// with "legacy".
const ALLOW = new Map();

const ROLE = /var\(\s*(--gok-type-(?![\w-]*-tracking\b)[\w-]+|--gok-density-control-type(?![\w-]))/g;
const RESET_BY_FONT =
	/(?<![\w-])(font-size|line-height|font-weight|font-family|font-variant-numeric)\s*:/g;

/** The innermost `{...}` containing index `i`, as [openBraceIndex, closeBraceIndex]. */
function ownBlock(css, i) {
	let depth = 0;
	let j = i;
	while (j > 0) {
		j -= 1;
		if (css[j] === '}') depth += 1;
		else if (css[j] === '{') {
			if (depth === 0) break;
			depth -= 1;
		}
	}
	if (css[j] !== '{') return null;
	let k = i;
	depth = 0;
	while (k < css.length) {
		if (css[k] === '{') depth += 1;
		else if (css[k] === '}') {
			if (depth === 0) break;
			depth -= 1;
		}
		k += 1;
	}
	return [j, k];
}

/** This block's own declarations, with any nested blocks removed. */
function ownDeclarations(block) {
	let depth = 0;
	let out = '';
	for (const ch of block) {
		if (ch === '{') depth += 1;
		else if (ch === '}') depth -= 1;
		else if (depth === 0) out += ch;
	}
	return out;
}

/** Where the statement (a declaration or a selector) that ends at `i` starts. */
function statementStart(css, i) {
	const before = css.slice(0, i);
	return Math.max(before.lastIndexOf('}'), before.lastIndexOf('{'), before.lastIndexOf(';')) + 1;
}

/** The selector immediately preceding a block's opening brace, for the error message. */
function selectorFor(css, openIndex) {
	return css
		.slice(statementStart(css, openIndex), openIndex)
		.trim()
		.replace(/\s+/g, ' ')
		.slice(0, 60);
}

function walk(dir) {
	const out = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) out.push(...walk(full));
		else if (EXTS.some((e) => name.endsWith(e))) out.push(full);
	}
	return out;
}

const found = [];
for (const file of walk(SRC)) {
	const rel = relative(ROOT, file).split('\\').join('/');
	const text = readFileSync(file, 'utf8');

	// A .svelte file's CSS is its <style> block; a .css file is all CSS.
	const regions = [];
	if (rel.endsWith('.svelte')) {
		for (const m of text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
			regions.push({ css: m[1], offset: m.index + m[0].indexOf(m[1]) });
		}
	} else {
		regions.push({ css: text, offset: 0 });
	}

	for (const { css: raw, offset } of regions) {
		// Blank the comments but keep every index, so prose about a token is not read as CSS.
		const css = raw.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));

		for (const m of css.matchAll(ROLE)) {
			const block = ownBlock(css, m.index);
			if (!block || ALLOW.has(`TYPE ${rel}`)) continue;
			const [open] = block;
			const start = statementStart(css, m.index);
			const property = css.slice(start, m.index).split(':')[0].trim();

			let problem;
			if (property !== 'font') {
				problem =
					`reads ${m[1]} in ${property}, but the token is a whole font value.` +
					`\n        Write font: var(${m[1]}); and state what differs from the role after it.`;
			} else {
				const lost = [...ownDeclarations(css.slice(open + 1, start)).matchAll(RESET_BY_FONT)];
				if (lost.length === 0) continue;
				problem =
					`sets ${lost.map((l) => l[1]).join(', ')} before font: var(${m[1]}), which resets it.` +
					`\n        Move it after the font line, or drop it when the role already says so.`;
			}
			found.push({
				file: rel,
				line: text.slice(0, offset + m.index).split('\n').length,
				selector: selectorFor(css, open),
				problem
			});
		}
	}
}

if (found.length > 0) {
	console.error(`\n✖ type-lint: ${found.length} half-applied type role(s):\n`);
	for (const v of found) {
		console.error(`  ${v.file}:${v.line}  ${v.selector}`);
		console.error(`      → ${v.problem}`);
	}
	console.error('');
	process.exit(1);
}

console.log(
	`✔ type-lint: every type role is read by font, with nothing before it to reset${ALLOW.size ? ` (${ALLOW.size} reasoned exception(s))` : ''}.`
);
