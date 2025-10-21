/* eslint-disable camelcase */
import fs from 'fs';
import path from 'node:path';
import { detectLanguageHint, computeFeatures } from './features';
import { DetectOptions, Result, ScanSummary } from './types';

// --- util kecil untuk clamp ---
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

type HeuristicMode = 'normal' | 'strict' | 'aggressive';

function heuristicScore(stats: any, mode: HeuristicMode = 'normal'): number {
  const {
    avgLineLength,
    p95LineLength,
    newlinesPer1k,
    spacesPer1k,
    commentRatio,
    avgIdLen,
    pctShortIds,
    uniqueTokenRatio,
    langHint,
  } = stats;

  // bobot dasar (mode normal)
  let wLineAvg = 0.1;
  let wLineP95 = 0.2;
  let wNewlines = 0.2;
  let wSpaces = 0.1;
  let wComments = 0.2; // dinaikkan dari 0.1 → 0.2
  let wUniqTok = 0.07;
  let wAvgId = 0.18; // dinaikkan
  let wPctShort = 0.18; // dinaikkan

  // tuning per mode
  if (mode === 'strict') {
    wComments = 0.25;
    wAvgId = 0.25;
    wPctShort = 0.25;
    wLineAvg = 0.08;
    wLineP95 = 0.15;
  } else if (mode === 'aggressive') {
    wComments = 0.3;
    wAvgId = 0.3;
    wPctShort = 0.3;
    wUniqTok = 0.1;
    wLineAvg = 0.05;
    wLineP95 = 0.1;
  }

  let s = 0;
  // panjang baris (indikator lemah di minify "ringan")
  s += Math.tanh((avgLineLength - 120) / 80) * wLineAvg;
  s += Math.tanh((p95LineLength - 500) / 300) * wLineP95;

  // whitespace
  s += Math.tanh((5 - newlinesPer1k) / 3) * wNewlines;
  s += Math.tanh((2 - spacesPer1k) / 1.5) * wSpaces;

  // komentar minim → sinyal kuat
  // threshold diperketat: < 1% (0.01)
  s += Math.tanh((0.01 - commentRatio) / 0.005) * wComments;

  if (langHint === 'js' || langHint === 'unknown') {
    // sedikit token unik → reuse nama pendek
    s += Math.tanh((0.4 - uniqueTokenRatio) / 0.2) * wUniqTok;
    // rata-rata panjang identifier rendah
    s += Math.tanh((2.5 - avgIdLen) / 1.0) * wAvgId;
    // proporsi identifier sangat pendek tinggi
    s += Math.tanh((pctShortIds - 0.3) / 0.1) * wPctShort;
  }

  return clamp01((s + 1) / 2);
}

function buildReasons(stats: any): string {
  const reasons: string[] = [];
  if (stats.avgLineLength > 200) reasons.push('average line length is very high');
  if (stats.p95LineLength > 1000) reasons.push('95th percentile line length > 1000');
  if (stats.newlinesPer1k < 3) reasons.push('very few line breaks per 1k chars');
  if (stats.spacesPer1k < 5) reasons.push('very few spaces per 1k chars');
  if (stats.commentRatio < 0.005) reasons.push('almost no comments detected');
  if (stats.avgIdLen < 3 || stats.pctShortIds > 0.5) reasons.push('identifiers look shortened');
  if (stats.uniqueTokenRatio < 0.45) reasons.push('low unique identifier ratio');
  return reasons.slice(0, 4).join(', ') || 'mixed signals';
}

function defaultThreshold(mode: HeuristicMode): number {
  // bila mode makin agresif, threshold bisa sedikit diturunkan
  if (mode === 'aggressive') return 0.5;
  if (mode === 'strict') return 0.55;
  return 0.6;
}

export async function detectText(
  code: string,
  opts: DetectOptions & { mode?: HeuristicMode } = {},
): Promise<Result> {
  const mode: HeuristicMode = opts.mode ?? 'strict'; // default ke 'strict' sesuai kebutuhanmu
  const threshold = opts.threshold ?? defaultThreshold(mode);

  const langHint = detectLanguageHint('');
  const { stats } = computeFeatures(code, langHint);
  const heurProb = heuristicScore(stats, mode);

  return {
    isMinified: heurProb >= threshold,
    probability: +heurProb.toFixed(3),
    reason: buildReasons(stats),
    indicators: {
      langHint: stats.langHint,
      totalChars: stats.totalChars,
      numLines: stats.numLines,
      avgLineLength: stats.avgLineLength,
      medianLineLength: stats.medLineLength,
      p95LineLength: stats.p95LineLength,
      maxLineLength: stats.maxLineLength,
      whitespaceRatio: stats.whitespaceRatio,
      newlinesPer1k: stats.newlinesPer1k,
      spacesPer1k: stats.spacesPer1k,
      semicolonsPer1k: stats.semicolonsPer1k,
      bracesPer1k: stats.bracesPer1k,
      commentRatio: stats.commentRatio,
      avgIdentifierLength: stats.avgIdLen,
      pctShortIdentifiers: stats.pctShortIds,
      uniqueTokenRatio: stats.uniqueTokenRatio,
    },
  };
}

export async function detectFile(
  filePath: string,
  opts: DetectOptions & { mode?: HeuristicMode } = {},
): Promise<Result> {
  const code = fs.readFileSync(filePath, 'utf8');
  return detectText(code, opts);
}

export async function scanDir(
  dir: string,
  opts: DetectOptions & { mode?: HeuristicMode } = {},
): Promise<ScanSummary> {
  const {
    exts = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.html'],
    ignore = ['node_modules', '.git', 'dist', 'build'],
  } = opts;

  const mode: HeuristicMode = opts.mode ?? 'strict';
  const threshold = opts.threshold ?? defaultThreshold(mode);

  const extsSet = new Set(exts.map((e) => e.toLowerCase()));
  const ignoreSet = new Set(ignore);

  function walk(start: string): string[] {
    const stack = [start],
      files: string[] = [];
    while (stack.length) {
      const cur = stack.pop()!;
      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(cur, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const ent of entries) {
        if (ignoreSet.has(ent.name)) continue;
        const p = path.join(cur, ent.name);
        if (ent.isDirectory()) stack.push(p);
        else if (extsSet.has(path.extname(ent.name).toLowerCase())) files.push(p);
      }
    }
    return files;
  }

  const files = walk(dir);
  const results: Array<Result & { file: string }> = [];
  let minifiedCount = 0,
    sumProb = 0;

  for (const f of files) {
    const r = await detectFile(f, { mode, threshold });
    results.push({ file: f, ...r });
    if (r.isMinified) minifiedCount++;
    sumProb += r.probability;
  }

  return {
    files_scanned: results.length,
    minified_count: minifiedCount,
    normal_count: results.length - minifiedCount,
    avg_probability: results.length ? +(sumProb / results.length).toFixed(3) : 0,
    results,
  };
}
