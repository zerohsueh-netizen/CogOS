// Pure knowledge-graph scanner & validator for meta/, knowledge/, and configured radar proposals.
import fs from 'node:fs';
import path from 'node:path';
import { parseFrontmatter, walk } from './common.mjs';

const ONTOLOGICAL_TYPES = new Set(['entity', 'process', 'emergent', 'normative', 'heuristic']);
const EVIDENCE_TIERS = new Set(['strong', 'moderate', 'heuristic', 'value-tradition', 'avoid']);
const CONCEPT_STATUSES = new Set(['seed', 'active', 'evergreen', 'superseded']);
const PATH_TARGET_TYPES = new Set(['book', 'topic', 'project']);
const PATH_STATUSES = new Set(['active', 'paused', 'completed']);
const DECISION_STATUSES = new Set(['open', 'decided', 'reviewed', 'archived']);
const WORK_STATUSES = new Set(['active', 'archived']);
const ROI_VERDICTS = new Set(['adopt-candidate', 'experiment', 'watch', 'reject']);
const ENTROPY_COSTS = new Set(['low', 'medium', 'high']);
const PROPOSAL_STATUSES = new Set(['draft', 'ready-for-handoff', 'adopted', 'rejected-after-spike', 'deferred']);

const MEDICAL_DOSING_RE = /建议服用\s*\d|推荐剂量|每日服用\s*\d|确诊为(?!.*(?:医生|临床|需由))/;

export function stripCodeBlocks(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');
}

export function extractWikiLinks(body) {
  const cleaned = stripCodeBlocks(body);
  const out = [];
  for (const m of cleaned.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)) {
    const target = m[1].trim();
    if (target) out.push(target);
  }
  return [...new Set(out)];
}

function classifyDoc(relPath, proposalsDirRel = 'radar') {
  const cleanProp = String(proposalsDirRel || 'radar').replace(/^\/+|\/+$/g, '');
  if (relPath.startsWith('meta/constitution/principles/')) return 'principle';
  if (relPath === 'meta/constitution/constitution.md') return 'constitution';
  if (relPath.startsWith('meta/')) return 'meta';
  if (/^knowledge\/domains\/[^/]+\/map\.md$/.test(relPath)) return 'domain-map';
  if (relPath.startsWith('knowledge/concepts/CON-')) return 'concept';
  if (relPath.startsWith('knowledge/models/MOD-')) return 'model';
  if (relPath.startsWith('knowledge/sources/SRC-')) return 'source';
  if (relPath.startsWith('knowledge/syntheses/SYN-')) return 'synthesis';
  if (relPath.startsWith('knowledge/paths/PATH-')) return 'path';
  if (relPath.startsWith('knowledge/decisions/DEC-')) return 'decision';
  if (relPath.startsWith('knowledge/work/WORK-')) return 'work-note';
  if ((relPath.startsWith(`${cleanProp}/PROP-`) || relPath.startsWith('radar/')) && path.posix.basename(relPath).startsWith('PROP-')) {
    return 'proposal';
  }
  if (relPath.startsWith('radar/')) return 'meta';
  return 'other';
}

const asArray = (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : v ? [String(v)] : []);

function hasSection(body, patterns) {
  const cleaned = stripCodeBlocks(body);
  return patterns.some((re) => re.test(cleaned));
}

