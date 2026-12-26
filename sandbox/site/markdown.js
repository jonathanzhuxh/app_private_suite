function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function stripFrontmatter(md) {
  return String(md || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function isSafeHttpUrl(url) {
  return /^https?:\/\/[^\s)]+$/i.test(String(url || '').trim());
}

const INLINE_TOKEN_SOURCE = /\[((?:\[[^\]\n]+\]|[^\]\n])+)\]\((https?:\/\/[^)\s]+)\)|\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]|\*\*([^*\n]+?)\*\*|`([^`\n]+?)`|\*([^*\n]+?)\*/.source;

function appendInlineNodes(parent, text, resolveDoc, onNavigateDoc) {
  const str = String(text ?? '');
  let cursor = 0;
  const re = new RegExp(INLINE_TOKEN_SOURCE, 'g');
  let match;

  while ((match = re.exec(str)) !== null) {
    if (match.index > cursor) {
      parent.append(document.createTextNode(str.slice(cursor, match.index)));
    }

    if (match[1] !== undefined && match[2] !== undefined) {
      const label = match[1];
      const href = match[2].trim();
      if (isSafeHttpUrl(href)) {
        const link = createEl('a', 'sbx-md-ext-link', label);
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        parent.append(link);
      } else {
        parent.append(document.createTextNode(match[0]));
      }
    } else if (match[3] !== undefined) {
      const target = match[3].trim();
      const label = (match[4] || target).trim();
      const hit = typeof resolveDoc === 'function' ? resolveDoc(target) : null;
      if (hit && typeof onNavigateDoc === 'function') {
        const docId = hit.doc?.id || '';
        const link = createEl('a', 'sbx-wikilink', label);
        link.href = docId ? `/sandbox/?tab=docs&doc=${encodeURIComponent(docId)}` : '/sandbox/?tab=docs';
        link.addEventListener('click', (event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onNavigateDoc(hit.world, hit.doc);
        });
        parent.append(link);
      } else {
        parent.append(createEl('span', 'sbx-wikilink-ref', label));
      }
    } else if (match[5] !== undefined) {
      const strong = document.createElement('strong');
      appendInlineNodes(strong, match[5], resolveDoc, onNavigateDoc);
      parent.append(strong);
    } else if (match[6] !== undefined) {
      parent.append(createEl('code', '', match[6]));
    } else if (match[7] !== undefined) {
      const em = document.createElement('em');
      appendInlineNodes(em, match[7], resolveDoc, onNavigateDoc);
      parent.append(em);
    }

    cursor = match.index + match[0].length;
  }

  if (cursor < str.length) {
    parent.append(document.createTextNode(str.slice(cursor)));
  }
}

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line) {
  return /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/.test(line);
}

function parseListLine(line) {
  const ulMatch = line.match(/^(\s*)[-*]\s+(.*)$/);
  if (ulMatch) {
    return { ordered: false, indent: ulMatch[1].length, text: ulMatch[2] };
  }
  const olMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
  if (olMatch) {
    return { ordered: true, indent: olMatch[1].length, text: olMatch[2] };
  }
  return null;
}

function isBlockStarter(lines, index) {
  const line = lines[index];
  if (!line || !line.trim()) return true;
  if (/^#{1,4}\s+/.test(line)) return true;
  if (/^\s*(?:---+|[*]{3,})\s*$/.test(line)) return true;
  if (/^\s*>\s?/.test(line)) return true;
  if (parseListLine(line)) return true;
  if (line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) return true;
  return false;
}

export function renderMarkdownToFragment(markdown, { resolveDoc = null, onNavigateDoc = null } = {}) {
  const frag = document.createDocumentFragment();
  const prose = createEl('article', 'sbx-prose');
  const lines = stripFrontmatter(markdown).split(/\r?\n/);

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const heading = document.createElement(`h${level}`);
      appendInlineNodes(heading, headingMatch[2].trim(), resolveDoc, onNavigateDoc);
      prose.append(heading);
      i += 1;
      continue;
    }

    if (/^\s*(?:---+|[*]{3,})\s*$/.test(line)) {
      prose.append(document.createElement('hr'));
      i += 1;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const wrap = createEl('div', 'sbx-table-wrap');
      const table = document.createElement('table');
      const thead = document.createElement('thead');
      const headRow = document.createElement('tr');
      for (const h of headers) {
        const th = document.createElement('th');
        appendInlineNodes(th, h, resolveDoc, onNavigateDoc);
        headRow.append(th);
      }
      thead.append(headRow);

      const tbody = document.createElement('tbody');
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        const cells = splitTableRow(lines[i]);
        const tr = document.createElement('tr');
        for (let c = 0; c < headers.length; c += 1) {
          const td = document.createElement('td');
          appendInlineNodes(td, cells[c] ?? '', resolveDoc, onNavigateDoc);
          tr.append(td);
        }
        tbody.append(tr);
        i += 1;
      }

      table.append(thead, tbody);
      wrap.append(table);
      prose.append(wrap);
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quote = document.createElement('blockquote');
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const p = document.createElement('p');
      qLines.forEach((ql, idx) => {
        if (idx > 0) p.append(document.createElement('br'));
        appendInlineNodes(p, ql, resolveDoc, onNavigateDoc);
      });
      quote.append(p);
      prose.append(quote);
      continue;
    }

    const listFirst = parseListLine(line);
    if (listFirst) {
      const rootTag = listFirst.ordered ? 'ol' : 'ul';
      const rootList = document.createElement(rootTag);
      const baseIndent = listFirst.indent;
      let lastTopLi = null;
      let subList = null;

      while (i < lines.length) {
        const item = parseListLine(lines[i]);
        if (!item) break;
        if (item.indent > baseIndent + 1 && lastTopLi) {
          const subTag = item.ordered ? 'ol' : 'ul';
          if (!subList || subList.tagName.toLowerCase() !== subTag) {
            subList = document.createElement(subTag);
            lastTopLi.append(subList);
          }
          const subLi = document.createElement('li');
          appendInlineNodes(subLi, item.text, resolveDoc, onNavigateDoc);
          subList.append(subLi);
        } else {
          if (item.ordered !== listFirst.ordered && item.indent <= baseIndent + 1) break;
          subList = null;
          const li = document.createElement('li');
          appendInlineNodes(li, item.text, resolveDoc, onNavigateDoc);
          rootList.append(li);
          lastTopLi = li;
        }
        i += 1;
      }
      prose.append(rootList);
      continue;
    }

    const pLines = [];
    while (i < lines.length && !isBlockStarter(lines, i)) {
      pLines.push(lines[i]);
      i += 1;
    }
    if (pLines.length > 0) {
      const p = document.createElement('p');
      pLines.forEach((pl, idx) => {
        if (idx > 0) p.append(document.createElement('br'));
        appendInlineNodes(p, pl, resolveDoc, onNavigateDoc);
      });
      prose.append(p);
    } else {
      i += 1;
    }
  }

  frag.append(prose);
  return frag;
}
