import { Injectable, Optional } from "@nestjs/common";
import { InjectQueue } from "@nestjs/bullmq";
import { Queue, UnrecoverableError } from "bullmq";
import { PrismaService } from "../prisma.service";
import { LoggerService } from "../logger/logger.service";
import { AlertingService } from "../logger/alerting.service";
import axios from "axios";
import FormData from "form-data";
import { sanitizeUserText } from "../common/sanitization.util";
import {
  IpfsRetryExhaustedError,
  IpfsRetryOptions,
  isRetryableIpfsError,
  withIpfsRetry,
} from "./ipfs-retry.util";
import {
  IPFS_RETRY_JOB_OPTIONS,
  IPFS_RETRY_QUEUE,
  IpfsPinRetryPayload,
  IpfsRetryJob,
  IpfsUploadRetryPayload,
} from "./ipfs-retry.constants";

interface PinataConfig {
  url: string;
  apiKey: string;
  secretKey: string;
}

@Injectable()
export class IpfsUploadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: LoggerService,
    @Optional() @InjectQueue(IPFS_RETRY_QUEUE) private readonly retryQueue?: Queue,
    @Optional() private readonly alerting?: AlertingService,
  ) {}

  /** Inline retry policy (#1693): 5 attempts, exponential backoff capped at 60 s. */
  private retryOptions(label: string, fileRecordId: string): IpfsRetryOptions {
    const num = (v: string | undefined) => (v !== undefined && v !== "" ? Number(v) : undefined);
    return {
      attempts: num(process.env.IPFS_RETRY_ATTEMPTS),
      baseDelayMs: num(process.env.IPFS_RETRY_BASE_DELAY_MS),
      maxDelayMs: num(process.env.IPFS_RETRY_MAX_DELAY_MS),
      onRetry: (error: any, attempt, delayMs) =>
        this.logger.warn(`IPFS ${label} attempt ${attempt} failed; retrying in ${delayMs}ms`, {
          fileId: fileRecordId,
          status: error?.response?.status,
          error: error?.message,
        }),
    };
  }

  private pinataConfig(): PinataConfig {
    const apiKey = process.env.IPFS_API_KEY;
    const secretKey = process.env.IPFS_SECRET_KEY;
    if (!apiKey || !secretKey) {
      throw new Error("Pinata API credentials not configured");
    }
    return { url: process.env.IPFS_API_URL || "https://api.pinata.cloud", apiKey, secretKey };
  }

  /** One pinFileToIPFS request. Returns the CID. */
  private async postFileToPinata(
    config: PinataConfig,
    fileName: string,
    fileType: string,
    fileBuffer: Buffer,
  ): Promise<string> {
    // FormData streams are single-use, so build a fresh one per attempt.
    const formData = new FormData();
    formData.append("file", fileBuffer, { filename: fileName, contentType: fileType });

    const response = await axios.post(`${config.url}/pinning/pinFileToIPFS`, formData, {
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      headers: {
        ...formData.getHeaders(),
        pinata_api_key: config.apiKey,
        pinata_secret_api_key: config.secretKey,
      },
    });
    return response.data.IpfsHash;
  }

  /** One pinByHash request for an existing file record. */
  private async postPinByHash(config: PinataConfig, fileRecord: any): Promise<void> {
    await axios.post(
      `${config.url}/pinning/pinByHash`,
      {
        hashToPin: fileRecord.cid,
        pinataMetadata: {
          name: fileRecord.fileName,
          keyvalues: {
            fileType: fileRecord.fileType,
            fileSize: fileRecord.fileSize,
            linkedEntityType: fileRecord.linkedEntityType || "",
            linkedEntityId: fileRecord.linkedEntityId || "",
          },
        },
      },
      {
        headers: {
          "Content-Type": "application/json",
          pinata_api_key: config.apiKey,
          pinata_secret_api_key: config.secretKey,
        },
      },
    );
  }

  /**
   * Store an operation that exhausted its inline retries in the retry queue.
   * Returns false when no queue is available (the caller then alerts).
   */
  private async enqueueRetry(
    jobName: string,
    payload: IpfsUploadRetryPayload | IpfsPinRetryPayload,
  ): Promise<boolean> {
    if (!this.retryQueue) return false;
    try {
      await this.retryQueue.add(jobName, payload, {
        ...IPFS_RETRY_JOB_OPTIONS,
        // One queued retry per file record and operation.
        jobId: `${jobName}:${payload.fileRecordId}`,
      });
      return true;
    } catch (error: any) {
      this.logger.error(`Failed to enqueue IPFS retry for ${payload.fileRecordId}`, error?.stack, {
        fileId: payload.fileRecordId,
        error: error?.message,
      });
      return false;
    }
  }

  private async alertRetriesExhausted(
    operation: string,
    fileRecordId: string,
    error: unknown,
    context: Record<string, unknown> = {},
  ): Promise<void> {
    if (!this.alerting) return;
    try {
      await this.alerting.sendAlert({
        severity: "critical",
        title: "IPFS upload failed after all retries",
        message: `IPFS ${operation} for file ${fileRecordId} failed permanently: ${
          (error as any)?.message ?? String(error)
        }`,
        context: { fileRecordId, operation, ...context },
      });
    } catch (alertError: any) {
      this.logger.error("Failed to send IPFS retry-exhausted alert", alertError?.stack, {
        fileId: fileRecordId,
      });
    }
  }

  /**
   * Upload file to Pinata and store file record in database
   * Returns CID immediately while pinning happens asynchronously
   */
  async uploadToPinata(
    fileName: string,
    fileType: string,
    fileBuffer: Buffer,
    fileSize: number,
    linkedEntityType?: string,
    linkedEntityId?: string
  ): Promise<{ id: string; cid: string; pinStatus: string }> {
    // Validate file type
    const allowedTypes = ["application/pdf", "application/json"];
    if (!allowedTypes.includes(fileType)) {
      throw new Error(
        `Invalid file type: ${fileType}. Only PDF and JSON files are allowed.`
      );
    }

    // Validate file size (50MB limit)
    const maxSize = 52428800; // 50MB in bytes
    if (fileSize > maxSize) {
      throw new Error(
        `File size ${fileSize} bytes exceeds maximum allowed size of ${maxSize} bytes (50MB)`
      );
    }

    const safeFileName = sanitizeUserText(fileName, 255) ?? "upload";
    const safeLinkedEntityType = sanitizeUserText(linkedEntityType, 64) ?? undefined;
    const safeLinkedEntityId = sanitizeUserText(linkedEntityId, 128) ?? undefined;

    const config = this.pinataConfig();

    // Create file record in DB with pending status before upload
    const fileRecord = await this.prisma.iPFSFile.create({
      data: {
        cid: "", // Will be updated after upload
        fileName: safeFileName,
        fileType,
        fileSize,
        pinStatus: "pending",
        linkedEntityType: safeLinkedEntityType,
        linkedEntityId: safeLinkedEntityId,
      },
    });

    try {
      // Transient Pinata failures (5xx / 429 / network) are retried with
      // exponential backoff before giving up (#1693).
      const cid = await withIpfsRetry(
        () => this.postFileToPinata(config, safeFileName, fileType, fileBuffer),
        this.retryOptions("upload", fileRecord.id),
      );

      // Update file record with CID
      await this.prisma.iPFSFile.update({
        where: { id: fileRecord.id },
        data: { cid },
      });

      // Trigger async pin operation (fire and forget)
      this.pinFileAsync(cid, fileRecord.id);

      return {
        id: fileRecord.id,
        cid,
        pinStatus: "pending",
      };
    } catch (error: any) {
      if (error instanceof IpfsRetryExhaustedError) {
        // Keep the bytes in the retry queue so the metadata reference is not lost.
        const queued = await this.enqueueRetry(IpfsRetryJob.UPLOAD, {
          fileRecordId: fileRecord.id,
          fileName: safeFileName,
          fileType,
          contentBase64: fileBuffer.toString("base64"),
        });

        await this.prisma.iPFSFile.update({
          where: { id: fileRecord.id },
          data: { pinStatus: queued ? "retry_queued" : "failed" },
        });

        if (!queued) {
          await this.alertRetriesExhausted("upload", fileRecord.id, error.lastError, {
            attempts: error.attempts,
            fileName: safeFileName,
          });
        }

        throw new Error(
          `Pinata upload failed: ${error.message}` +
            (queued ? ` (queued for background retry as file ${fileRecord.id})` : ""),
        );
      }

      // Update file record with failed status
      await this.prisma.iPFSFile.update({
        where: { id: fileRecord.id },
        data: { pinStatus: "failed" },
      });

      throw new Error(
        `Pinata upload failed: ${error?.message || "Unknown error"}`
      );
    }
  }

  /**
   * Asynchronously pin a file on Pinata
   * Updates pin status in database
   */
  private async pinFileAsync(fileId: string, dbRecordId: string): Promise<void> {
    try {
      const config = this.pinataConfig();

      // Get the file record to obtain CID
      const fileRecord = await this.prisma.iPFSFile.findFirst({
        where: { id: dbRecordId },
      });

      if (!fileRecord || !fileRecord.cid) {
        throw new Error("File record not found or CID not available");
      }

      // Pin the file on Pinata, retrying transient failures (#1693)
      await withIpfsRetry(
        () => this.postPinByHash(config, fileRecord),
        this.retryOptions("pin", dbRecordId),
      );

      // Update pin status to pinned
      await this.prisma.iPFSFile.update({
        where: { id: dbRecordId },
        data: {
          pinStatus: "pinned",
          pinnedAt: new Date(),
        },
      });
    } catch (error: any) {
      const queued =
        error instanceof IpfsRetryExhaustedError &&
        (await this.enqueueRetry(IpfsRetryJob.PIN, { fileRecordId: dbRecordId }));

      await this.prisma.iPFSFile.update({
        where: { id: dbRecordId },
        data: { pinStatus: queued ? "retry_queued" : "failed" },
      });

      if (error instanceof IpfsRetryExhaustedError && !queued) {
        await this.alertRetriesExhausted("pin", dbRecordId, error.lastError, {
          attempts: error.attempts,
          cid: fileId,
        });
      }

      this.logger.error(
        `Async pin failed for file ${dbRecordId}`,
        error?.stack,
        {
          fileId: dbRecordId,
          error: error?.message || "Unknown error",
          retryQueued: queued,
        }
      );
    }
  }

  /**
   * Process one job from the IPFS retry queue. Each queued attempt is a single
   * request; BullMQ provides the backoff between attempts. Non-transient
   * errors abort the job immediately via UnrecoverableError.
   */
  async processRetryJob(
    jobName: string,
    payload: IpfsUploadRetryPayload | IpfsPinRetryPayload,
  ): Promise<{ fileRecordId: string; cid: string; pinStatus: string }> {
    const config = this.pinataConfig();
    const fileRecord = await this.prisma.iPFSFile.findFirst({ where: { id: payload.fileRecordId } });
    if (!fileRecord) {
      throw new UnrecoverableError(`IPFS file record ${payload.fileRecordId} no longer exists`);
    }

    try {
      if (jobName === IpfsRetryJob.UPLOAD) {
        const p = payload as IpfsUploadRetryPayload;
        const cid = await this.postFileToPinata(
          config,
          p.fileName,
          p.fileType,
          Buffer.from(p.contentBase64, "base64"),
        );
        // pinFileToIPFS pins the content, so the record is pinned once it has a CID.
        await this.prisma.iPFSFile.update({
          where: { id: fileRecord.id },
          data: { cid, pinStatus: "pinned", pinnedAt: new Date() },
        });
        return { fileRecordId: fileRecord.id, cid, pinStatus: "pinned" };
      }

      if (jobName === IpfsRetryJob.PIN) {
        if (!fileRecord.cid) {
          throw new UnrecoverableError(`IPFS file record ${fileRecord.id} has no CID to pin`);
        }
        await this.postPinByHash(config, fileRecord);
        await this.prisma.iPFSFile.update({
          where: { id: fileRecord.id },
          data: { pinStatus: "pinned", pinnedAt: new Date() },
        });
        return { fileRecordId: fileRecord.id, cid: fileRecord.cid, pinStatus: "pinned" };
      }
    } catch (error: any) {
      if (error instanceof UnrecoverableError || isRetryableIpfsError(error)) throw error;
      throw new UnrecoverableError(error?.message ?? String(error));
    }

    throw new UnrecoverableError(`Unknown IPFS retry job type: ${jobName}`);
  }

  /** Called by the retry worker once a queued job has failed for good. */
  async handleRetryExhausted(
    jobName: string,
    payload: IpfsUploadRetryPayload | IpfsPinRetryPayload,
    error: unknown,
    attempts: number,
  ): Promise<void> {
    try {
      await this.prisma.iPFSFile.update({
        where: { id: payload.fileRecordId },
        data: { pinStatus: "failed" },
      });
    } catch (dbError: any) {
      this.logger.error(`Failed to mark IPFS file ${payload.fileRecordId} as failed`, dbError?.stack);
    }

    await this.alertRetriesExhausted(
      jobName === IpfsRetryJob.UPLOAD ? "upload" : "pin",
      payload.fileRecordId,
      error,
      { attempts, queue: IPFS_RETRY_QUEUE },
    );
  }

  /**
   * Handle Pinata webhook updates for pin status
   */
  async handlePinataWebhook(data: any): Promise<void> {
    const { id, status, pinataApiError } = data;

    if (!id) {
      throw new Error("Webhook missing file ID");
    }

    let pinStatus = "pending";
    if (status === "pinned") {
      pinStatus = "pinned";
    } else if (status === "failed" || pinataApiError) {
      pinStatus = "failed";
    }

    // Update file record with webhook status
    await this.prisma.iPFSFile.update({
      where: { id },
      data: {
        pinStatus,
        pinnedAt: status === "pinned" ? new Date() : undefined,
      },
    });
  }

  /**
   * Get file by CID
   */
  async getFileByCid(cid: string) {
    return this.prisma.iPFSFile.findFirst({
      where: { cid },
    });
  }

  /**
   * Get all files with optional filters
   */
  async getFiles(filters: {
    pinStatus?: string;
    linkedEntityType?: string;
    linkedEntityId?: string;
  }) {
    return this.prisma.iPFSFile.findMany({
      where: {
        ...(filters.pinStatus && { pinStatus: filters.pinStatus }),
        ...(filters.linkedEntityType && {
          linkedEntityType: filters.linkedEntityType,
        }),
        ...(filters.linkedEntityId && {
          linkedEntityId: filters.linkedEntityId,
        }),
      },
      orderBy: { uploadedAt: "desc" },
    });
  }
}