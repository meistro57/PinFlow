// CHANGELOG.md -> HTML for the What's new dialog. Handles only what the changelog uses.
import { esc } from './util.js';

const REPO = 'https://github.com/meistro57/PinFlow/blob/main/';

const inline = (s) => esc(s)
  .replace(/`([^`]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
  .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, text, to) => {
    const url = /^https:\/\//.test(to) ? to : /^[\w./-]+$/.test(to) ? REPO + to : null;
    return url ? `<a href="${url}" target="_blank" rel="noopener">${text}</a>` : text;
  });

export function changelogHtml(md) {
  const sections = md.replace(/\r/g, '').split(/^(?=## )/m)
    .filter((s) => !/^## \[Unreleased\]\s*$/.test(s.trim())); // nothing waiting, nothing to show
  const out = [];
  let list = false;
  for (const line of sections.join('').split('\n')) {
    const item = line.startsWith('- ');
    if (item !== list && (item || line.trim())) { out.push(item ? '<ul>' : '</ul>'); list = item; }
    const h = line.match(/^(#{1,3}) (.+)$/);
    if (item) out.push(`<li>${inline(line.slice(2))}</li>`);
    else if (h) out.push(`<h${h[1].length}>${inline(h[2].replace(/^\[([^\]]+)\]/, '$1'))}</h${h[1].length}>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push('</ul>');
  return out.join('');
}
