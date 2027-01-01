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

function experienceSortKey(dates) {
  const parts = String(dates || '').split(/[–—-]/).map(s => s.trim());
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
  d.profile.contact = CareerMarkdown.contactLine(d.profile);
  d.profile.education = CareerMarkdown.educationLine(d.profile);
  for (const e of d.experience) {
    e.location ??= '';
    e.department ??= '';
    if (!Array.isArray(e.projectIds)) e.projectIds = [];
  }
  sortExperienceDesc(d.experience);
  return d;
}

function migrate(d) {
  d.philosophy ??= [];
  d.snippets ??= [];
  d.profile.certifications ??= '';
  d.profile.languages ??= '';
  return d;
}

function applyCareerBundle(d, bundle) {
  const b = cloneData(bundle);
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
  d.experience = b.experience;
  d.projects = b.projects;
  d.philosophy = b.philosophy;
  if (Array.isArray(b.jobs)) {
    const syncedIds = new Set(b.jobs.map(j => j.id));
    const localUnsynced = (d.jobs || []).filter(j => !j.sourceFile && !syncedIds.has(j.id));
    d.jobs = [...b.jobs, ...localUnsynced];
    if (!d.jobs.some(j => j.id === d.active)) d.active = d.jobs[0]?.id || null;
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
