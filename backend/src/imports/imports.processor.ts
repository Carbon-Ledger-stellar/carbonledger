import { Logger } from "@nestjs/common";
import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { ImportsService } from "./imports.service";
import { CreditImportJobData, IMPORTS_QUEUE } from "./imports.constants";

@Processor(IMPORTS_QUEUE, { concurrency: 1 })
export class ImportsProcessor extends WorkerHost {
  private readonly logger = new Logger(ImportsProcessor.name);

  constructor(private readonly importsService: ImportsService) {
    super();
  }

  async process(job: Job<CreditImportJobData>) {
    this.logger.log(`Starting credit import ${job.id} (${job.data.totalRows} rows)`);
    return this.importsService.processImport(job);
  }

  @OnWorkerEvent("completed")
  onCompleted(job: Job<CreditImportJobData>) {
    const r = job.returnvalue ?? {};
    this.logger.log(
      `Credit import ${job.id} completed: ${r.succeededRows ?? "?"} succeeded, ${r.failedRows ?? "?"} failed`,
    );
  }

  @OnWorkerEvent("failed")
  onFailed(job: Job<CreditImportJobData> | undefined, error: Error) {
    this.logger.error(`Credit import ${job?.id} failed: ${error?.message}`);
  }
}
