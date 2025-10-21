export interface DetectOptions {
  threshold?: number; // default 0.6
  weight?: number; // bobot ML vs heuristik (default 0.5)
  modelDir?: string; // lokasi folder model
  exts?: string[]; // khusus untuk scanDir
  ignore?: string[]; // khusus untuk scanDir
}

export interface Result {
  isMinified: boolean;
  probability: number;
  reason: string;
  indicators: {
    langHint: string;
    totalChars: number;
    numLines: number;
    avgLineLength: number;
    medianLineLength: number;
    p95LineLength: number;
    maxLineLength: number;
    whitespaceRatio: number;
    newlinesPer1k: number;
    spacesPer1k: number;
    semicolonsPer1k: number;
    bracesPer1k: number;
    commentRatio: number;
    avgIdentifierLength: number;
    pctShortIdentifiers: number;
    uniqueTokenRatio: number;
  };
}

export interface ScanSummary {
  files_scanned: number;
  minified_count: number;
  normal_count: number;
  avg_probability: number;
  results: Array<Result & { file: string }>;
}
