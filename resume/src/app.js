'use strict';

const pages = ['Basic Info', 'Professional Profile', 'Experience', 'Projects', 'Philosophy', 'Archive Maintenance'];
const slug = p => p.toLowerCase().replace(/ /g, '-');
const route = () => pages.find(p => slug(p) === location.hash.slice(1).toLowerCase()) || 'Basic Info';
let page = route();

const basicField = (label, key, value, area = false) => '<div class="basic-field">' + field(label, key, value, area) + '</div>';
const basicSave = () => '<div class="basic-save">' + button('Save basic info', 'profile', true) + '</div>';

function projectLinks(e) {
  const p = db.projects.find(item => e.projectIds.includes(item.id));
  if (!p) return '';
  return '<section class="featured-project"><div class="featured-project-label">代表项目</div><button type="button" class="featured-project-button" data-page="Projects" data-story="' + esc(p.id) + '"><span class="featured-project-name">' + esc(p.name) + '</span><span class="featured-project-arrow" aria-hidden="true">↗</span><span class="featured-project-caption">查看完整项目故事</span></button></section>';
}

function projectEmployer(p) {
  const owner = db.experience.find(e => e.projectIds.includes(p.id));
  return '<label for="owner' + esc(p.id) + '">关联任职经历</label><select id="owner' + esc(p.id) + '"><option value="">未关联</option>' +
    db.experience.map(e => '<option value="' + esc(e.id) + '" ' + (owner?.id === e.id ? 'selected' : '') + '>' + esc(e.company) + '</option>').join('') +
    '</select>';
}

function archiveSummaryBar() {
  return '<div class="archive-summary-bar"><span>已沉淀 <strong>' + db.experience.length + '</strong> 段经历 · <strong>' + db.projects.length + '</strong> 个项目 · <strong>' + facts().length + '</strong> 条职业事实</span><a class="crosslink-link" href="/career/">前往求职工作台 →</a></div>';
}

