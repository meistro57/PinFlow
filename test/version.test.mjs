import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION } from '../js/version.js';
import { changelogHtml } from '../js/changelog.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('version.js, package.json and CHANGELOG.md agree', () => {
  assert.equal(JSON.parse(read('package.json')).version, VERSION);
  assert.equal(read('CHANGELOG.md').match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1], VERSION);
});

test('CHANGELOG keeps an [Unreleased] section for the next change', () => assert.match(read('CHANGELOG.md'), /^## \[Unreleased\]$/m));

test('changelog renders lists, code and links, and escapes HTML', () => {
  const html = changelogHtml('# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-01-01\n\n### Added\n- `a` <img src=x> [doc](docs/A.md)\n- [bad](javascript:alert)\n\n### Fixed\n- b\n');
  assert.equal(html, '<h1>Changelog</h1><h2>1.0.0 - 2026-01-01</h2><h3>Added</h3><ul>'
    + '<li><code>a</code> &lt;img src=x&gt; <a href="https://github.com/meistro57/PinFlow/blob/main/docs/A.md" target="_blank" rel="noopener">doc</a></li>'
    + '<li>bad</li></ul><h3>Fixed</h3><ul><li>b</li></ul>');
  assert.match(changelogHtml('## [Unreleased]\n\n### Added\n- next\n'), /Unreleased.*next/, 'pending changes do show');
});