function extractSection(body, headingRe) {
  const cleaned = stripCodeBlocks(body);
  const idx = cleaned.search(headingRe);
  if (idx === -1) return null;
  const after = cleaned.slice(idx);
  const nextH = after.slice(1).search(/^##\s+/m);
  return nextH === -1 ? after : after.slice(0, nextH + 1);
}

function hasRetrievalPrompts(body) {
  const section = extractSection(body, /^##\s+(?:主动检索题|Retrieval Prompts)\s*$/m);
  return Boolean(section && /^\s*(?:[-*]|\d+\.)\s+\S+/m.test(section));
}

function detectCycles(nodesById, edges) {
  const adj = new Map();
  for (const id of nodesById.keys()) adj.set(id, []);
  for (const e of edges) {
    if (e.kind !== 'prereq') continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push(e.to);
  }
  const color = new Map();
  const stack = [];
  const cycles = [];
  const seenKey = new Set();

  const dfs = (u) => {
    color.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) || []) {
      const c = color.get(v) ?? 0;
      if (c === 1) {
        const start = stack.indexOf(v);
        const cycle = [...stack.slice(start), v];
        const key = cycle.join(' -> ');
        if (!seenKey.has(key)) {
          seenKey.add(key);
          cycles.push(cycle);
        }
      } else if (c === 0 && nodesById.has(v)) {
        dfs(v);
      }
    }
    stack.pop();
    color.set(u, 2);
  };

  for (const id of [...nodesById.keys()].sort()) {
    if ((color.get(id) ?? 0) === 0) dfs(id);
  }
  return cycles;
}

function validateMedicalSafety(doc, cfg, errors) {
  const medCfg = cfg.packs?.medicalSafety;
  if (!medCfg?.enabled) return;
  if (!['concept', 'source', 'synthesis', 'path', 'decision'].includes(doc.kind)) return;
  const medDomains = new Set(asArray(medCfg.domains));
  const docDomains = asArray(doc.data.domains);
  if (!docDomains.some((d) => medDomains.has(d))) return;

  const cleaned = stripCodeBlocks(doc.body);
  const hasRedFlags = /(?:红旗警示|Red Flags)/i.test(cleaned);
  const hasClinicReady = /(?:就诊提问|非诊疗免责|Doctor Questions)/i.test(cleaned);
  if (!hasRedFlags || !hasClinicReady) {
    errors.push(`${doc.path}: medicalSafety pack requires "红旗警示" and "就诊提问/非诊疗免责" on medical-domain docs`);
  }
  if (MEDICAL_DOSING_RE.test(cleaned)) {
    errors.push(`${doc.path}: medicalSafety pack blocks direct dosing or diagnosis directives`);
  }
}

