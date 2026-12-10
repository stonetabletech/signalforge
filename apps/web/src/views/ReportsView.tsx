import { useMemo, useState } from 'react';
import {
  RULE_NAMES, adviseDesign, allPatchSheets, bomReport, cableInventory, cableSchedule, cutList, inventoryReport, powerTable, runSheet, validateProject,
  type AiAnalysis, type Project, type ReportTable,
} from '@signalforge/core';
import { useStore } from '../store';
import { ExportMenu, ReportGrid } from '../components/ui';

export function issuesTable(project: Project): ReportTable {
  const issues = validateProject(project);
  return {
    id: 'issues',
    title: 'Design checks',
    subtitle: `${issues.filter((i) => i.severity === 'error').length} errors, ${issues.filter((i) => i.severity === 'warning').length} warnings`,
    columns: [
      { key: 'severity', label: 'Severity', width: 8 },
      { key: 'rule', label: 'Check', width: 16 },
      { key: 'message', label: 'Problem', width: 50 },
      { key: 'fix', label: 'How to fix', width: 40 },
    ],
    rows: issues.map((i) => ({ severity: i.severity, rule: RULE_NAMES[i.rule] ?? i.rule, message: i.message, fix: i.fix ?? '' })),
    groupBy: 'severity',
  };
}

export function suggestionsTable(project: Project): ReportTable {
  return {
    id: 'suggestions',
    title: 'Improvement suggestions (rule-based)',
    columns: [
      { key: 'impact', label: 'Impact', width: 8 },
      { key: 'title', label: 'Suggestion', width: 36 },
      { key: 'detail', label: 'Why / how', width: 70 },
    ],
    rows: adviseDesign(project).map((s) => ({ impact: s.impact, title: s.title, detail: s.detail })),
  };
}

export function analysisTables(a: AiAnalysis): ReportTable[] {
  return [
    {
      id: 'ai-findings',
      title: 'AI system review - findings',
      subtitle: a.summary,
      columns: [
        { key: 'severity', label: 'Priority', width: 10 },
        { key: 'category', label: 'Area', width: 10 },
        { key: 'title', label: 'Finding', width: 26 },
        { key: 'explanation', label: 'Why it matters', width: 44 },
        { key: 'recommendation', label: 'What to do', width: 44 },
      ],
      rows: a.findings.map((f) => ({ ...f, device_tags: undefined, cable_ids: undefined })),
    },
    {
      id: 'ai-upgrades',
      title: 'AI system review - most cost-effective upgrades',
      columns: [
        { key: 'rank', label: '#', width: 4, align: 'right' },
        { key: 'title', label: 'Upgrade', width: 24 },
        { key: 'item', label: 'Item', width: 22 },
        { key: 'cost', label: 'Est. cost', width: 10, align: 'right' },
        { key: 'impact', label: 'Impact', width: 8 },
        { key: 'why', label: 'Why', width: 44 },
        { key: 'where_to_buy', label: 'Where', width: 16 },
      ],
      rows: a.upgrades.map((u) => ({ ...u, cost: u.estimated_cost ? `${u.currency ?? ''} ${u.estimated_cost}` : '' })),
    },
  ];
}

const REPORTS: { id: string; name: string; build: (p: Project, a: AiAnalysis | null) => ReportTable[] }[] = [
  {
    id: 'pack',
    name: 'Full installation pack',
    build: (p, a) => [inventoryReport(p), bomReport(p, 'zone'), cableSchedule(p), runSheet(p), cutList(p), cableInventory(p), powerTable(p), issuesTable(p), suggestionsTable(p), ...(a ? analysisTables(a) : []), ...allPatchSheets(p)],
  },
  { id: 'bom', name: 'Bill of materials', build: (p) => [bomReport(p, 'model')] },
  { id: 'inventory', name: 'Equipment inventory (serials)', build: (p) => [inventoryReport(p)] },
  { id: 'cables', name: 'Cable schedule', build: (p) => [cableSchedule(p)] },
  { id: 'runsheet', name: 'Cable run sheet', build: (p) => [runSheet(p)] },
  { id: 'cutlist', name: 'Cable cut list', build: (p) => [cutList(p)] },
  { id: 'stock', name: 'Cable inventory', build: (p) => [cableInventory(p)] },
  { id: 'patch', name: 'Patch sheets (every device)', build: (p) => allPatchSheets(p) },
  { id: 'power', name: 'Power, heat & weight', build: (p) => [powerTable(p)] },
  { id: 'issues', name: 'Design checks', build: (p) => [issuesTable(p)] },
  { id: 'suggest', name: 'Improvement suggestions', build: (p) => [suggestionsTable(p)] },
  { id: 'ai', name: 'AI system review', build: (_p, a) => (a ? analysisTables(a) : []) },
];

export function ReportsView() {
  const project = useStore((s) => s.project)!;
  const analysis = useStore((s) => s.analysis);
  const [id, setId] = useState('pack');
  const rep = REPORTS.find((r) => r.id === id)!;
  const tables = useMemo(() => rep.build(project, analysis), [rep, project, analysis]);
  return (
    <div className="page reports-page">
      <div className="report-list">
        <h3>Documents</h3>
        {REPORTS.map((r) => (
          <button key={r.id} className={`report-item${r.id === id ? ' on' : ''}`} onClick={() => setId(r.id)}>
            {r.name}
          </button>
        ))}
        <p className="muted small">Everything is generated from the one project model, so every document always agrees with the drawing.</p>
      </div>
      <div className="report-preview">
        <div className="page-head">
          <h2>{rep.name}</h2>
          <span className="grow" />
          <ExportMenu tables={() => rep.build(useStore.getState().project!, useStore.getState().analysis)} name={rep.name} formats={['pdf', 'docx', 'xlsx', 'csv', 'tsv']} />
        </div>
        <p className="muted small">Google Docs: export Word and open it in Google Drive. Google Sheets: "Copy for Google Sheets" then paste, or export Excel and import it.</p>
        {!tables.length && <p className="muted">Nothing to show yet{id === 'ai' ? ' - run the AI review on the Advisor tab.' : '.'}</p>}
        {tables.slice(0, 40).map((t) => (
          <div key={t.id} className="report-block">
            <h3>{t.title}</h3>
            {t.subtitle && <p className="muted small">{t.subtitle}</p>}
            <ReportGrid table={t} maxRows={300} />
          </div>
        ))}
        {tables.length > 40 && <p className="muted">…and {tables.length - 40} more sections in the export.</p>}
      </div>
    </div>
  );
}
