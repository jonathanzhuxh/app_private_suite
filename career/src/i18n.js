'use strict';

const dictionary = {
  "Import Markdown": "导入 Markdown",
  "Replace the career profile with these Markdown files? Applications and drafts will be kept.": "用这批 Markdown 更新职业资料？申请记录和草稿会保留。",
  "Home": "主页",
  "Workplace": "求职工作台",
  "Interview": "面试准备",
  "Basic Info": "基本信息",
  "Experience": "职业经历",
  "Projects": "项目经历",
  "Philosophy": "方法论",
  "Templates": "简历模板",
  "Archive Maintenance": "档案维护",
  "Sync encrypted notes from Obsidian, write edits back, and import Markdown folders.": "同步 Obsidian 加密档案、写回修改，并导入 Markdown 文件夹。",
  "Workspace": "工作区",
  "Content": "内容区",
  "Maintain": "维护区",
  "Career Studio": "职业工作室",
  "One career. Multiple perspectives.": "一套职业事实，多种求职视角。",
  "A personal career data infrastructure — maintain facts once, reuse them for every opportunity.": "个人职业数据基础设施：一次维护，多次复用。",
  "Experience records": "任职记录",
  "Career facts": "职业事实",
  "Applications": "求职记录",
  "Analyse job descriptions, select evidence and build tailored CVs.": "分析岗位描述、选择相关事实并生成定制简历。",
  "Prepare questions, answers and follow-up challenges for each application.": "针对每个岗位准备问题、答案与追问。",
  "Open module →": "进入模块 →",
  "Employment history and role responsibilities.": "任职时间线及岗位职责。",
  "Employment history and role responsibilities only.": "仅维护任职经历与岗位职责。",
  "Project facts, results and supporting evidence.": "项目事实、成果及证据。",
  "Methodology, design principles and professional thinking.": "方法论、设计原则及职业思维。",
  "CV structure and content generation rules.": "简历结构与生成规则。",
  "Application": "求职申请",
  "New application": "新建申请",
  "Select an application": "选择申请",
  "Untitled": "未命名",
  "Job title / company": "岗位名称 / 公司",
  "JD source URL": "JD 来源网址",
  "Job description": "岗位描述（原文）",
  "Save JD": "保存 JD",
  "Open source URL": "打开来源网址",
  "Import JD text file": "导入 JD 文本",
  "Generate materials": "生成求职材料",
  "Copy AI prompt": "复制 AI 指令",
  "Personal information independent of any individual job or project.": "独立于单一岗位或项目的个人资料。",
  "Full name": "姓名",
  "Skills": "技能",
  "Certifications": "专业认证",
  "Languages": "语言能力",
  "Save basic info": "保存基本信息",
  "Employment": "任职经历",
  "Add experience": "添加任职经历",
  "New experience": "新任职经历",
  "Company": "公司",
  "Dates": "任职时间",
  "Facts (one per line)": "职业事实（每行一条）",
  "Tags": "标签",
  "Save": "保存",
  "Delete": "删除",
  "Record project facts, outcomes and lessons without rewriting your career.": "记录项目事实、成果与经验教训。",
  "Add project": "添加项目",
  "New project": "新项目",
  "Project name": "项目名称",
  "Facts and results (one per line)": "项目事实与成果（每行一条）",
  "Evidence URL or reference": "证据网址或参考资料",
  "Principles and design decisions — not employment achievements.": "方法论与设计决策，不等同于工作业绩。",
  "These records guide AI reasoning and interview narratives. They are not selectable CV achievement facts.": "用于指导 AI 分析与面试叙事，不作为可选简历业绩事实。",
  "Methodology library": "方法论知识库",
  "Add principle": "添加方法论",
  "New principle": "新方法论",
  "Principle name": "方法论名称",
  "Methodology / philosophy": "核心思想",
  "Generation instructions": "生成规则",
  "Prepare, review and refine answers using real evidence.": "基于真实经历准备、审核及完善面试答案。",
  "Create starter questions": "创建基础问题",
  "Copy interview AI prompt": "复制面试 AI 指令",
  "Add question": "添加问题",
  "Question": "问题（英文）",
  "Answer / notes": "答案 / 笔记（英文）",
  "Evidence IDs / references": "事实编号 / 参考资料",
  "Save answer": "保存答案",
  "Select or create an application in Workplace first.": "请先在求职工作台选择或创建申请。",
  "Master CV template": "主简历模板",
  "Original Word layout": "原始 Word 版式",
  "One-page A4 · Arial · original section hierarchy, margins and bullet indentation.": "单页 A4 · Arial · 原始章节结构、页边距及项目符号缩进。",
  "Original DOCX attached": "已附加原始 DOCX",
  "Built-in layout available": "可使用内置版式",
  "Attach the original DOCX to reuse its actual Word formatting. Without it, export uses a reconstructed layout based on the original document’s measured properties. The file remains in this browser.": "上传原始 DOCX 可复用其 Word 格式；否则采用重建版式。文件保存在本地浏览器。",
  "Attach original DOCX": "上传原始 DOCX",
  "Download original": "下载原件",
  "Remove attachment": "移除附件",
  "Walk me through your career.": "请介绍你的职业经历。",
  "What makes your experience relevant to this role?": "你的经历为什么适合此岗位？",
  "Describe a difficult project and its outcome.": "介绍一个困难的项目及成果。",
  "How would you handle a challenge from a senior stakeholder?": "如何应对高级利益相关者的质疑？",
  "Question (Chinese)": "问题（中文）",
  "Answer (Chinese)": "答案（中文）",
  "Delete this record?": "删除此记录？",
  "Delete this principle?": "删除此方法论？",
  "Delete this question?": "删除此问题？",
  "Select facts first.": "请先选择事实。",
  "Select facts in Workplace first.": "请先在工作台选择事实。",
  "Enter a valid HTTP(S) URL.": "请输入有效网址。",
  "Copied. Review the text before sending it to an AI provider.": "已复制。发送给 AI 前请检查内容。",
  "Attach your original Word document first.": "请先上传原始 Word 文档。"
};

const tr = x => dictionary[x] || x;

function bilingualUI() {
  document.documentElement.lang = 'zh-CN';
  if ($('import-markdown')) $('import-markdown').textContent = tr('Import Markdown');
  for (const root of [$('nav'), $('main')]) {
    if (!root) continue;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()) {
      if (node.parentElement.closest('textarea,.paper-preview')) continue;
      const t = node.nodeValue.trim();
      if (t === 'Professional Profile') node.nodeValue = node.nodeValue.replace(t, '职业画像');
      else if (t === 'Identity, contact and education.') node.nodeValue = node.nodeValue.replace(t, '个人身份、联系方式与教育经历。');
      else if (t === 'Professional summary, skills, certifications and languages.') node.nodeValue = node.nodeValue.replace(t, '职业简介、技能、认证及语言能力。');
      else if (dictionary[t]) node.nodeValue = node.nodeValue.replace(t, dictionary[t]);
      else if (/^\d+ \/ (Workspace|Content|Maintain|Maintenance)$/.test(t)) node.nodeValue = t.replace(/Workspace|Content|Maintain|Maintenance/, x => x === 'Workspace' ? '工作区' : x === 'Content' ? '内容区' : '维护区');
    }
  }
}