function render() {
  const holder = $('archive-holder');
  const panel = $('obsidian-dialog');
  if (holder && panel) holder.append(panel);

  $('nav').innerHTML = pages.map((n, i) => (
    (i === 0 ? '<div class="eyebrow">职业档案</div>' : i === 5 ? '<div class="eyebrow">维护区</div>' : '') +
    '<button type="button" class="nav ' + (page === n ? 'active' : '') + '" data-page="' + n + '">' + n + '</button>'
  )).join('') + '<div class="nav-crosslink"><a href="/career/">求职工作台 ↗</a></div>';

  let h = '';
  if (page === 'Basic Info') {
    const p = db.profile;
    h = title('01 / 职业档案', 'Basic Info', 'Personal information independent of any individual job or project.') +
      archiveSummaryBar() +
      '<div class="basic-info"><div class="card basic-card"><div class="basic-heading"><h2>身份与联系方式</h2></div><div class="basic-grid">' +
      basicField('Full name', 'name', p.name) +
      basicField('所在地', 'location', p.location) +
      basicField('电子邮箱', 'email', p.email) +
      basicField('联系电话', 'phone', p.phone) +
      '<div class="basic-wide">' + basicField('个人主页', 'homepage', p.homepage) + '</div>' +
      (p.contactOther ? '<div class="basic-wide">' + basicField('其他联系方式', 'contactOther', p.contactOther) + '</div>' : '') +
      '</div></div><div class="card basic-card"><div class="basic-heading"><h2>教育经历</h2></div><div class="basic-grid">' +
      basicField('学校', 'school', p.school) +
      basicField('学院', 'faculty', p.faculty) +
      '<div class="basic-wide">' + basicField('学位', 'degree', p.degree) + '</div>' +
      basicField('入学时间', 'educationStart', p.educationStart) +
      basicField('毕业时间', 'educationEnd', p.educationEnd) +
      (p.educationOther ? '<div class="basic-wide">' + basicField('其他教育信息', 'educationOther', p.educationOther) + '</div>' : '') +
      '</div></div>' + basicSave() + '</div>';
  }
  if (page === 'Professional Profile') {
    const p = db.profile;
    h = title('02 / 职业档案', 'Professional Profile', '职业定位、专业能力与发展方向，供求职材料及面试准备复用。') +
      '<div class="basic-info"><div class="card basic-card basic-summary"><div class="basic-heading"><h2>职业画像</h2></div>' +
      basicField('完整职业定位（生成简历时按 JD 精简）', 'extendedSummary', p.extendedSummary, true) +
      '</div><div class="card basic-card"><div class="basic-heading"><h2>专业能力</h2></div><div class="basic-grid"><div class="basic-wide">' +
      basicField('Skills', 'skills', p.skills, true) +
      '</div>' +
      basicField('Certifications', 'certifications', p.certifications, true) +
      basicField('Languages', 'languages', p.languages, true) +
      '</div></div><div class="card basic-card basic-summary"><div class="basic-heading"><h2>发展方向与边界</h2></div>' +
      basicField('目标方向、术语转译与红线', 'careerDirection', p.careerDirection, true) +
      '</div><div class="basic-save">' + button('保存职业画像', 'profile', true) + '</div></div>';
  }
  if (page === 'Experience') {
    h = title('03 / 职业档案', 'Experience', 'Employment history and role responsibilities only.') +
      '<div class="card-head"><h2>Employment</h2>' + button('Add experience', 'addexperience', true) + '</div>' +
      db.experience.map(e =>
        '<div class="card employment-card"><div class="employment-heading"><h2>' + esc(e.company || 'New experience') + '</h2><span class="muted">' + esc([e.location, e.dates].filter(Boolean).join(' · ')) + '</span></div>' +
        '<div class="employment-grid"><div>' + field('Company', 'company' + e.id, e.company) + '</div><div>' + field('所在城市', 'location' + e.id, e.location || '') + '</div></div>' +
        '<div class="employment-grid"><div>' + field('部门', 'department' + e.id, e.department) + '</div><div>' + field('职位', 'role' + e.id, e.role) + '</div></div>' +
        field('Dates', 'dates' + e.id, e.dates) +
        field('Facts (one per line)', 'facts' + e.id, e.facts, true) +
        field('Tags', 'tags' + e.id, e.tags) +
        projectLinks(e) +
        '<div class="employment-actions">' + button('Save', 'saveexperience:' + e.id) + ' ' + button('Delete', 'delexperience:' + e.id) + '</div></div>'
      ).join('');
  }
  if (page === 'Projects') {
    h = title('04 / 职业档案', 'Projects', 'Record project facts, outcomes and lessons without rewriting your career.') +
      '<div class="card-head"><h2>代表项目</h2>' + button('Add project', 'addproject', true) + '</div>' +
      db.projects.map(p =>
        '<div class="card" id="story-' + esc(p.id) + '"><h2>' + esc(p.name || 'New project') + '</h2>' +
        field('Project name', 'name' + p.id, p.name) +
        projectEmployer(p) +
        field('Facts and results (one per line)', 'facts' + p.id, p.facts, true) +
        field('Tags', 'tags' + p.id, p.tags) +
        field('Evidence URL or reference', 'source' + p.id, p.source) +
        '<div class="employment-actions">' + button('Save', 'saveproject:' + p.id) + ' ' + button('Delete', 'delproject:' + p.id) + '</div></div>'
      ).join('');
  }
  if (page === 'Philosophy') {
    h = title('05 / 职业档案', 'Philosophy', 'Principles and design decisions — not employment achievements.') +
      '<div class="notice">These records guide AI reasoning and interview narratives. They are not selectable CV achievement facts.</div>' +
      '<div class="card-head section-gap-top"><h2>Methodology library</h2>' + button('Add principle', 'addphilosophy', true) + '</div>' +
      db.philosophy.map(p =>
        '<div class="card"><h2>' + esc(p.name || 'New principle') + '</h2>' +
        field('Principle name', 'name' + p.id, p.name) +
        field('Methodology / philosophy', 'principle' + p.id, p.principle, true) +
        '<div class="employment-actions">' + button('Save', 'savephilosophy:' + p.id) + ' ' + button('Delete', 'delphilosophy:' + p.id) + '</div></div>'
      ).join('');
  }
  if (page === 'Archive Maintenance') {
    h = title('06 / 维护区', 'Archive Maintenance', 'Import local Markdown folders to update career records.');
  }

  $('main').innerHTML = h;
  if (page === 'Archive Maintenance' && panel) $('main').append(panel);
  bilingualUI();
  if (window.innerWidth <= 820) {
    document.querySelector('#nav .nav.active')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.page) {
    page = b.dataset.page;
    location.hash = slug(page);
    render();
    if (b.dataset.story) {
      const target = b.dataset.story;
      requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById('story-' + target)?.scrollIntoView({ block: 'start', behavior: 'smooth' })));
    } else {
      window.scrollTo(0, 0);
    }
    return;
  }
  const [a, k] = (b.dataset.action || '').split(':');
  if (!a) return;
  const obsidianOps = [];

  if (a === 'profile') {
    for (const key of Object.keys(db.profile)) {
      if ($(key)) db.profile[key] = $(key).value;
    }
    db.profile.contact = CareerMarkdown.contactLine(db.profile);
    db.profile.education = CareerMarkdown.educationLine(db.profile);
    obsidianOps.push({ op: 'put', section: 'profile', record: cloneData(db.profile) });
  } else if (a === 'addphilosophy') {
    db.philosophy.push({ id: id(), name: '', principle: '' });
  } else if (a === 'savephilosophy') {
    const p = db.philosophy.find(x => x.id === k);
    if (p) {
      for (const f of ['name', 'principle']) if ($(f + k)) p[f] = $(f + k).value;
      delete p.source;
      obsidianOps.push({ op: 'put', section: 'philosophy', record: cloneData(p) });
    }
  } else if (a === 'delphilosophy') {
    if (!confirm(tr('Delete this principle?'))) return;
    const removed = db.philosophy.find(x => x.id === k);
    db.philosophy = db.philosophy.filter(x => x.id !== k);
    if (removed) obsidianOps.push({ op: 'delete', section: 'philosophy', record: cloneData(removed) });
  } else if (a === 'addexperience') {
    db.experience.unshift({ id: id(), company: '', location: '', department: '', role: '', dates: '', facts: '', tags: '', source: '', projectIds: [] });
  } else if (a === 'addproject') {
    db.projects.push({ id: id(), name: '', company: '', facts: '', tags: '', source: '' });
  } else if (a === 'saveexperience' || a === 'saveproject') {
    const section = a === 'saveexperience' ? 'experience' : 'projects';
    const obj = db[section].find(x => x.id === k);
    if (obj) {
      for (const f of Object.keys(obj).filter(x => x !== 'id' && x !== 'sourceFile')) {
        if ($(f + k)) obj[f] = $(f + k).value;
      }
      if (a === 'saveexperience') sortExperienceDesc(db.experience);
      const touchedExp = [];
      if (a === 'saveproject') {
        const owner = $('owner' + k)?.value;
        const ownerExp = db.experience.find(exp => exp.id === owner);
        obj.company = ownerExp ? ownerExp.company : '';
        for (const exp of db.experience) {
          const had = exp.projectIds.includes(k);
          exp.projectIds = exp.projectIds.filter(x => x !== k);
          if (exp.id === owner) exp.projectIds.push(k);
          if (had !== exp.projectIds.includes(k)) touchedExp.push(exp);
        }
      }
      obsidianOps.push({ op: 'put', section, record: cloneData(obj) });
      for (const exp of touchedExp) obsidianOps.push({ op: 'put', section: 'experience', record: cloneData(exp) });
    }
  } else if (a === 'delexperience' || a === 'delproject') {
    if (!confirm(tr('Delete this record?'))) return;
    const key = a === 'delexperience' ? 'experience' : 'projects';
    const removed = db[key].find(x => x.id === k);
    db[key] = db[key].filter(x => x.id !== k);
    const touchedExp = [];
    if (key === 'projects') {
      for (const exp of db.experience) {
        if (exp.projectIds.includes(k)) {
          exp.projectIds = exp.projectIds.filter(x => x !== k);
          touchedExp.push(exp);
        }
      }
    }
    if (removed) {
      obsidianOps.push({ op: 'delete', section: key, record: cloneData(removed) });
      for (const exp of touchedExp) obsidianOps.push({ op: 'put', section: 'experience', record: cloneData(exp) });
    }
  }

  const saved = save();
  render();
  if (saved && obsidianOps.length) syncMaintainToObsidian(obsidianOps);
});

const markdownInput = $('markdown-folder');
if ($('import-markdown') && markdownInput) {
  $('import-markdown').onclick = () => markdownInput.click();
  markdownInput.onchange = async () => {
    const files = Array.from(markdownInput.files);
    markdownInput.value = '';
    if (!files.length) return;
    const control = $('import-markdown');
    control.disabled = true;
    try {
      const bundle = await CareerMarkdown.importFolder(files);
      if (!confirm(tr('Replace the career profile with these Markdown files? Applications and drafts will be kept.'))) return;
      applyCareerSource(bundle, true);
    } catch (error) {
      alert(error.message);
    } finally {
      control.disabled = false;
    }
  };
}

window.addEventListener('hashchange', () => { page = route(); render(); });
render();