function validateDoc(doc, cfg, validDomains, errors) {
  const { path: file, kind, data, body } = doc;
  const req = (fields) => {
    for (const f of fields) {
      if (data[f] === undefined || data[f] === '') {
        errors.push(`${file}: missing required frontmatter field "${f}"`);
      }
    }
  };

  if (['meta', 'constitution', 'principle'].includes(kind)) {
    req(['id', 'layer', 'status', 'owner', 'read_when']);
    if (!asArray(data.read_when).length) errors.push(`${file}: read_when must list at least one trigger`);
    return;
  }

  if (kind === 'domain-map') {
    req(['id', 'domain', 'title', 'status', 'epistemic_style', 'read_when']);
    if (data.domain && validDomains.size && !validDomains.has(String(data.domain))) {
      errors.push(`${file}: unregistered domain "${data.domain}"`);
    }
    if (!asArray(data.read_when).length) errors.push(`${file}: read_when must list at least one trigger`);
    return;
  }

  if (kind === 'concept') {
    req(['id', 'title', 'domains', 'ontological_type', 'evidence_tier', 'status', 'updated']);
    const doms = asArray(data.domains);
    if (!doms.length) errors.push(`${file}: concept must declare at least 1 domain`);
    for (const d of doms) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    if (data.ontological_type && !ONTOLOGICAL_TYPES.has(String(data.ontological_type))) {
      errors.push(`${file}: invalid ontological_type "${data.ontological_type}"`);
    }
    if (data.evidence_tier && !EVIDENCE_TIERS.has(String(data.evidence_tier))) {
      errors.push(`${file}: invalid evidence_tier "${data.evidence_tier}"`);
    }
    if (data.status && !CONCEPT_STATUSES.has(String(data.status))) {
      errors.push(`${file}: invalid status "${data.status}"`);
    }
    const status = String(data.status || '');
    if (status === 'active' || status === 'evergreen') {
      if (!hasSection(body, [/^##\s+(?:本质与第一性原理|First Principles)\s*$/m])) {
        errors.push(`${file}: active/evergreen concept missing "## 本质与第一性原理"`);
      }
      if (!hasRetrievalPrompts(body)) {
        errors.push(`${file}: active/evergreen concept missing "## 主动检索题" with at least 1 prompt`);
      }
    }
    const mentionsAnalogy = data.has_analogy === true || /^#{2,3}\s+.*类比/m.test(stripCodeBlocks(body));
    if (mentionsAnalogy && !/(?:类比失效边界|Analogy Boundary)/.test(stripCodeBlocks(body))) {
      errors.push(`${file}: concept uses an analogy without explicit "类比失效边界"`);
    }
    validateMedicalSafety(doc, cfg, errors);
    return;
  }

  if (kind === 'model') {
    req(['id', 'title', 'domains', 'evidence_tier', 'status', 'updated']);
    const doms = [...new Set(asArray(data.domains))];
    if (doms.length < 2) errors.push(`${file}: cross-domain model must span >= 2 distinct domains (got ${doms.length})`);
    for (const d of doms) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    if (data.evidence_tier && !EVIDENCE_TIERS.has(String(data.evidence_tier))) {
      errors.push(`${file}: invalid evidence_tier "${data.evidence_tier}"`);
    }
    const cleaned = stripCodeBlocks(body);
    if (!/^\s*\|.+\|\s*$/m.test(cleaned)) {
      errors.push(`${file}: cross-domain model must include a Markdown isomorphism table`);
    }
    if (!/(?:边界|失效)/.test(cleaned)) {
      errors.push(`${file}: cross-domain model must state boundary/failure conditions ("边界" or "失效")`);
    }
    return;
  }

  if (kind === 'source') {
    req(['id', 'title', 'source_type', 'triage_verdict', 'domains', 'status', 'ingested_at']);
    for (const d of asArray(data.domains)) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    const status = String(data.status || '');
    const verdict = String(data.triage_verdict || '');
    if (status === 'active' && (verdict === 'deep-distill' || verdict === 'syntopical')) {
      const enrich = extractSection(body, /^##\s+(?:认知四联增强|Cognitive Enrichment)\s*$/m);
      if (!enrich) {
        errors.push(`${file}: active ${verdict} source missing "## 认知四联增强"`);
      } else {
        for (const sub of ['前置补缺', '关联挂接', '引申与反方', '应用迁移']) {
          if (!enrich.includes(sub)) errors.push(`${file}: "## 认知四联增强" missing "${sub}"`);
        }
      }
    }
    validateMedicalSafety(doc, cfg, errors);
    return;
  }

  if (kind === 'path') {
    req(['id', 'title', 'target_type', 'domains', 'status', 'updated']);
    if (data.target_type && !PATH_TARGET_TYPES.has(String(data.target_type))) {
      errors.push(`${file}: invalid target_type "${data.target_type}" (expected book|topic|project)`);
    }
    if (data.status && !PATH_STATUSES.has(String(data.status))) {
      errors.push(`${file}: invalid path status "${data.status}" (expected active|paused|completed)`);
    }
    const doms = asArray(data.domains);
    if (!doms.length) errors.push(`${file}: learning path must declare at least 1 domain`);
    for (const d of doms) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    if (['active', 'completed'].includes(String(data.status || ''))) {
      if (!hasSection(body, [/^##\s+(?:认知路径图|Learning Path)\s*$/m])) {
        errors.push(`${file}: active/completed path missing "## 认知路径图"`);
      }
    }
    if (String(data.source_mode || '') === 'title-only') {
      const cleaned = stripCodeBlocks(body);
      if (!/(?:待核对原文|参数记忆边界)/.test(cleaned)) {
        errors.push(`${file}: title-only path must include "待核对原文" or "参数记忆边界" honesty marker`);
      }
    }
    validateMedicalSafety(doc, cfg, errors);
    return;
  }

  if (kind === 'synthesis') {
    req(['id', 'title', 'domains', 'method', 'status', 'updated']);
    for (const d of asArray(data.domains)) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    validateMedicalSafety(doc, cfg, errors);
    return;
  }

  if (kind === 'decision') {
    req(['id', 'title', 'domains', 'status', 'decision_date', 'review_date', 'updated']);
    const doms = asArray(data.domains);
    if (!doms.length) errors.push(`${file}: decision must declare at least 1 domain`);
    for (const d of doms) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    const status = String(data.status || '');
    if (status && !DECISION_STATUSES.has(status)) {
      errors.push(`${file}: invalid decision status "${status}" (expected open|decided|reviewed|archived)`);
    }
    if (['open', 'decided', 'reviewed'].includes(status)) {
      const cleaned = stripCodeBlocks(body);
      if (!/(?:利益相关方|激励结构|Stakeholders)/i.test(cleaned)) {
        errors.push(`${file}: decision journal missing stakeholder/incentive analysis ("利益相关方"/"激励结构")`);
      }
      if (!/(?:事前验尸|Pre-mortem)/i.test(cleaned)) {
        errors.push(`${file}: decision journal missing pre-mortem section ("事前验尸"/"Pre-mortem")`);
      }
      if (!/(?:盲审|反方检验|Blind Audit)/i.test(cleaned)) {
        errors.push(`${file}: decision journal missing blind audit section ("盲审"/"反方检验")`);
      }
    }
    validateMedicalSafety(doc, cfg, errors);
    return;
  }

  if (kind === 'work-note') {
    req(['id', 'title', 'domains', 'status', 'updated']);
    const doms = asArray(data.domains);
    if (!doms.length) errors.push(`${file}: work-note must declare at least 1 domain`);
    for (const d of doms) {
      if (validDomains.size && !validDomains.has(d)) errors.push(`${file}: unregistered domain "${d}"`);
    }
    if (data.status && !WORK_STATUSES.has(String(data.status))) {
      errors.push(`${file}: invalid work-note status "${data.status}" (expected active|archived)`);
    }
    return;
  }

  if (kind === 'proposal') {
    req(['id', 'title', 'roi_verdict', 'entropy_cost', 'evidence_tier', 'status', 'created_at']);
    if (data.roi_verdict && !ROI_VERDICTS.has(String(data.roi_verdict))) {
      errors.push(`${file}: invalid roi_verdict "${data.roi_verdict}"`);
    }
    if (data.entropy_cost && !ENTROPY_COSTS.has(String(data.entropy_cost))) {
      errors.push(`${file}: invalid entropy_cost "${data.entropy_cost}"`);
    }
    if (data.evidence_tier && !EVIDENCE_TIERS.has(String(data.evidence_tier))) {
      errors.push(`${file}: invalid evidence_tier "${data.evidence_tier}"`);
    }
    if (data.status && !PROPOSAL_STATUSES.has(String(data.status))) {
      errors.push(`${file}: invalid proposal status "${data.status}" (expected draft|ready-for-handoff|adopted|rejected-after-spike|deferred)`);
    }
  }
}

export function scanKnowledgeRepo(rootDir, cfg) {
  const proposalsDir = String(cfg.packs?.repoRadar?.proposalsDir || 'radar').replace(/^\/+|\/+$/g, '');
  const roots = [...new Set(['meta', 'knowledge', 'radar', proposalsDir.split('/')[0]])];
  const validDomains = new Set(cfg.domains ?? []);
  const externalRes = (cfg.externalIdPatterns ?? []).map((p) => new RegExp(p));
  const errors = [];
  const warnings = [];
  const docs = [];

  for (const dir of roots) {
    for (const file of walk(dir, { rootDir }).filter((f) => f.endsWith('.md'))) {
      const fullPath = path.join(rootDir, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const { data, body, hasFrontmatter } = parseFrontmatter(raw);
      if (!hasFrontmatter || data.id === undefined || data.id === '') continue;
      const kind = classifyDoc(file, proposalsDir);
      const id = String(data.id);
      const title = String(data.title || (body.match(/^#\s+(.+)$/m) || [])[1] || id).trim();
      docs.push({ id, title, path: file, kind, data, body, bytes: Buffer.byteLength(raw, 'utf8'), wikiLinks: extractWikiLinks(body) });
    }
  }

  const nodesById = new Map();
  for (const doc of docs) {
    if (nodesById.has(doc.id)) {
      errors.push(`duplicate id "${doc.id}": ${nodesById.get(doc.id).path} and ${doc.path}`);
    } else {
      nodesById.set(doc.id, doc);
    }
    validateDoc(doc, cfg, validDomains, errors);
  }

  const resolves = (ref) => nodesById.has(ref) || externalRes.some((re) => re.test(ref));
  const edges = [];
  const refFields = [
    ['implements', 'implements'],
    ['prerequisites', 'prereq'],
    ['mental_models', 'model'],
    ['related', 'related'],
    ['extracted_concepts', 'extracted'],
    ['sources', 'source']
  ];

  for (const doc of docs) {
    for (const [field, kind] of refFields) {
      for (const ref of asArray(doc.data[field])) {
        if (!resolves(ref)) {
          errors.push(`${doc.path}: ${field} reference "${ref}" does not resolve to any document id`);
        } else {
          edges.push({ from: doc.id, to: ref, kind });
        }
      }
    }
    for (const ref of doc.wikiLinks) {
      if (!resolves(ref)) {
        errors.push(`${doc.path}: wiki-link [[${ref}]] does not resolve to any document id`);
      } else {
        edges.push({ from: doc.id, to: ref, kind: 'wikilink' });
      }
    }
  }

  const cycles = detectCycles(nodesById, edges);
  for (const c of cycles) errors.push(`prerequisite cycle detected: ${c.join(' -> ')}`);

  const degree = new Map();
  for (const doc of docs) if (doc.kind === 'concept') degree.set(doc.id, 0);
  for (const e of edges) {
    const fromKind = nodesById.get(e.from)?.kind;
    const toKind = nodesById.get(e.to)?.kind;
    if (fromKind === 'domain-map' || toKind === 'domain-map' || e.from === e.to) continue;
    if (degree.has(e.from)) degree.set(e.from, degree.get(e.from) + 1);
    if (degree.has(e.to)) degree.set(e.to, degree.get(e.to) + 1);
  }
  const orphans = [...degree.entries()].filter(([, d]) => d === 0).map(([id]) => id).sort();

  const domainCoverage = {};
  for (const d of cfg.domains ?? []) {
    domainCoverage[d] = { concepts: 0, models: 0, sources: 0, syntheses: 0, paths: 0, decisions: 0, workNotes: 0, mapPath: null };
  }
  for (const doc of docs) {
    if (doc.kind === 'domain-map' && doc.data.domain && domainCoverage[doc.data.domain]) {
      domainCoverage[doc.data.domain].mapPath = doc.path;
    }
    for (const d of asArray(doc.data.domains)) {
      if (!domainCoverage[d]) continue;
      if (doc.kind === 'concept') domainCoverage[d].concepts += 1;
      else if (doc.kind === 'model') domainCoverage[d].models += 1;
      else if (doc.kind === 'source') domainCoverage[d].sources += 1;
      else if (doc.kind === 'synthesis') domainCoverage[d].syntheses += 1;
      else if (doc.kind === 'path') domainCoverage[d].paths += 1;
      else if (doc.kind === 'decision') domainCoverage[d].decisions += 1;
      else if (doc.kind === 'work-note') domainCoverage[d].workNotes += 1;
    }
  }

  return { docs, nodesById, edges, errors, warnings, orphans, domainCoverage, cycles };
}

export function prereqClosure(graph, targetId) {
  const edges = graph.edges ?? [];
  const adj = new Map();
  for (const e of edges) {
    if (e.kind !== 'prereq') continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push(e.to);
  }
  const visited = new Set();
  const order = [];
  const dfs = (id) => {
    if (visited.has(id)) return;
    visited.add(id);
    for (const pre of adj.get(id) || []) dfs(pre);
    if (id !== targetId) order.push(id);
  };
  dfs(targetId);
  return order;
}
