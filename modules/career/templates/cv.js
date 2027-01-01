'use strict';

const MASTER_RULES = [
  "Write a strict ONE-PAGE English CV on A4.",
  "Start with the candidate's name, a single contact line (with Home Page link when available), and one concise Keywords line tailored to the role.",
  "Use these exact section headings in order: Summary, Experience, Education & Skills.",
  "Write a crisp 2-3 line role-specific Summary.",
  "List Experience in reverse chronological order (company, department/function and title on the left, dates on the right). Keep 3-4 tight, measurable impact bullets for recent/key roles and 1-2 for earlier roles so the entire CV fits comfortably on ONE A4 page.",
  "Keep dates, scope and metrics 100% faithful to the verified facts. Group relevant project links neatly under the corresponding role.",
  "In Education & Skills, list the degree and dates, then Tools/Skills with applicable certifications and Languages with proficiency levels."
].join(" ");

const master = () => ({ id: 'original', name: '一页 A4 主简历模板', rules: MASTER_RULES });
const cvTemplates = () => [master()];

function refreshMasterTemplate(templates) {
  const existing = Array.isArray(templates) ? templates.find(t => t.id === 'original') : null;
  const kept = existing
    ? { id: 'original', name: '一页 A4 主简历模板', rules: existing.rules || MASTER_RULES }
    : master();
  if (Array.isArray(templates)) {
    templates.length = 0;
    templates.push(kept);
  }
}
