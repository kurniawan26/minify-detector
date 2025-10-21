import { safeDiv, percentile } from './utils';

// A minimal set of JavaScript reserved words to exclude from identifier statistics.
// This set does not need to be exhaustive; the goal is to filter out obvious
// language keywords when computing identifier metrics.
const JS_KEYWORDS = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete',
  'do', 'else', 'export', 'extends', 'finally', 'for', 'function', 'if', 'import', 'in',
  'instanceof', 'new', 'return', 'super', 'switch', 'throw', 'try', 'typeof', 'var', 'void',
  'while', 'with', 'yield', 'let', 'await', 'enum', 'implements', 'interface', 'package',
  'private', 'protected', 'public', 'static'
]);

/**
 * Detect a simple language hint based on the file extension.
 * Supports JavaScript/TypeScript, CSS and HTML.  Returns `'unknown'`
 * if the extension cannot be determined.
 *
 * @param {string} filename
 * @returns {'js'|'css'|'html'|'unknown'}
 */
export function detectLanguageHint(filename: string = ''): 'js' | 'css' | 'html' | 'unknown' {
  const lower = (filename || '').toLowerCase();
  if (/[.](ts|tsx|js|mjs|cjs)$/.test(lower)) return 'js';
  if (lower.endsWith('.css')) return 'css';
  if (/[.]html?$/.test(lower)) return 'html';
  return 'unknown';
}

/**
 * Compute a set of features and statistics from the source code string.
 * These include line length metrics, whitespace ratios, basic punctuation
 * frequencies and identifier statistics.
 *
 * @param {string} src Source code text
 * @param {'js'|'css'|'html'|'unknown'} langHint Optional hint of the language
 * @returns {{ stats: Record<string,number|string>, vector: number[] }}
 */
export function computeFeatures(
  src: string,
  langHint: 'js' | 'css' | 'html' | 'unknown' = 'unknown'
) {
  const totalChars = src.length;
  const lines = src.split(/\r?\n/);
  const numLines = lines.length;
  const lineLengths = lines.map((l) => l.length);
  const avgLineLength = safeDiv(
    lineLengths.reduce((a, b) => a + b, 0),
    Math.max(1, numLines)
  );
  const medLineLength = percentile(lineLengths, 50);
  const p95LineLength = percentile(lineLengths, 95);
  const maxLineLength = Math.max(0, ...lineLengths);

  const whitespaceCount = (src.match(/[\s]/g) || []).length;
  const spaceCount = (src.match(/[ \t]/g) || []).length;
  const newlineCount = (src.match(/[\n]/g) || []).length;
  const semicolons = (src.match(/;/g) || []).length;
  const braces = (src.match(/[{}]/g) || []).length;

  // Comment detection: count both line comments and block comments.
  const lineCommentMatches = src.match(/(^|\n)\s*\/\/.*(?=\n|$)/g) || [];
  const lineComments = lineCommentMatches.length;
  const blockMatches = src.match(/\/\*[\s\S]*?\*\//g) || [];
  const blockComments = blockMatches.length;
  const commentChars =
    blockMatches.reduce((acc, m) => acc + m.length, 0) +
    lineCommentMatches.reduce((acc, m) => acc + m.length, 0);
  const commentRatio = safeDiv(commentChars, totalChars);

  // Identifier detection: match unicode aware identifiers.
  const idMatches = src.match(/\b[\p{L}_$][\p{L}\p{N}_$]*\b/gu) || [];
  // Filter out keywords for JS; other languages simply accept all identifiers.
  const identifiers =
    langHint === 'js'
      ? idMatches.filter((id) => !JS_KEYWORDS.has(id))
      : idMatches;
  const uniqueIdentifiers = new Set(identifiers);
  const avgIdLen =
    identifiers.length > 0
      ? identifiers.reduce((a, s) => a + s.length, 0) / identifiers.length
      : 0;
  const pctShortIds =
    identifiers.length > 0
      ? identifiers.filter((s) => s.length <= 2).length / identifiers.length
      : 0;
  const uniqueTokenRatio = safeDiv(
    uniqueIdentifiers.size,
    Math.max(1, identifiers.length)
  );
  const whitespaceRatio = safeDiv(whitespaceCount, totalChars);
  const spacesPer1k = safeDiv(spaceCount, totalChars) * 1000;
  const newlinesPer1k = safeDiv(newlineCount, totalChars) * 1000;
  const semicolonsPer1k = safeDiv(semicolons, totalChars) * 1000;
  const bracesPer1k = safeDiv(braces, totalChars) * 1000;

  // Build the ordered feature vector used by the ML model.
  const vector = [
    avgLineLength,
    p95LineLength,
    maxLineLength,
    whitespaceRatio,
    spacesPer1k,
    newlinesPer1k,
    semicolonsPer1k,
    bracesPer1k,
    commentRatio,
    avgIdLen,
    pctShortIds,
    uniqueTokenRatio
  ];

  return {
    stats: {
      totalChars,
      numLines,
      avgLineLength,
      medLineLength,
      p95LineLength,
      maxLineLength,
      whitespaceRatio,
      spacesPer1k,
      newlinesPer1k,
      semicolonsPer1k,
      bracesPer1k,
      commentRatio,
      avgIdLen,
      pctShortIds,
      uniqueTokenRatio,
      langHint,
      lineComments,
      blockComments
    },
    vector
  };
}

/**
 * Standardize a feature vector given mean and standard deviation arrays.
 *
 * @param {number[]} vec
 * @param {number[]} mean
 * @param {number[]} std
 * @returns {number[]}
 */
export function normalize(vec: number[], mean: number[], std: number[]) {
  return vec.map((v, i) => (std[i] ? (v - mean[i]) / std[i] : 0));
}