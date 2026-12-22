import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  Param,
  Post,
  Request,
  Sse,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Observable, from, timer } from "rxjs";
import { concatMap, takeWhile, map, distinctUntilChanged } from "rxjs/operators";
import { Roles } from "../auth/decorators";
import { ImportsService, ImportStatus } from "./imports.service";
import { MAX_IMPORT_FILE_BYTES } from "./imports.constants";

const isTerminal = (s: ImportStatus) => s.state === "completed" || s.state === "failed";

/**
 * Bulk credit CSV import (#1691), admin only.
 *
 * POST /imports                 multipart `file` (CSV) → 202 { jobId, statusUrl, eventsUrl }
 * GET  /imports/:jobId          progress percentage and row counts
 * GET  /imports/:jobId/events   Server-Sent Events: `progress` while running,
 *                               then one `completed` or `failed` event and the stream closes.
 */
@Controller("imports")
@Roles("admin")
export class ImportsController {
  /** Poll interval for the SSE stream; exposed for tests. */
  static ssePollMs = 1000;

  constructor(private readonly importsService: ImportsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_IMPORT_FILE_BYTES } }))
  createImport(
    @UploadedFile() file: { buffer: Buffer; originalname?: string; size?: number } | undefined,
    @Request() req: any,
  ) {
    return this.importsService.createCreditImport(file, req.user?.publicKey ?? req.user?.id ?? "system");
  }

  @Get(":jobId")
  getImport(@Param("jobId") jobId: string) {
    return this.importsService.getStatus(jobId);
  }

  @Sse(":jobId/events")
  importEvents(@Param("jobId") jobId: string): Observable<MessageEvent> {
    return timer(0, ImportsController.ssePollMs).pipe(
      concatMap(() => from(this.importsService.getStatus(jobId))),
      distinctUntilChanged(
        (a, b) => a.state === b.state && a.progress.processedRows === b.progress.processedRows,
      ),
      // Emit the terminal status too, then complete the stream.
      takeWhile((status) => !isTerminal(status), true),
      map((status) => ({
        type: isTerminal(status) ? status.state : "progress",
        data: status,
      })),
    );
  }
}
