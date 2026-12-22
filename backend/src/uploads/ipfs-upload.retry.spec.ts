/**
 * IPFS upload retry (#1693).
 *
 * The integration tests run IpfsUploadService against a real local HTTP server
 * that impersonates the Pinata API, so the 503s travel through axios, form-data
 * and the retry loop exactly as they would in production.
 */
import * as http from "http";
import { AddressInfo } from "net";
import { UnrecoverableError } from "bullmq";
import { IpfsUploadService } from "./ipfs-upload.service";
import {
  backoffDelayMs,
  IpfsRetryExhaustedError,
  isRetryableIpfsError,
  withIpfsRetry,
} from "./ipfs-retry.util";
import { IpfsRetryJob } from "./ipfs-retry.constants";
import { IpfsRetryProcessor } from "./ipfs-retry.processor";

type Handler = (req: http.IncomingMessage, res: http.ServerResponse) => void;

function startFakePinata(handler: Handler) {
  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    // Drain the body so multipart uploads complete cleanly.
    req.on("data", () => undefined);
    req.on("end", () => handler(req, res));
  });
  return new Promise<{ url: string; hits: string[]; close: () => Promise<void> }>((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${port}`,
        hits,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

function makeService(opts: { withQueue?: boolean } = {}) {
  const records = new Map<string, any>();
  const prisma = {
    iPFSFile: {
      create: jest.fn(async ({ data }) => {
        const rec = { id: "file-1", ...data };
        records.set(rec.id, rec);
        return rec;
      }),
      update: jest.fn(async ({ where, data }) => {
        const rec = { ...records.get(where.id), ...data };
        records.set(where.id, rec);
        return rec;
      }),
      findFirst: jest.fn(async ({ where }) => records.get(where.id) ?? null),
    },
  };
  const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
  const queue = { add: jest.fn().mockResolvedValue({ id: "job-1" }) };
  const alerting = { sendAlert: jest.fn().mockResolvedValue(undefined) };
  const service = new IpfsUploadService(
    prisma as any,
    logger as any,
    opts.withQueue === false ? undefined : (queue as any),
    alerting as any,
  );
  return { service, prisma, logger, queue, alerting, records };
}

const flush = () => new Promise((r) => setTimeout(r, 50));

describe("IPFS upload retry (#1693)", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    process.env.IPFS_API_KEY = "test-key";
    process.env.IPFS_SECRET_KEY = "test-secret";
    process.env.IPFS_RETRY_BASE_DELAY_MS = "5";
    process.env.IPFS_RETRY_MAX_DELAY_MS = "20";
    delete process.env.IPFS_RETRY_ATTEMPTS;
  });

  afterAll(() => {
    process.env = envBackup;
  });

  describe("integration: Pinata returns 503", () => {
    it("retries a 503 from pinFileToIPFS and succeeds on a later attempt", async () => {
      let uploadCalls = 0;
      const pinata = await startFakePinata((req, res) => {
        if (req.url === "/pinning/pinFileToIPFS") {
          uploadCalls++;
          if (uploadCalls <= 2) return json(res, 503, { error: "Service Unavailable" });
          return json(res, 200, { IpfsHash: "QmRetriedCid" });
        }
        return json(res, 200, {});
      });
      process.env.IPFS_API_URL = pinata.url;

      try {
        const { service, records, queue, alerting } = makeService();
        const result = await service.uploadToPinata(
          "meta.json",
          "application/json",
          Buffer.from('{"a":1}'),
          7,
        );
        await flush();

        expect(result.cid).toBe("QmRetriedCid");
        expect(uploadCalls).toBe(3);
        expect(pinata.hits.filter((h) => h.endsWith("/pinFileToIPFS"))).toHaveLength(3);
        expect(records.get("file-1").cid).toBe("QmRetriedCid");
        expect(queue.add).not.toHaveBeenCalled();
        expect(alerting.sendAlert).not.toHaveBeenCalled();
      } finally {
        await pinata.close();
      }
    });

    it("makes exactly 5 attempts, then stores the upload in the retry queue", async () => {
      const pinata = await startFakePinata((_req, res) => json(res, 503, { error: "down" }));
      process.env.IPFS_API_URL = pinata.url;

      try {
        const { service, records, queue, alerting } = makeService();
        await expect(
          service.uploadToPinata("meta.json", "application/json", Buffer.from("{}"), 2),
        ).rejects.toThrow(/after 5 attempts.*queued for background retry/);

        expect(pinata.hits).toHaveLength(5);
        expect(records.get("file-1").pinStatus).toBe("retry_queued");
        expect(queue.add).toHaveBeenCalledWith(
          IpfsRetryJob.UPLOAD,
          {
            fileRecordId: "file-1",
            fileName: "meta.json",
            fileType: "application/json",
            contentBase64: Buffer.from("{}").toString("base64"),
          },
          expect.objectContaining({
            attempts: 5,
            backoff: { type: "exponential", delay: 60_000 },
            jobId: `${IpfsRetryJob.UPLOAD}:file-1`,
          }),
        );
        expect(alerting.sendAlert).not.toHaveBeenCalled();
      } finally {
        await pinata.close();
      }
    });

    it("alerts immediately when retries are exhausted and no retry queue is available", async () => {
      const pinata = await startFakePinata((_req, res) => json(res, 503, {}));
      process.env.IPFS_API_URL = pinata.url;

      try {
        const { service, records, alerting } = makeService({ withQueue: false });
        await expect(
          service.uploadToPinata("meta.json", "application/json", Buffer.from("{}"), 2),
        ).rejects.toThrow(/after 5 attempts/);

        expect(records.get("file-1").pinStatus).toBe("failed");
        expect(alerting.sendAlert).toHaveBeenCalledWith(
          expect.objectContaining({ severity: "critical", title: "IPFS upload failed after all retries" }),
        );
      } finally {
        await pinata.close();
      }
    });

    it("does not retry a non-transient 4xx", async () => {
      const pinata = await startFakePinata((_req, res) => json(res, 401, { error: "bad key" }));
      process.env.IPFS_API_URL = pinata.url;

      try {
        const { service, records, queue } = makeService();
        await expect(
          service.uploadToPinata("meta.json", "application/json", Buffer.from("{}"), 2),
        ).rejects.toThrow(/Pinata upload failed/);

        expect(pinata.hits).toHaveLength(1);
        expect(records.get("file-1").pinStatus).toBe("failed");
        expect(queue.add).not.toHaveBeenCalled();
      } finally {
        await pinata.close();
      }
    });

    it("retries pinByHash and queues a pin retry when it keeps returning 503", async () => {
      const pinata = await startFakePinata((req, res) => {
        if (req.url === "/pinning/pinFileToIPFS") return json(res, 200, { IpfsHash: "QmCid" });
        return json(res, 503, {});
      });
      process.env.IPFS_API_URL = pinata.url;

      try {
        const { service, records, queue } = makeService();
        await service.uploadToPinata("meta.json", "application/json", Buffer.from("{}"), 2);
        // Background pin: 5 attempts with ~5–20 ms backoff.
        await new Promise((r) => setTimeout(r, 300));

        expect(pinata.hits.filter((h) => h.endsWith("/pinByHash"))).toHaveLength(5);
        expect(queue.add).toHaveBeenCalledWith(
          IpfsRetryJob.PIN,
          { fileRecordId: "file-1" },
          expect.objectContaining({ attempts: 5 }),
        );
        expect(records.get("file-1").pinStatus).toBe("retry_queued");
      } finally {
        await pinata.close();
      }
    });
  });

  describe("retry queue worker", () => {
    it("re-uploads a queued file and marks it pinned", async () => {
      const pinata = await startFakePinata((_req, res) => json(res, 200, { IpfsHash: "QmLater" }));
      process.env.IPFS_API_URL = pinata.url;
      try {
        const { service, records } = makeService();
        records.set("file-1", { id: "file-1", cid: "", pinStatus: "retry_queued" });

        const out = await service.processRetryJob(IpfsRetryJob.UPLOAD, {
          fileRecordId: "file-1",
          fileName: "meta.json",
          fileType: "application/json",
          contentBase64: Buffer.from("{}").toString("base64"),
        });

        expect(out).toEqual({ fileRecordId: "file-1", cid: "QmLater", pinStatus: "pinned" });
        expect(records.get("file-1")).toMatchObject({ cid: "QmLater", pinStatus: "pinned" });
      } finally {
        await pinata.close();
      }
    });

    it("lets BullMQ retry a 503 but aborts permanently on a 4xx", async () => {
      let status = 503;
      const pinata = await startFakePinata((_req, res) => json(res, status, {}));
      process.env.IPFS_API_URL = pinata.url;
      try {
        const { service, records } = makeService();
        records.set("file-1", { id: "file-1", cid: "QmCid", pinStatus: "retry_queued" });

        const err503 = await service
          .processRetryJob(IpfsRetryJob.PIN, { fileRecordId: "file-1" })
          .catch((e) => e);
        expect(err503).not.toBeInstanceOf(UnrecoverableError);
        expect(isRetryableIpfsError(err503)).toBe(true);

        status = 400;
        await expect(
          service.processRetryJob(IpfsRetryJob.PIN, { fileRecordId: "file-1" }),
        ).rejects.toBeInstanceOf(UnrecoverableError);
      } finally {
        await pinata.close();
      }
    });

    it("alerts and marks the file failed only after the final queued attempt", async () => {
      const ipfs = { handleRetryExhausted: jest.fn().mockResolvedValue(undefined) };
      const processor = new IpfsRetryProcessor(ipfs as any);
      const job = (attemptsMade: number) =>
        ({
          name: IpfsRetryJob.UPLOAD,
          data: { fileRecordId: "file-1" },
          opts: { attempts: 5 },
          attemptsMade,
        }) as any;

      await processor.onFailed(job(3), new Error("503"));
      expect(ipfs.handleRetryExhausted).not.toHaveBeenCalled();

      await processor.onFailed(job(5), new Error("503"));
      expect(ipfs.handleRetryExhausted).toHaveBeenCalledWith(
        IpfsRetryJob.UPLOAD,
        { fileRecordId: "file-1" },
        expect.any(Error),
        5,
      );
    });

    it("handleRetryExhausted marks the record failed and sends a critical alert", async () => {
      const { service, records, alerting } = makeService();
      records.set("file-1", { id: "file-1", pinStatus: "retry_queued" });

      await service.handleRetryExhausted(IpfsRetryJob.PIN, { fileRecordId: "file-1" }, new Error("503"), 5);

      expect(records.get("file-1").pinStatus).toBe("failed");
      expect(alerting.sendAlert).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: "critical",
          context: expect.objectContaining({ fileRecordId: "file-1", operation: "pin", attempts: 5 }),
        }),
      );
    });
  });

  describe("backoff policy", () => {
    it("defaults to 5 attempts with exponential delays capped at 60 s", async () => {
      const delays: number[] = [];
      const fn = jest.fn().mockRejectedValue({ isAxiosError: true, response: { status: 503 } });

      const err = await withIpfsRetry(fn, {
        baseDelayMs: 20_000,
        sleep: async (ms) => {
          delays.push(ms);
        },
      }).catch((e) => e);

      expect(err).toBeInstanceOf(IpfsRetryExhaustedError);
      expect(fn).toHaveBeenCalledTimes(5);
      expect(delays).toHaveLength(4);
      delays.forEach((d) => expect(d).toBeLessThanOrEqual(60_000));
      // 20 s, 40 s, then capped at 60 s (±20 % jitter, never above the cap)
      expect(delays[0]).toBeGreaterThanOrEqual(16_000);
      expect(delays[1]).toBeGreaterThanOrEqual(32_000);
      expect(delays[3]).toBeGreaterThanOrEqual(48_000);
    });

    it("computes base * 2^(n-1) without jitter at the midpoint", () => {
      const mid = () => 0.5;
      expect(backoffDelayMs(1, 1000, 60_000, mid)).toBe(1000);
      expect(backoffDelayMs(2, 1000, 60_000, mid)).toBe(2000);
      expect(backoffDelayMs(4, 1000, 60_000, mid)).toBe(8000);
      expect(backoffDelayMs(10, 1000, 60_000, mid)).toBe(60_000);
    });

    it("classifies transient vs permanent errors", () => {
      expect(isRetryableIpfsError({ response: { status: 503 } })).toBe(true);
      expect(isRetryableIpfsError({ response: { status: 500 } })).toBe(true);
      expect(isRetryableIpfsError({ response: { status: 429 } })).toBe(true);
      expect(isRetryableIpfsError({ isAxiosError: true, code: "ECONNRESET" })).toBe(true);
      expect(isRetryableIpfsError({ response: { status: 400 } })).toBe(false);
      expect(isRetryableIpfsError({ response: { status: 401 } })).toBe(false);
      expect(isRetryableIpfsError(new Error("validation"))).toBe(false);
    });
  });
});
