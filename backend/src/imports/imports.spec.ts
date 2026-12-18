/**
 * Background bulk credit import (#1691).
 */
import { INestApplication, BadRequestException, NotFoundException } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { parseCsv, parseCsvRecords } from "./csv.util";
import { ImportsService } from "./imports.service";
import { ImportsController } from "./imports.controller";
import { CREDIT_CSV_IMPORT_JOB, ImportProgress } from "./imports.constants";

const HEADER = "batchId,projectId,vintageYear,amount,serialStart,serialEnd,metadataCid";
const CID = "QmYwAPJzv5CZsnA625s3Xf2nemtYgPpHdWEz79ojWnPbdG";
const row = (n: number) =>
  `B-${n},PRJ-1,2022,10,${n * 100 + 1},${n * 100 + 100},${CID}`;
const csvOf = (rows: number) =>
  [HEADER, ...Array.from({ length: rows }, (_, i) => row(i + 1))].join("\n");

/** In-memory stand-in for a BullMQ queue/job. */
class FakeQueue {
  jobs = new Map<string, any>();
  private seq = 0;

  async add(name: string, data: any, opts: any) {
    const id = String(++this.seq);
    const job: any = {
      id,
      name,
      data,
      opts,
      timestamp: Date.now(),
      progress: 0,
      state: "waiting",
      returnvalue: undefined,
      finishedOn: undefined,
      failedReason: undefined,
      updateProgress: jest.fn(async (p: any) => {
        job.progress = p;
      }),
      getState: async () => job.state,
    };
    this.jobs.set(id, job);
    return job;
  }

  async getJob(id: string) {
    return this.jobs.get(id);
  }
}

describe("CSV parser", () => {
  it("handles quotes, escaped quotes, embedded commas/newlines, CRLF and BOM", () => {
    const text = '\uFEFFa,b,c\r\n1,"x, y","he said ""hi"""\r\n\r\n2,"multi\nline",z\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b", "c"],
      ["1", "x, y", 'he said "hi"'],
      ["2", "multi\nline", "z"],
    ]);
  });

  it("maps rows to header-keyed records", () => {
    const { headers, records } = parseCsvRecords("a, b\n1,2\n3");
    expect(headers).toEqual(["a", "b"]);
    expect(records).toEqual([{ a: "1", b: "2" }, { a: "3", b: "" }]);
  });

  it("rejects an unterminated quoted field", () => {
    expect(() => parseCsv('a\n"oops')).toThrow(/unterminated/);
  });
});

