/// <reference lib="webworker" />
// Model fitting, bootstrap ensemble and day planning run here, off the UI thread.
import { ROWS } from './data';
import { bootstrapEnsemble, runPipeline, type PipelineResult } from './model/pipeline';
import { summarise } from './model/summary';
import type { Model } from './model/types';
import { makePlan, type PlanInputs } from './planView';
import { dayVariance } from './model/dayeffect';
import { fitRateBaseline } from './model/baseline';
import { fitRidgeNB, makeDesign } from './model/ridge';
import { splitLatest } from './model/evaluate';
import { withHistory } from './model/history';

let pipe: PipelineResult | null = null;
const ensembles = new Map<string, Model[]>();
const dayVars = new Map<string, number>();

function dayVarFor(kind: 'rate' | 'ridge'): number {
  let v = dayVars.get(kind);
  if (v === undefined) {
    const { train } = splitLatest(withHistory(ROWS));
    const design = makeDesign([...new Set(train.map((r) => r.drive_id))].sort((a, b) => +a.slice(1) - +b.slice(1)));
    const lambda = ready().tuning.lambda;
    v = dayVariance(train, kind === 'rate' ? fitRateBaseline : (t) => fitRidgeNB(t, design, { lambda }));
    dayVars.set(kind, v);
  }
  return v;
}

function ready(): PipelineResult {
  pipe ??= runPipeline(ROWS);
  return pipe;
}
function ensembleFor(kind: 'rate' | 'ridge'): Model[] {
  let e = ensembles.get(kind);
  if (!e) { e = bootstrapEnsemble(ROWS, kind, ready().tuning.lambda, 40, 11); ensembles.set(kind, e); }
  return e;
}

export type WorkerIn = { type: 'report' } | { type: 'plan'; id: number; inputs: PlanInputs; forceRidge: boolean };

self.onmessage = (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'report') {
      const t0 = performance.now();
      const p = ready();
      const s = { ...summarise(p), dayVar: dayVarFor(p.verdict.pass ? 'ridge' : 'rate') };
      self.postMessage({ type: 'report', report: s, ms: performance.now() - t0 });
    } else if (msg.type === 'plan') {
      const p = ready();
      const useRidge = msg.forceRidge || p.verdict.pass;
      const t0 = performance.now();
      const kind = useRidge ? 'ridge' : 'rate';
      const plan = makePlan(ROWS, useRidge ? p.fit : p.rateModel, msg.inputs, ensembleFor(kind), dayVarFor(kind));
      self.postMessage({ type: 'plan', id: msg.id, plan, ms: performance.now() - t0 });
    }
  } catch (e) {
    self.postMessage({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
