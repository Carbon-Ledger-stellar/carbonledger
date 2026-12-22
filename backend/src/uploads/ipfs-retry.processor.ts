import { Logger } from "@nestjs/common";
import { OnWorkerEvent, Processor, WorkerHost } from "@nestjs/bullmq";
import { Job } from "bullmq";
import { IpfsUploadService } from "./ipfs-upload.service";
import { IPFS_RETRY_QUEUE, IpfsPinRetryPayload, IpfsUploadRetryPayload } from "./ipfs-retry.constants";

/**
 * Worker for the IPFS retry queue (#1693). Jobs land here after an upload or
 * pin exhausted its inline retries; BullMQ retries them with exponential
 * backoff, and once those attempts are used up an alert is raised.
 */
@Processor(IPFS_RETRY_QUEUE, { concurrency: 2 })
export class IpfsRetryProcessor extends WorkerHost {
  private readonly logger = new Logger(IpfsRetryProcessor.name);

  constructor(private readonly ipfsUploadService: IpfsUploadService) {
    super();
  }

  async process(job: Job<IpfsUploadRetryPayload | IpfsPinRetryPayload>) {
    this.logger.log(
      `Retrying IPFS ${job.name} for file ${job.data.fileRecordId} (attempt ${job.attemptsMade + 1})`,
    );
    return this.ipfsUploadService.processRetryJob(job.name, job.data);
  }

  @OnWorkerEvent("failed")
  async onFailed(job: Job<IpfsUploadRetryPayload | IpfsPinRetryPayload>, error: Error) {
    const maxAttempts = job.opts.attempts ?? 1;
    const isFinal = job.attemptsMade >= maxAttempts || error?.name === "UnrecoverableError";
    if (!isFinal) return;

    this.logger.error(
      `IPFS ${job.name} for file ${job.data.fileRecordId} failed after ${job.attemptsMade} queued attempt(s): ${error?.message}`,
    );
    await this.ipfsUploadService.handleRetryExhausted(job.name, job.data, error, job.attemptsMade);
  }
}