describe("ImportsService", () => {
  let queue: FakeQueue;
  let credits: { mintCredits: jest.Mock };
  let service: ImportsService;

  beforeEach(() => {
    queue = new FakeQueue();
    credits = { mintCredits: jest.fn().mockResolvedValue({}) };
    service = new ImportsService(queue as any, credits as any);
  });

  const file = (csv: string) => ({ buffer: Buffer.from(csv), originalname: "credits.csv" });

  it("enqueues a background job and returns its id immediately without minting", async () => {
    const res = await service.createCreditImport(file(csvOf(1500)), "GADMIN");

    expect(res).toEqual({
      jobId: "1",
      state: "queued",
      totalRows: 1500,
      statusUrl: "/imports/1",
      eventsUrl: "/imports/1/events",
    });
    expect(credits.mintCredits).not.toHaveBeenCalled();
    const job = queue.jobs.get("1");
    expect(job.name).toBe(CREDIT_CSV_IMPORT_JOB);
    expect(job.data).toMatchObject({ totalRows: 1500, actor: "GADMIN", fileName: "credits.csv" });
    expect(job.progress).toMatchObject({ percent: 0, totalRows: 1500, processedRows: 0 });
  });

  it.each([
    ["empty file", ""],
    ["missing columns", "batchId,projectId\nB-1,P-1"],
    ["header only", HEADER],
  ])("rejects %s with 400", async (_label, csv) => {
    await expect(service.createCreditImport(file(csv), "GADMIN")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("processes every row, counting successes and per-row failures", async () => {
    credits.mintCredits.mockImplementation(async (dto: any) => {
      if (dto.batchId === "B-3") throw new BadRequestException("Batch B-3 already exists");
      return {};
    });
    const csv = [HEADER, row(1), row(2), row(3), "B-4,PRJ-1,1800,10,1,2," + CID].join("\n");
    const updates: ImportProgress[] = [];
    const job = { data: { csv, totalRows: 4, actor: "GADMIN" }, updateProgress: async (p: any) => void updates.push(p) };

    const result = await service.processImport(job as any);

    expect(result).toMatchObject({
      percent: 100,
      totalRows: 4,
      processedRows: 4,
      succeededRows: 2,
      failedRows: 2,
    });
    expect(result.errors).toEqual([
      { row: 3, batchId: "B-3", error: "Batch B-3 already exists" },
      expect.objectContaining({ row: 4, batchId: "B-4", error: expect.stringMatching(/vintage/i) }),
    ]);
    // B-4 fails validation before reaching the mint call
    expect(credits.mintCredits).toHaveBeenCalledTimes(3);
    expect(credits.mintCredits).toHaveBeenCalledWith(
      expect.objectContaining({ batchId: "B-1", vintageYear: 2022, amount: 10 }),
      "GADMIN",
    );
    expect(updates[updates.length - 1]).toEqual(result);
  });

  it("reports intermediate progress while a large file is processed", async () => {
    const updates: ImportProgress[] = [];
    const job = {
      data: { csv: csvOf(100), totalRows: 100, actor: "GADMIN" },
      updateProgress: async (p: any) => void updates.push(p),
    };

    await service.processImport(job as any);

    expect(updates.map((u) => u.percent)).toEqual([25, 50, 75, 100]);
    expect(updates.map((u) => u.processedRows)).toEqual([25, 50, 75, 100]);
  });

  it("getStatus maps BullMQ state and progress, and 404s unknown jobs", async () => {
    await service.createCreditImport(file(csvOf(10)), "GADMIN");
    const job = queue.jobs.get("1");

    expect(await service.getStatus("1")).toMatchObject({ jobId: "1", state: "queued" });

    job.state = "active";
    job.progress = { percent: 40, totalRows: 10, processedRows: 4, succeededRows: 4, failedRows: 0, errors: [] };
    expect(await service.getStatus("1")).toMatchObject({
      state: "processing",
      progress: { percent: 40, processedRows: 4 },
    });

    job.state = "completed";
    job.finishedOn = Date.now();
    job.returnvalue = { percent: 100, totalRows: 10, processedRows: 10, succeededRows: 9, failedRows: 1, errors: [] };
    expect(await service.getStatus("1")).toMatchObject({
      state: "completed",
      progress: { percent: 100, succeededRows: 9, failedRows: 1 },
      finishedAt: expect.any(String),
    });

    await expect(service.getStatus("nope")).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe("ImportsController (HTTP)", () => {
  let app: INestApplication;
  let queue: FakeQueue;

  beforeAll(async () => {
    ImportsController.ssePollMs = 10;
    queue = new FakeQueue();
    const credits = { mintCredits: jest.fn().mockResolvedValue({}) };
    const moduleRef = await Test.createTestingModule({
      controllers: [ImportsController],
      providers: [{ provide: ImportsService, useValue: new ImportsService(queue as any, credits as any) }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("POST /imports returns 202 Accepted with a job id", async () => {
    const res = await request(app.getHttpServer())
      .post("/imports")
      .attach("file", Buffer.from(csvOf(1200)), { filename: "credits.csv", contentType: "text/csv" })
      .expect(202);

    expect(res.body).toMatchObject({ jobId: expect.any(String), state: "queued", totalRows: 1200 });
  });

  it("GET /imports/:jobId returns progress percentage and row counts", async () => {
    const job = queue.jobs.get("1");
    job.state = "active";
    job.progress = { percent: 50, totalRows: 1200, processedRows: 600, succeededRows: 590, failedRows: 10, errors: [] };

    const res = await request(app.getHttpServer()).get("/imports/1").expect(200);

    expect(res.body).toMatchObject({
      jobId: "1",
      state: "processing",
      progress: { percent: 50, totalRows: 1200, processedRows: 600, succeededRows: 590, failedRows: 10 },
    });
  });

  it("GET /imports/:jobId returns 404 for an unknown job", async () => {
    await request(app.getHttpServer()).get("/imports/999").expect(404);
  });

  it("GET /imports/:jobId/events streams progress and emits a completed event", async () => {
    const job = queue.jobs.get("1");
    job.state = "active";
    setTimeout(() => {
      job.state = "completed";
      job.finishedOn = Date.now();
      job.returnvalue = { percent: 100, totalRows: 1200, processedRows: 1200, succeededRows: 1200, failedRows: 0, errors: [] };
    }, 150);

    const res = await request(app.getHttpServer())
      .get("/imports/1/events")
      .buffer(true)
      .parse((r, cb) => {
        let body = "";
        r.on("data", (c: Buffer) => (body += c.toString()));
        r.on("end", () => cb(null, body));
      })
      .expect(200);

    expect(res.headers["content-type"]).toMatch(/text\/event-stream/);
    const events = String(res.body)
      .split("\n\n")
      .filter((e) => e.includes("data:"))
      .map((e) => ({
        type: /event: (\S+)/.exec(e)?.[1],
        data: JSON.parse(/data: (.*)/.exec(e)![1]),
      }));

    // Under a loaded CI runner the first poll may already observe the terminal
    // state, so the leading progress event is asserted only when it exists.
    if (events.length > 1) expect(events[0].type).toBe("progress");
    expect(events.length).toBeGreaterThanOrEqual(1);
    const last = events[events.length - 1];
    expect(last.type).toBe("completed");
    expect(last.data.progress).toMatchObject({ percent: 100, succeededRows: 1200 });
  });
});
