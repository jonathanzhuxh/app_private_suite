'use strict';

function cloneData(v) {
  return JSON.parse(JSON.stringify(v));
}

function seed() {
  return {
    bundleVersion: '',
    profile: Object.fromEntries('name location email phone homepage contactOther contact school faculty degree educationStart educationEnd educationOther education extendedSummary skills certifications languages careerDirection'.split(' ').map(key => [key, ''])),
    experience: [],
    projects: [],
    philosophy: [],
    templates: typeof cvTemplates === 'function' ? cvTemplates() : [],
    jobs: [],
    snippets: [],
    active: null
  };
}

function splitContact(p) {
  const raw = String(p.contact || '');
  const parts = raw.split(/\s*\|\s*|\r?\n/).map(x => x.trim()).filter(Boolean);
  const detected = { location: '', email: '', phone: '', homepage: '', contactOther: '' };
  for (const part of parts) {
    if (/^https?:\/\//i.test(part) && !detected.homepage) detected.homepage = part;
    else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(part) && !detected.email) detected.email = part;
    else if (/^\+?[\d\s().-]{7,}$/.test(part) && !detected.phone) detected.phone = part;
    else if (!detected.location && !/^(home page|homepage|个人主页)$/i.test(part) && !part.includes('@') && !/^https?:/i.test(part)) detected.location = part;
    else if (!/^(home page|homepage|个人主页)$/i.test(part)) detected.contactOther = [detected.contactOther, part].filter(Boolean).join(' | ');
  }
  for (const k of Object.keys(detected)) if (p[k] === undefined) p[k] = detected[k];
  p.contact = contactLine(p);
  return p;
}

function contactLine(p) {
  return CareerMarkdown.contactLine(p);
}

function educationLine(p) {
  return CareerMarkdown.educationLine(p);
}

function splitEducation(p) {
  if (p.school !== undefined) {
    p.education = educationLine(p);
    return p;
  }
  const raw = String(p.education || '');
  let parts = raw.split(/\s*\|\s*/).map(x => x.trim()).filter(Boolean);
  const dates = raw.match(/(\d{4}(?:[.-]\d{1,2})?)\s*[–—-]\s*(\d{4}(?:[.-]\d{1,2})?|Present)/i);
  if (dates) parts = parts.map(x => x.replace(dates[0], '').trim()).filter(Boolean);
  p.school = parts.length > 1 ? parts.shift() : '';
  p.faculty = parts.length > 1 ? parts.shift() : '';
  p.degree = parts.shift() || '';
  p.educationStart = dates?.[1] || '';
  p.educationEnd = dates?.[2] || '';
  p.educationOther = parts.join(' | ');
  p.education = educationLine(p);
  return p;
}

function experienceSortKey(dates) {
  const raw = String(dates || '');
  const parts = raw.split(/[–—-]/).map(s => s.trim());
  const parseYm = s => {
    if (!s) return 0;
    if (/present|至今|now/i.test(s)) return 999912;
    const m = s.match(/(\d{4})(?:[./-](\d{1,2}))?/);
    return m ? Number(m[1]) * 100 + Number(m[2] || 0) : 0;
  };
  const start = parseYm(parts[0]);
  const end = parts.length > 1 ? parseYm(parts[1]) : start;
  return [end, start];
}

function sortExperienceDesc(list) {
  if (!Array.isArray(list)) return list;
  return list.sort((a, b) => {
    const [aEnd, aStart] = experienceSortKey(a.dates);
    const [bEnd, bStart] = experienceSortKey(b.dates);
    return (bEnd - aEnd) || (bStart - aStart);
  });
}

function links(d) {
  splitContact(d.profile);
  splitEducation(d.profile);
  if (!d.profile.careerDirection) {
    d.profile.careerDirection = [d.profile.targetDirections, d.profile.crossIndustryNarrative, d.profile.careerBoundaries].filter(Boolean).join('\n\n');
  }
  delete d.profile.targetDirections;
  delete d.profile.crossIndustryNarrative;
  delete d.profile.careerBoundaries;
  delete d.translations;
  for (const e of d.experience) {
    e.location ??= '';
    if (!Array.isArray(e.projectIds)) {
      e.projectIds = d.projects
        .filter(p => p.company && e.company && e.company.toLowerCase().includes(p.company.toLowerCase()))
        .map(p => p.id);
    }
    if (e.department === undefined) {
      const oldRole = e.role || '';
      const parts = oldRole.split(' | ');
      e.department = parts.length > 1 ? parts.shift() : '';
      e.role = parts.join(' | ');
    }
  }
  for (const ph of (d.philosophy || [])) delete ph.source;
  sortExperienceDesc(d.experience);
  return d;
}

function migrate(d) {
  if (!Array.isArray(d.philosophy)) {
    d.philosophy = [];
    d.projects = d.projects.filter(p => p.id !== 'method');
  }
  if (!Array.isArray(d.snippets)) d.snippets = [];
  d.profile.certifications ??= '';
  d.profile.languages ??= '';
  return d;
}

function applyCareerBundle(d, bundle) {
  const b = cloneData(bundle);
  // Preserve private local-only contact fields if the user entered them in the browser
  const localPrivate = {
    email: d.profile?.email || '',
    phone: d.profile?.phone || '',
    contactOther: d.profile?.contactOther || '',
    educationOther: d.profile?.educationOther || ''
  };
  d.profile = {
    ...b.profile,
    email: b.profile.email || localPrivate.email,
    phone: b.profile.phone || localPrivate.phone,
    contactOther: b.profile.contactOther || localPrivate.contactOther,
    educationOther: b.profile.educationOther || localPrivate.educationOther
  };
  d.profile.contact = contactLine(d.profile);
  d.profile.education = educationLine(d.profile);
  d.experience = b.experience;
  d.projects = b.projects;
  d.philosophy = b.philosophy;
  if (Array.isArray(b.jobs)) {
    const syncedIds = new Set(b.jobs.map(j => j.id));
    const localUnsynced = (d.jobs || []).filter(j => !j.sourceFile && !syncedIds.has(j.id));
    d.jobs = [...b.jobs, ...localUnsynced];
    if (!d.jobs.some(j => j.id === d.active)) {
      d.active = d.jobs[0]?.id || null;
    }
  }
  if (Array.isArray(b.snippets)) {
    const syncedSnippetIds = new Set(b.snippets.map(s => s.id));
    const localUnsyncedSnippets = (d.snippets || []).filter(s => !s.sourceFile && !syncedSnippetIds.has(s.id));
    d.snippets = [...b.snippets, ...localUnsyncedSnippets];
  } else if (!Array.isArray(d.snippets)) {
    d.snippets = [];
  }
  d.bundleVersion = b.version;
  return links(d);
}

