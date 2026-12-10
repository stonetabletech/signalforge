/**
 * AI system review: simplification, redundancy, problems, and the most
 * cost-effective sound/picture upgrades (with South African prices, checked
 * with Google Search afterwards where the free search model is available).
 */
import { ANALYSIS_SCHEMA, adviseDesign, powerReport, projectSnapshot, validateProject, type AiAnalysis, type Project } from '@signalforge/core';
import { loadConfig } from '../config';
import type { JobContext } from '../jobs';
import { aiErrorMessage, generate, parseJson, submitLoop, type Source } from './gemini';

export interface AnalyzeInput {
  project: Project;
  focus?: string;
  budget?: number;
}


const SYSTEM = `You are a senior AV systems engineer reviewing a church's sound, video, streaming and lighting setup in South Africa for its volunteer tech team. You receive the complete documented system (every device, port and cable), the automatic rule checks, and the power budget.

Produce a practical review:
- findings: real problems and opportunities - wrong signal levels, missing or misplaced DI boxes, unbalanced long runs, ground-loop risks, adapter chains, redundant or unused gear that could be repurposed, overloaded multiplugs or daisy-chained strips, no UPS/inverter for load-shedding, single points of failure, confusing labelling. When you recommend moving something (e.g. "move the DI box from the vocal mic to the acoustic guitar"), explain *why* in plain language and give the exact rewiring steps. Reference device tags and cable numbers exactly as given.
- upgrades: the most cost-effective purchases for better sound and picture, ranked by impact per Rand. Prefer using or repurposing what they already own. Give realistic current South African prices in ZAR for the specific items you recommend (they are checked online afterwards where possible).
- rewiring_plan: optional ordered steps if a simplification is worth doing.
Be honest about uncertainty, keep the language friendly and non-technical where possible, and do not pad the list. Finish by calling submit_analysis once.`;

function validate(x: Record<string, unknown>): string | null {
  const a = x as Partial<AiAnalysis>;
  if (typeof a.summary !== 'string') return 'summary is required.';
  if (!Array.isArray(a.findings)) return 'findings must be an array.';
  if (!Array.isArray(a.upgrades)) return 'upgrades must be an array.';
  return null;
}

export async function analyzeSystem(input: AnalyzeInput, ctx: JobContext): Promise<AiAnalysis> {
  const cfg = loadConfig();
  const p = input.project;
  const issues = validateProject(p);
  const advice = adviseDesign(p);
  const power = powerReport(p);
  const context = [
    '<project_state>',
    projectSnapshot(p, 600, 1200),
    '</project_state>',
    '<rule_checks>',
    issues.length ? issues.slice(0, 150).map((i) => `- [${i.severity}] ${i.message}${i.fix ? ` Fix: ${i.fix}` : ''}`).join('\n') : '(no rule violations)',
    '</rule_checks>',
    '<rule_suggestions>',
    advice.length ? advice.slice(0, 60).map((s) => `- [${s.impact}] ${s.title}: ${s.detail}`).join('\n') : '(none)',
    '</rule_suggestions>',
    '<power>',
    `Total typical ${power.totals.typicalW} W, max ${power.totals.maxW} W, ${power.totals.amps} A typical at ${p.settings.mainsVoltage} V, heat ${power.totals.btu} BTU/h.`,
    ...power.ups.map((u) => `UPS ${u.tag}: load ${u.loadW} W of ${u.capacityW ?? '?'} W${u.runtimeMin ? `, est. runtime ${u.runtimeMin} min` : ''}`),
    '</power>',
    input.focus ? `Focus requested by the user: ${input.focus}` : '',
    input.budget ? `Budget: about ${p.settings.currency} ${input.budget}.` : '',
  ]
    .filter(Boolean)
    .join('\n');

  ctx.progress(`Reviewing ${Object.keys(p.devices).length} devices and ${Object.keys(p.cables).length} cables (${cfg.model})`);
  const { input: out, model } = await submitLoop({
    system: SYSTEM,
    contents: [{ role: 'user', parts: [{ text: context }] }],
    submit: { name: 'submit_analysis', description: 'Submit the finished system review. Call exactly once, at the end.', schema: ANALYSIS_SCHEMA as unknown as Record<string, unknown> },
    validate,
    thinking: 'high',
    signal: ctx.signal,
    onProgress: ctx.progress,
    reprompt: 'Now call submit_analysis with your complete review.',
  });
  const a = out as unknown as AiAnalysis;
  a.findings ??= [];
  a.upgrades ??= [];
  if (cfg.webSearch && a.upgrades.length) a.sources = [...(a.sources ?? []), ...(await checkPrices(a, ctx))].slice(0, 15);
  a.generatedAt = new Date().toISOString();
  ctx.progress(`Review ready (${a.findings.length} findings, ${a.upgrades.length} upgrades) - ${model}`);
  return a;
}

/** Look up current South African prices for the recommended upgrades (Google Search on the search model). */
async function checkPrices(a: AiAnalysis, ctx: JobContext): Promise<Source[]> {
  const cfg = loadConfig();
  ctx.progress(`Checking South African prices (${cfg.searchModel})`);
  const list = a.upgrades.slice(0, 10).map((u, i) => `${i + 1}. ${u.item}`).join('\n');
  try {
    const r = await generate({
      model: cfg.searchModel,
      fallback: false,
      system: 'You look up current retail prices in South Africa. Use Google Search. Prefer well-known South African retailers (e.g. Takealot, Makro, Incredible, Game, Bax Music SA, pro-audio and AV shops).',
      contents: [{ role: 'user', parts: [{ text: `Find the current South African price in Rand for each item:
${list}

Reply with JSON only, in this form: {"prices":[{"n":1,"price_zar":1234,"retailer":"name","url":"https://..."}]}. Use 0 when you find no South African price.` }] }],
      search: true,
      maxOutputTokens: 4096,
      signal: ctx.signal,
      onProgress: ctx.progress,
    });
    if (!r.queries.length && !r.sources.length) {
      ctx.progress('Prices are estimates (Google Search was not available)');
      return [];
    }
    const prices = (parseJson(r.text)?.prices ?? []) as { n?: number; price_zar?: number; retailer?: string; url?: string }[];
    let updated = 0;
    for (const pr of prices) {
      const u = a.upgrades[(pr.n ?? 0) - 1];
      if (!u || typeof pr.price_zar !== 'number' || !(pr.price_zar > 0)) continue;
      u.estimated_cost = Math.round(pr.price_zar);
      u.currency = 'ZAR';
      if (pr.retailer) u.where_to_buy = pr.retailer;
      updated++;
    }
    ctx.progress(`Checked ${updated} of ${a.upgrades.length} prices online`);
    const fromJson = prices.filter((pr) => typeof pr.url === 'string' && /^https?:\/\//.test(pr.url)).map((pr) => ({ url: pr.url!, title: pr.retailer }));
    return [...fromJson, ...r.sources].slice(0, 12);
  } catch (e) {
    if (ctx.signal.aborted) throw e;
    ctx.progress(`Price check skipped (${aiErrorMessage(e).message})`);
    return [];
  }
}
