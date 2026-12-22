import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Job, Queue } from "bullmq";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CreditsService } from "../credits/credits.service";
import { MintCreditsDto } from "../credits/credits.dto";
import { parseCsvRecords } from "./csv.util";
import {
  CREDIT_CSV_IMPORT_JOB,
  CREDIT_IMPORT_COLUMNS,
  CreditImportJobData,
  IMPORTS_QUEUE,
  ImportProgress,
  ImportRowError,
  ImportState,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  MAX_REPORTED_ERRORS,
  PROGRESS_EVERY_ROWS,
} from "./imports.constants";

export interface ImportStatus {
  jobId: string;
  state: ImportState;
  progress: ImportProgress;
  fileName?: string;
  createdAt: string;
  finishedAt?: string;
  failedReason?: string;
}

/**
 * Background CSV credit import (#1691). The upload request only validates the
 * header and row count, enqueues a job and returns 202; a worker then mints
 * each row and reports progress that clients poll or stream over SSE.
 */
@Injectable()
export class ImportsService {
  constructor(
    @InjectQueue(IMPORTS_QUEUE) private readonly queue: Queue<CreditImportJobData>,
    private readonly creditsService: CreditsService,
  ) {}

  async createCreditImport(file: { buffer: Buffer; originalname?: string; size?: number } | undefined, actor: string) {
    if (!file?.buffer?.length) {
      throw new BadRequestException("A non-empty CSV file is required in the 'file' field");
    }
    if (file.buffer.length > MAX_IMPORT_FILE_BYTES) {
      throw new BadRequestException(`CSV exceeds the ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} MB limit`);
    }

    const csv = file.buffer.toString("utf8");
    let headers: string[];
    let records: Record<string, string>[];
    try {
      ({ headers, records } = parseCsvRecords(csv));
    } catch (error: any) {
      throw new BadRequestException(error.message);
    }

    const missing = CREDIT_IMPORT_COLUMNS.filter((c) => !headers.includes(c));
    if (missing.length > 0) {
      throw new BadRequestException(`CSV is missing required column(s): ${missing.join(", ")}`);
    }
    if (records.length === 0) {
      throw new BadRequestException("CSV contains no data rows");
    }
    if (records.length > MAX_IMPORT_ROWS) {
      throw new BadRequestException(`CSV has ${records.length} rows; the limit is ${MAX_IMPORT_ROWS}`);
    }

    const job = await this.queue.add(
      CREDIT_CSV_IMPORT_JOB,
      { csv, totalRows: records.length, actor, fileName: file.originalname },
      {
        // Re-running a half-finished import would just report "already exists"
        // for rows that were minted, so a single attempt keeps counts honest.
        attempts: 1,
        removeOnComplete: { age: 7 * 24 * 3600 },
        removeOnFail: { age: 7 * 24 * 3600 },
      },
    );
    await job.updateProgress(this.emptyProgress(records.length));

    const jobId = String(job.id);
    return {
      jobId,
      state: "queued" as ImportState,
      totalRows: records.length,
      statusUrl: `/imports/${jobId}`,
      eventsUrl: `/imports/${jobId}/events`,
    };
  }

  async getStatus(jobId: string): Promise<ImportStatus> {
    const job = await this.queue.getJob(jobId);
    if (!job || job.name !== CREDIT_CSV_IMPORT_JOB) {
      throw new NotFoundException(`Import job ${jobId} not found`);
    }
    return this.toStatus(job);
  }

  /** Worker entry point: mint every row, reporting progress as it goes. */
  async processImport(
    job: Pick<Job<CreditImportJobData>, "data" | "updateProgress">,
  ): Promise<ImportProgress> {
    const { csv, actor } = job.data;
    const { records } = parseCsvRecords(csv);
    const progress = this.emptyProgress(records.length);

    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      try {
        const dto = plainToInstance(MintCreditsDto, record);
        const violations = await validate(dto);
        if (violations.length > 0) {
          throw new Error(
            violations
              .flatMap((v) => Object.values(v.constraints ?? { [v.property]: "invalid" }))
              .join("; "),
          );
        }
        await this.creditsService.mintCredits(dto, actor);
        progress.succeededRows++;
      } catch (error: any) {
        progress.failedRows++;
        this.recordError(progress, {
          row: i + 1,
          batchId: record.batchId || undefined,
          error: error?.response?.message ?? error?.message ?? String(error),
        });
      }

      progress.processedRows = i + 1;
      progress.percent = Math.floor((progress.processedRows / progress.totalRows) * 100);
      if (progress.processedRows % PROGRESS_EVERY_ROWS === 0 || progress.processedRows === records.length) {
        await job.updateProgress({ ...progress });
      }
    }

    return progress;
  }

  private recordError(progress: ImportProgress, error: ImportRowError) {
    if (progress.errors.length < MAX_REPORTED_ERRORS) {
      progress.errors.push({
        ...error,
        error: Array.isArray(error.error) ? error.error.join("; ") : String(error.error),
      });
    }
  }

  private emptyProgress(totalRows: number): ImportProgress {
    return { percent: 0, totalRows, processedRows: 0, succeededRows: 0, failedRows: 0, errors: [] };
  }

  private async toStatus(job: Job<CreditImportJobData>): Promise<ImportStatus> {
    const raw = await job.getState();
    const state: ImportState =
      raw === "completed" ? "completed" : raw === "failed" ? "failed" : raw === "active" ? "processing" : "queued";

    const progress: ImportProgress =
      state === "completed" && job.returnvalue
        ? (job.returnvalue as ImportProgress)
        : typeof job.progress === "object" && job.progress !== null
          ? (job.progress as unknown as ImportProgress)
          : this.emptyProgress(job.data.totalRows);

    return {
      jobId: String(job.id),
      state,
      progress,
      fileName: job.data.fileName,
      createdAt: new Date(job.timestamp).toISOString(),
      finishedAt: job.finishedOn ? new Date(job.finishedOn).toISOString() : undefined,
      failedReason: state === "failed" ? job.failedReason : undefined,
    };
  }
}
