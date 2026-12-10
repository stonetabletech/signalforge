import { useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Info, Lightbulb, Loader2, Sparkles, XCircle } from 'lucide-react';
import { RULE_NAMES, adviseDesign, resolveDevice, validateProject, type Issue } from '@signalforge/core';
import { useStore } from '../store';
import { ExportMenu } from '../components/ui';
import { SEVERITY_COLOR } from '../lib/colors';
import { safeHref } from '../lib/download';
import { analysisTables, issuesTable, suggestionsTable } from './ReportsView';

export function AdvisorView() {
  const project = useStore((s) => s.project)!;
  const analysis = useStore((s) => s.analysis);
  const jobId = useStore((s) => s.analysisJobId);
  const job = useStore((s) => (jobId ? s.jobs[jobId] : undefined));
  const { focusDevices, select, runAnalysis, toast } = useStore.getState();
  const issues = useMemo(() => validateProject(project), [project]);
  const suggestions = useMemo(() => adviseDesign(project), [project]);
  const [sev, setSev] = useState<'all' | Issue['severity']>('all');
  const [focus, setFocus] = useState('');
  const [budget, setBudget] = useState('');
  const running = job && (job.status === 'queued' || job.status === 'running');

  const goto = (i: { deviceIds?: string[]; cableIds?: string[] }) => {
    if (i.cableIds?.length) select({ cables: i.cableIds });
    else if (i.deviceIds?.length) focusDevices(i.deviceIds);
  };
  const shown = issues.filter((i) => sev === 'all' || i.severity === sev);

  return (
    <div className="page advisor">
      <div className="page-head">
        <h2>Advisor</h2>
        <span className="grow" />
        <ExportMenu tables={() => [issuesTable(project), suggestionsTable(project), ...(analysis ? analysisTables(analysis) : [])]} name="advisor" formats={['pdf', 'docx', 'xlsx']} />
      </div>
      <div className="advisor-cols">
        <section>
          <h3>
            <AlertTriangle size={16} /> Live checks ({issues.length})
          </h3>
          <div className="seg small">
            {(['all', 'error', 'warning', 'info'] as const).map((s) => (
              <button key={s} className={sev === s ? 'on' : ''} onClick={() => setSev(s)}>
                {s} ({s === 'all' ? issues.length : issues.filter((i) => i.severity === s).length})
              </button>
            ))}
          </div>
          <ul className="issue-list">
            {shown.slice(0, 300).map((i) => (
              <li key={i.id} style={{ borderLeftColor: SEVERITY_COLOR[i.severity] }} className="clickable" onClick={() => goto(i)}>
                <span className="muted tiny">{RULE_NAMES[i.rule] ?? i.rule}</span>
                <div>{i.message}</div>
                {i.fix && <div className="muted small">Fix: {i.fix}</div>}
              </li>
            ))}
            {!shown.length && <li className="muted">No problems found.</li>}
          </ul>
        </section>

        <section>
          <h3>
            <Lightbulb size={16} /> Suggestions ({suggestions.length})
          </h3>
          <ul className="sugg-list">
            {suggestions.map((s) => (
              <li key={s.id} className={`imp-${s.impact} clickable`} onClick={() => goto(s)}>
                <div className="strong">{s.title}</div>
                <div className="small">{s.detail}</div>
                <span className="pill">{s.impact} impact</span> <span className="pill">{s.kind}</span>
              </li>
            ))}
            {!suggestions.length && <li className="muted">Nothing to suggest yet - add and connect more equipment.</li>}
          </ul>
        </section>

        <section>
          <h3>
            <Sparkles size={16} /> AI system review
          </h3>
          <p className="small">Gemini looks at the whole system - every device, cable and power feed - and suggests how to simplify, remove redundancy, fix problems and which upgrades give the most improvement in sound and picture per Rand (with South African prices).</p>
          <div className="row">
            <input className="grow" placeholder="Focus (optional): e.g. livestream audio, vocal clarity" value={focus} onChange={(e) => setFocus(e.target.value)} />
            <input className="w80" placeholder="Budget R" value={budget} onChange={(e) => setBudget(e.target.value)} />
            <button
              className="primary"
              disabled={!!running || !Object.keys(project.devices).length}
              onClick={() => void runAnalysis(focus || undefined, parseFloat(budget) || undefined).catch((e) => toast((e as Error).message, 'error'))}
            >
              {running ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} {analysis ? 'Run again' : 'Run review'}
            </button>
          </div>
          {running && (
            <div className="progress-lines">
              {job!.progress.slice(-6).map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          )}
          {job?.status === 'failed' && (
            <div className="callout error">
              <XCircle size={14} /> {job.error}
            </div>
          )}
          {analysis && (
            <div className="analysis">
              <p className="summary">{analysis.summary}</p>
              <p className="muted tiny">Generated {analysis.generatedAt?.slice(0, 16).replace('T', ' ')}</p>
              <h4>Findings</h4>
              {analysis.findings.map((f, i) => (
                <div
                  key={i}
                  className={`finding sev-${f.severity.replace(/\W/g, '')}`}
                  onClick={() => {
                    const ids = (f.device_tags ?? []).map((t) => resolveDevice(project, t)?.id).filter(Boolean) as string[];
                    if (ids.length) focusDevices(ids);
                  }}
                >
                  <div className="row">
                    <b className="grow">{f.title}</b>
                    <span className="pill">{f.severity}</span>
                    <span className="pill">{f.category}</span>
                  </div>
                  <div className="small">{f.explanation}</div>
                  <div className="small rec">
                    <Info size={12} /> {f.recommendation}
                  </div>
                </div>
              ))}
              <h4>Best-value upgrades</h4>
              <table className="grid">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Upgrade</th>
                    <th className="r">Cost</th>
                    <th>Impact</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.upgrades.map((u) => (
                    <tr key={u.rank} title={`${u.why}${u.where_to_buy ? '\nWhere: ' + u.where_to_buy : ''}${u.replaces_or_frees ? '\nFrees: ' + u.replaces_or_frees : ''}`}>
                      <td>{u.rank}</td>
                      <td>
                        <b>{u.title}</b>
                        <div className="small">{u.item}</div>
                        <div className="muted small">{u.why}</div>
                      </td>
                      <td className="r nowrap">{u.estimated_cost ? `${u.currency ?? ''} ${u.estimated_cost.toLocaleString()}` : '-'}</td>
                      <td>{u.impact}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {analysis.rewiring_plan?.length ? (
                <>
                  <h4>Rewiring plan</h4>
                  <ol className="small">
                    {analysis.rewiring_plan.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </>
              ) : null}
              {analysis.sources?.length ? (
                <details>
                  <summary className="muted small">Sources ({analysis.sources.length})</summary>
                  <ul className="sources">
                    {analysis.sources.map((s) => (
                      <li key={s.url}>
                        <a href={safeHref(s.url)} target="_blank" rel="noreferrer">
                          {s.title || s.url} <ExternalLink size={10} />
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
