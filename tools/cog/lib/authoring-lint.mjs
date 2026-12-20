// Cognitive-hygiene & bilingual-layering linter for CogOS execution control plane.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, parseFrontmatter } from './common.mjs';

export function stripLiteralsForLangCheck(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ')
    .replace(/"[^"\n]*"/g, ' ')
    .replace(/(^|[\s([{:;,/])'[^'\n]+'/g, '$1 ')
    .replace(/[「“〈][^」”〉\n]*[」”〉]/g, ' ');
}

export function cjkRatioPct(text) {
  const cleaned = stripLiteralsForLangCheck(text).replace(/<!--[\s\S]*?-->/g, ' ');
  const nonWs = cleaned.replace(/\s+/g, '');
  if (!nonWs) return 0;
  const cjk = (nonWs.match(/[\u4e00-\u9fff]/g) || []).length;
  return Math.round((cjk / nonWs.length) * 100);
}

function checkDenseLines(file, body, maxLen, findings) {
  let inFence = false;
  const lines = String(body || '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) { inFence = !inFence; continue; }
    if (inFence || /^\s*\|/.test(line)) continue;
    if (line.length > maxLen) {
      findings.push({ file, rule: 'dense-line', message: `line ${i + 1} is ${line.length} chars (> ${maxLen}); split into bullets or references` });
    }
  }
}

function listDir(dirAbs, filter) {
  if (!fs.existsSync(dirAbs)) return [];
  return fs.readdirSync(dirAbs, { withFileTypes: true }).filter(filter).map((e) => e.name).sort();
}

export function auditHarnessAuthoring(rootDir, cfg = null) {
  const resolved = cfg ?? loadConfig(rootDir);
  const a = resolved.authoring ?? {};
  const b = resolved.budgets ?? {};
  const opts = {
    maxCoreCjkPct: a.maxCoreCjkPct ?? 5,
    maxSkillCjkPct: a.maxSkillCjkPct ?? 10,
    maxLineChars: a.maxLineChars ?? 360,
    skillDescSoftBytes: b.skillDescSoftBytes ?? 260,
    indexMdSoftBytes: b.indexMdSoftBytes ?? 12288
  };
  const findings = [];

  // AGENTS.md check
  const agentsAbs = path.join(rootDir, 'AGENTS.md');
  if (fs.existsSync(agentsAbs)) {
    const raw = fs.readFileSync(agentsAbs, 'utf8');
    const visible = raw.replace(/<!--[\s\S]*?-->/g, '');
    const pct = cjkRatioPct(visible);
    if (pct > opts.maxCoreCjkPct) {
      findings.push({ file: 'AGENTS.md', rule: 'execution-lang-cjk', message: `AGENTS.md has ${pct}% CJK (> ${opts.maxCoreCjkPct}%); keep control plane English + quoted literals` });
    }
    if (/当前阶段|Current\s+(?:stage|phase)\s*:|\b20\d\d-\d\d-\d\d\b/i.test(visible)) {
      findings.push({ file: 'AGENTS.md', rule: 'agents-md-volatile-state', message: 'contains volatile date/stage state breaking prompt cache; move mutable state to state/' });
    }
    checkDenseLines('AGENTS.md', visible, opts.maxLineChars, findings);
  }

  // Skills check
  const skillsAbs = path.join(rootDir, '.agents/skills');
  for (const name of listDir(skillsAbs, (e) => e.isDirectory())) {
    const rel = `.agents/skills/${name}/SKILL.md`;
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) continue;
    const { data, body } = parseFrontmatter(fs.readFileSync(full, 'utf8'));
    const descBytes = Buffer.byteLength(String(data.description || ''), 'utf8');
    if (descBytes > opts.skillDescSoftBytes) {
      findings.push({ file: rel, rule: 'skill-desc-bloat', message: `description is ${descBytes}B (> ${opts.skillDescSoftBytes}B metadata budget)` });
    }
    const pct = cjkRatioPct(`${data.description || ''}\n${body}`);
    if (pct > opts.maxSkillCjkPct) {
      findings.push({ file: rel, rule: 'execution-lang-cjk', message: `skill has ${pct}% CJK (> ${opts.maxSkillCjkPct}%); keep execution scaffold English + quoted literals` });
    }
    checkDenseLines(rel, body, opts.maxLineChars, findings);
  }

  // Rules check
  const rulesAbs = path.join(rootDir, '.agents/rules');
  for (const f of listDir(rulesAbs, (e) => e.isFile() && e.name.endsWith('.md'))) {
    const rel = `.agents/rules/${f}`;
    const { data, body } = parseFrontmatter(fs.readFileSync(path.join(rootDir, rel), 'utf8'));
    const pct = cjkRatioPct(`${data.description || ''}\n${body}`);
    if (pct > opts.maxCoreCjkPct) {
      findings.push({ file: rel, rule: 'execution-lang-cjk', message: `rule has ${pct}% CJK (> ${opts.maxCoreCjkPct}%); keep rules English` });
    }
    checkDenseLines(rel, body, opts.maxLineChars, findings);
  }

  // Subagents check
  const agentsDirAbs = path.join(rootDir, '.agents/agents');
  for (const f of listDir(agentsDirAbs, (e) => e.isFile() && e.name.endsWith('.md'))) {
    const rel = `.agents/agents/${f}`;
    const { data, body } = parseFrontmatter(fs.readFileSync(path.join(rootDir, rel), 'utf8'));
    const pct = cjkRatioPct(`${data.description || ''}\n${body}`);
    if (pct > opts.maxCoreCjkPct) {
      findings.push({ file: rel, rule: 'execution-lang-cjk', message: `subagent has ${pct}% CJK (> ${opts.maxCoreCjkPct}%); keep prompts English` });
    }
    checkDenseLines(rel, body, opts.maxLineChars, findings);
  }

  // INDEX.md budget check
  const idxAbs = path.join(rootDir, 'INDEX.md');
  if (fs.existsSync(idxAbs)) {
    const bytes = fs.statSync(idxAbs).size;
    if (bytes > opts.indexMdSoftBytes) {
      findings.push({ file: 'INDEX.md', rule: 'index-bloat', message: `INDEX.md is ${bytes}B (> ${opts.indexMdSoftBytes}B); keep Tier-1 router compact` });
    }
  }

  return { findings };
}
