'use strict';

const CareerMarkdown = (() => {
  function parseFrontmatter(raw) {
    const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
    if (!match) return { meta: {}, body: raw };
    const meta = {};
    for (const line of match[1].split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const colon = trimmed.indexOf(':');
      if (colon === -1) continue;
      const key = trimmed.slice(0, colon).trim();
      const valStr = trimmed.slice(colon + 1).trim();
      if (!valStr) {
        meta[key] = '';
      } else if (valStr.startsWith('[') && valStr.endsWith(']')) {
        try {
          meta[key] = JSON.parse(valStr);
        } catch {
          meta[key] = valStr
            .slice(1, -1)
            .split(',')
            .map(s => s.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean);
        }
      } else if ((valStr.startsWith('"') && valStr.endsWith('"')) || (valStr.startsWith("'") && valStr.endsWith("'"))) {
        try {
          meta[key] = JSON.parse(valStr.startsWith("'") ? `"${valStr.slice(1, -1).replace(/"/g, '\\"')}"` : valStr);
        } catch {
          meta[key] = valStr.slice(1, -1);
        }
      } else {
        meta[key] = valStr;
      }
    }
    return { meta, body: match[2] };
  }
  
  function parseSections(body) {
    const sections = {};
    let current = null;
    for (const line of body.split(/\r?\n/)) {
      const h2 = line.match(/^##\s+(.+?)\s*$/);
      if (h2) {
        current = h2[1].trim();
        sections[current] = [];
      } else if (current !== null) {
        sections[current].push(line);
      }
    }
    for (const k of Object.keys(sections)) {
      sections[k] = sections[k].join('\n').trim();
    }
    return sections;
  }
  
  function parseParagraphs(text) {
    if (!text) return '';
    return String(text)
      .split(/\r?\n\s*\r?\n/)
      .map(block => block.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join(' '))
      .filter(Boolean)
      .join('\n\n');
  }

  function parseList(text) {
    if (!text) return '';
    const items = [];
    for (const rawLine of String(text).split(/\r?\n/)) {
      const bullet = rawLine.match(/^\s*-\s+(.*)$/);
      if (bullet) items.push(bullet[1].trim());
    }
    return items.join('\n');
  }
  
  function contactLine(p) {
    return [p.location, p.email, p.phone, p.homepage, p.contactOther]
      .map(x => String(x || '').trim())
      .filter(Boolean)
      .join(' | ');
  }
  
  function educationLine(p) {
    return [
      p.school,
      p.faculty,
      p.degree,
      [p.educationStart, p.educationEnd].filter(Boolean).join(' – '),
      p.educationOther
    ]
      .map(x => String(x || '').trim())
      .filter(Boolean)
      .join(' | ');
  }

  function readMarkdownDir(files, directory) {
    const prefix = directory + '/';
    return Array.from(files.keys()).filter(name => name.startsWith(prefix)).sort().map(name => {
      const file = name.slice(prefix.length);
      const { meta, body } = parseFrontmatter(files.get(name));
      return { file, meta, sections: parseSections(body) };
    });
  }
  
  async function importFolder(selected) {
    const paths = Array.from(selected, file => [file.webkitRelativePath || file.name, file]);
    const roots = paths.filter(([path]) => /(?:^|\/)profile\.md$/i.test(path));
    const preferred = roots.filter(([path]) => /(?:^|\/)career\/profile\.md$/i.test(path));
    const candidates = preferred.length ? preferred : roots;
    if (candidates.length !== 1) throw new Error('Select the Obsidian career folder containing profile.md.');
    const prefix = candidates[0][0].slice(0, -'profile.md'.length);
    const files = new Map();
    for (const [path, file] of paths) {
      if (!path.startsWith(prefix)) continue;
      const name = path.slice(prefix.length);
      if (name.toLowerCase() !== 'profile.md' && !/^(experience|projects|philosophy|applications|snippets)\/[^/_][^/]*\.md$/i.test(name)) continue;
      if (file.size > 2097152) throw new Error('A career Markdown file is too large.');
      const content = (await file.text()).replace(/^\uFEFF/, '');
      if (!/^---\r?\n[\s\S]+?\r?\n---(?:\r?\n|$)/.test(content)) throw new Error('Invalid Markdown front matter: ' + name);
      files.set(name.toLowerCase() === 'profile.md' ? 'profile.md' : name, content);
    }
    if (!files.has('profile.md')) throw new Error('profile.md is required.');
    const serialized = JSON.stringify(Array.from(files).sort(([left],[right]) => left.localeCompare(right)));
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
    const version = Array.from(new Uint8Array(digest).slice(0, 6), byte => byte.toString(16).padStart(2, '0')).join('');
    return build(files, version);
  }
  
  function build(files, version) {
    // 1. Profile
    const profileRaw = files.get('profile.md');
    const { meta: pm, body: pb } = parseFrontmatter(profileRaw);
    const ps = parseSections(pb);

    const dirRaw = ps['Career Direction & Boundaries'] || [
      ps['Open Directions & Target Roles'],
      ps['Cross-Industry Narrative & Terminology Translation'],
      ps['Boundaries & Deal-Breakers']
    ].filter(Boolean).join('\n\n');

    const profile = {
      name: pm.name || '',
      location: pm.location || '',
      email: pm.email || '',
      phone: pm.phone || '',
      homepage: pm.homepage || '',
      contactOther: pm.contactOther || '',
      contact: '',
      school: pm.school || '',
      faculty: pm.faculty || '',
      degree: pm.degree || '',
      educationStart: pm.educationStart || '',
      educationEnd: pm.educationEnd || '',
      educationOther: pm.educationOther || '',
      education: '',
      extendedSummary: parseParagraphs(ps['Professional Profile'] || ps['Extended Professional Profile'] || ps['Short Summary']),
      skills: pm.skills || '',
      certifications: pm.certifications || '',
      languages: pm.languages || '',
      careerDirection: parseParagraphs(dirRaw)
    };
    profile.contact = contactLine(profile);
    profile.education = educationLine(profile);

    // 2. Experience
    const experience = readMarkdownDir(files, 'experience').map(({ file, meta, sections }) => {
      const id = meta.id || file.slice(0, -3).replace(/^\d+-/, '');
      const tagsVal = meta.keywords ?? meta.tags ?? '';
      return {
        id,
        sourceFile: file,
        company: meta.company || '',
        location: meta.location || '',
        department: meta.department || '',
        role: meta.role || '',
        dates: meta.dates || '',
        facts: parseList(sections['Facts']),
        tags: Array.isArray(tagsVal) ? tagsVal.join('、') : tagsVal,
        source: meta.source || '',
        projectIds: Array.isArray(meta.projects) ? meta.projects : []
      };
    });

    // 3. Projects
    const projects = readMarkdownDir(files, 'projects').map(({ file, meta, sections }) => {
      const id = meta.id || file.slice(0, -3).replace(/^\d+-/, '');
      const tagsVal = meta.keywords ?? meta.tags ?? '';
      return {
        id,
        sourceFile: file,
        name: meta.name || '',
        company: meta.company || '',
        facts: parseList(sections['Facts']),
        tags: Array.isArray(tagsVal) ? tagsVal.join('、') : tagsVal,
        source: meta.source || ''
      };
    });

    // 4. Philosophy
    const philosophy = readMarkdownDir(files, 'philosophy').map(({ file, meta, sections }) => {
      const id = meta.id || file.slice(0, -3).replace(/^\d+-/, '');
      return {
        id,
        sourceFile: file,
        name: meta.name || '',
        principle: parseParagraphs(sections['Principle'])
      };
    });
    
    // 5. Applications (Workplace & Interview)
    const appHeadingRe = /^##\s+(Job Description|English CV Draft|Chinese CV Draft|Gap Analysis|Interview Q&A)\s*$/;
    function parseApplicationBody(body) {
      const sections = {};
      let current = null;
      for (const line of body.split(/\r?\n/)) {
        const m = line.match(appHeadingRe);
        if (m) {
          current = m[1];
          sections[current] = [];
        } else if (current !== null) {
          sections[current].push(line);
        }
      }
      for (const k of Object.keys(sections)) sections[k] = sections[k].join('\n').trim();
      return sections;
    }
    function parseInterviewQA(text) {
      if (!text) return [];
      const blocks = text.split(/(?=^###\s+Q\d+\b)/m).map(b => b.trim()).filter(b => /^###\s+Q\d+\b/.test(b));
      const labelRe = /^\*\*(Question \(EN\)|Question \(ZH\)|Answer \(EN\)|Answer \(ZH\)|Evidence):\*\*\s*(.*)$/;
      return blocks.map(block => {
        const item = { question: '', questionzh: '', answer: '', answerzh: '', evidence: '' };
        const keyMap = {
          'Question (EN)': 'question',
          'Question (ZH)': 'questionzh',
          'Answer (EN)': 'answer',
          'Answer (ZH)': 'answerzh',
          'Evidence': 'evidence'
        };
        let activeKey = null;
        const lines = block.split(/\r?\n/).slice(1);
        for (const line of lines) {
          const m = line.match(labelRe);
          if (m) {
            activeKey = keyMap[m[1]];
            item[activeKey] = m[2] ? [m[2]] : [];
          } else if (activeKey) {
            item[activeKey].push(line);
          }
        }
        for (const k of Object.keys(item)) {
          if (Array.isArray(item[k])) item[k] = item[k].join('\n').trim();
        }
        return item;
      });
    }
    const jobs = Array.from(files.keys())
      .filter(name => name.startsWith('applications/'))
      .sort()
      .map(name => {
        const file = name.slice('applications/'.length);
        const { meta, body } = parseFrontmatter(files.get(name));
        const sections = parseApplicationBody(body);
        const id = meta.id || file.slice(0, -3).replace(/^\d+-/, '');
        return {
          id,
          sourceFile: file,
          title: meta.title || '',
          url: meta.url || '',
          jd: sections['Job Description'] || '',
          draft: sections['English CV Draft'] || '',
          draftZh: sections['Chinese CV Draft'] || '',
          gapReport: sections['Gap Analysis'] || '',
          qa: parseInterviewQA(sections['Interview Q&A'])
        };
      });

    // 6. Snippets (Reusable Q&A / text snippets)
    const snippets = Array.from(files.keys())
      .filter(name => name.startsWith('snippets/'))
      .sort()
      .map(name => {
        const file = name.slice('snippets/'.length);
        const { meta, body } = parseFrontmatter(files.get(name));
        const id = meta.id || file.slice(0, -3).replace(/^\d+-/, '');
        const tagsVal = meta.category ?? meta.tags ?? meta.keywords ?? '';
        const headingMatch = body.match(/^##\s+(?:Content|Answer|Body)\s*$/m);
        const content = headingMatch
          ? body.slice(headingMatch.index + headingMatch[0].length).trim()
          : body.replace(/^#\s+.*$/m, '').trim();
        return {
          id,
          sourceFile: file,
          title: meta.title || meta.name || '',
          category: Array.isArray(tagsVal) ? tagsVal.join('、') : tagsVal,
          content,
        };
      });

    return {
      version,
      profile,
      experience,
      projects,
      philosophy,
      jobs,
      snippets
    };
  }

  function yamlStr(value) {
    return JSON.stringify(String(value ?? '').replace(/\r?\n/g, ' ').trim());
  }

  function yamlList(values) {
    return JSON.stringify((Array.isArray(values) ? values : []).map(v => String(v ?? '').trim()).filter(Boolean));
  }

  function formatPlainParagraphs(text) {
    return String(text ?? '').split(/\r?\n\s*\r?\n/).map(p => p.trim().replace(/\r?\n/g, ' ')).filter(Boolean).join('\n\n');
  }

  function formatPlainList(text) {
    return String(text ?? '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(line => `- ${line}`).join('\n');
  }

  function serializeProfile(profile) {
    const p = profile || {};
    const fm = [
      '---',
      `name: ${yamlStr(p.name)}`,
      `location: ${yamlStr(p.location)}`,
      `email: ${yamlStr(p.email)}`,
      `phone: ${yamlStr(p.phone)}`,
      `homepage: ${yamlStr(p.homepage)}`,
      `contactOther: ${yamlStr(p.contactOther)}`,
      `school: ${yamlStr(p.school)}`,
      `faculty: ${yamlStr(p.faculty)}`,
      `degree: ${yamlStr(p.degree)}`,
      `educationStart: ${yamlStr(p.educationStart)}`,
      `educationEnd: ${yamlStr(p.educationEnd)}`,
      `educationOther: ${yamlStr(p.educationOther)}`,
      `skills: ${yamlStr(p.skills)}`,
      `certifications: ${yamlStr(p.certifications)}`,
      `languages: ${yamlStr(p.languages)}`,
      '---'
    ].join('\n');

    const heading = `# ${(p.name || '个人档案').trim()}`;
    const sections = [
      ['Professional Profile', formatPlainParagraphs(p.extendedSummary)],
      ['Career Direction & Boundaries', formatPlainParagraphs(p.careerDirection)]
    ];
    const body = sections.map(([title, content]) => content ? `## ${title}\n\n${content}` : `## ${title}`).join('\n\n');
    return `${fm}\n\n${heading}\n\n${body}\n`;
  }

  function serializeExperience(record) {
    const e = record || {};
    const fm = [
      '---',
      `id: ${yamlStr(e.id)}`,
      `company: ${yamlStr(e.company)}`,
      `location: ${yamlStr(e.location)}`,
      `department: ${yamlStr(e.department)}`,
      `role: ${yamlStr(e.role)}`,
      `dates: ${yamlStr(e.dates)}`,
      `keywords: ${yamlStr(e.tags)}`,
      `projects: ${yamlList(e.projectIds)}`,
      `source: ${yamlStr(e.source)}`,
      '---'
    ].join('\n');
    const deptRole = [e.department, e.role].map(s => String(s || '').trim()).filter(Boolean).join(' | ');
    const heading = `# ${(e.company || e.id || '任职经历').trim()}${deptRole ? ` — ${deptRole}` : ''}`;
    const facts = formatPlainList(e.facts);
    return `${fm}\n\n${heading}\n\n## Facts${facts ? `\n\n${facts}` : ''}\n`;
  }

  function serializeProject(record) {
    const p = record || {};
    const fm = [
      '---',
      `id: ${yamlStr(p.id)}`,
      `name: ${yamlStr(p.name)}`,
      `company: ${yamlStr(p.company)}`,
      `keywords: ${yamlStr(p.tags)}`,
      `source: ${yamlStr(p.source)}`,
      '---'
    ].join('\n');
    const heading = `# ${(p.name || p.id || '项目经历').trim()}`;
    const facts = formatPlainList(p.facts);
    return `${fm}\n\n${heading}\n\n## Facts${facts ? `\n\n${facts}` : ''}\n`;
  }

  function serializePhilosophy(record) {
    const p = record || {};
    const fm = [
      '---',
      `id: ${yamlStr(p.id)}`,
      `name: ${yamlStr(p.name)}`,
      '---'
    ].join('\n');
    const heading = `# ${(p.name || p.id || '方法论').trim()}`;
    const principle = formatPlainParagraphs(p.principle);
    return `${fm}\n\n${heading}\n\n## Principle${principle ? `\n\n${principle}` : ''}\n`;
  }

  function serializeApplication(record) {
    const j = record || {};
    const fm = [
      '---',
      `id: ${yamlStr(j.id)}`,
      `title: ${yamlStr(j.title)}`,
      `url: ${yamlStr(j.url)}`,
      '---'
    ].join('\n');
    const heading = `# ${(j.title || j.id || '求职申请').trim()}`;
    const qaBlocks = (Array.isArray(j.qa) ? j.qa : []).map((q, idx) => {
      const parts = [`### Q${idx + 1}`];
      parts.push(`**Question (EN):**\n${String(q.question || '').trim()}`);
      parts.push(`**Question (ZH):**\n${String(q.questionzh || '').trim()}`);
      parts.push(`**Answer (EN):**\n${String(q.answer || '').trim()}`);
      parts.push(`**Answer (ZH):**\n${String(q.answerzh || '').trim()}`);
      parts.push(`**Evidence:**\n${String(q.evidence || '').trim()}`);
      return parts.join('\n\n');
    }).join('\n\n');
    const sections = [
      ['Job Description', String(j.jd || '').trim()],
      ['English CV Draft', String(j.draft || '').trim()],
      ['Chinese CV Draft', String(j.draftZh || '').trim()],
      ['Gap Analysis', String(j.gapReport || '').trim()],
      ['Interview Q&A', qaBlocks]
    ];
    const body = sections.map(([title, content]) => content ? `## ${title}\n\n${content}` : `## ${title}`).join('\n\n');
    return `${fm}\n\n${heading}\n\n${body}\n`;
  }

  function serializeSnippet(record) {
    const s = record || {};
    const fm = [
      '---',
      `id: ${yamlStr(s.id)}`,
      `title: ${yamlStr(s.title)}`,
      `category: ${yamlStr(s.category)}`,
      '---'
    ].join('\n');
    const heading = `# ${(s.title || s.id || '常用文本').trim()}`;
    const body = String(s.content ?? '').replace(/\r\n/g, '\n').trim();
    return `${fm}\n\n${heading}\n\n## Content${body ? `\n\n${body}` : ''}\n`;
  }

  function slugifyFileName(text, fallbackId = '') {
    const base = String(text ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    if (base) return base;
    const fb = String(fallbackId ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 16);
    return fb || 'record';
  }
  
  return {
    importFolder,
    contactLine,
    educationLine,
    serializeProfile,
    serializeExperience,
    serializeProject,
    serializePhilosophy,
    serializeApplication,
    serializeSnippet,
    slugifyFileName
  };
})();
