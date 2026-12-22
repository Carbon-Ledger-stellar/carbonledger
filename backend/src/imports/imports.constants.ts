/** BullMQ queue for background CSV credit imports (#1691). */
export const IMPORTS_QUEUE = "carbonledger-imports";
export const CREDIT_CSV_IMPORT_JOB = "credit_csv_import";

/** Columns every credit import CSV must have (MintCreditsDto fields). */
export const CREDIT_IMPORT_COLUMNS = [
  "batchId",
  "projectId",
  "vintageYear",
  "amount",
  "serialStart",
  "serialEnd",
  "metadataCid",
] as const;

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 50_000;
/** Persist progress to Redis at most once per this many rows. */
export const PROGRESS_EVERY_ROWS = 25;
/** Row errors kept on the job (the counts always cover every row). */
export const MAX_REPORTED_ERRORS = 100;

export interface CreditImportJobData {
  csv: string;
  totalRows: number;
  actor: string;
  fileName?: string;
}

export interface ImportRowError {
  /** 1-based data row number (the header is row 0). */
  row: number;
  batchId?: string;
  error: string;
}

export interface ImportProgress {
  percent: number;
  totalRows: number;
  processedRows: number;
  succeededRows: number;
  failedRows: number;
  errors: ImportRowError[];
}

export type ImportState = "queued" | "processing" | "completed" | "failed";
