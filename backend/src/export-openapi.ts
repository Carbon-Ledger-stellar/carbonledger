import { NestFactory } from "@nestjs/core";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { VersioningType } from "@nestjs/common";
import { writeFileSync } from "fs";
import { resolve } from "path";
import { AppModule } from "./app.module";
import { StructuredLogger } from "./logger/structured-logger";

const logger = new StructuredLogger('carbonledger-openapi-export');

/**
 * Minimal deterministic YAML serializer for the generated OpenAPI document.
 * Emits block-style mappings/sequences with stable key ordering so the
 * committed openapi.yaml is byte-for-byte reproducible across runs.
 */
function toYaml(value: unknown, indent = 0): string {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    return (
      "\n" +
      value
        .map((item) => {
          const rendered = toYaml(item, indent + 2);
          if (rendered.startsWith("\n")) return `${pad}-${rendered}`;
          return `${pad}- ${rendered.trimStart()}`;
        })
        .join("\n")
    );
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([, v]) => v !== undefined,
  );
  if (entries.length === 0) return "{}";
  return (
    "\n" +
    entries
      .map(([k, v]) => {
        const key = /^[A-Za-z0-9_.-]+$/.test(k) ? k : JSON.stringify(k);
        const rendered = toYaml(v, indent + 2);
        if (rendered.startsWith("\n")) return `${pad}${key}:${rendered}`;
        return `${pad}${key}: ${rendered.trimStart()}`;
      })
      .join("\n")
  );
}

async function exportSpec() {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix("api/v1");
  app.enableVersioning({ type: VersioningType.HEADER, header: "Accept-Version" });

  const config = new DocumentBuilder()
    .setTitle("CarbonLedger API")
    .setDescription(
      "Verified carbon credits. Permanent retirement. Full provenance.\n\n" +
      "## Versioning\n" +
      "All routes are served under `/api/v1/`. " +
      "Clients may also pass `Accept-Version: 1` to explicitly request v1. " +
      "See [API Deprecation Policy](../docs/api-versioning.md) for the full lifecycle policy.\n\n" +
      "## CarbonError codes\n" +
      "| Code | Name |\n" +
      "|------|------|\n" +
      "| 1  | ProjectNotFound |\n" +
      "| 2  | ProjectNotVerified |\n" +
      "| 3  | ProjectSuspended |\n" +
      "| 4  | InsufficientCredits |\n" +
      "| 5  | AlreadyRetired |\n" +
      "| 6  | SerialNumberConflict |\n" +
      "| 7  | UnauthorizedVerifier |\n" +
      "| 8  | UnauthorizedOracle |\n" +
      "| 9  | InvalidVintageYear |\n" +
      "| 10 | ListingNotFound |\n" +
      "| 11 | InsufficientLiquidity |\n" +
      "| 12 | PriceNotSet |\n" +
      "| 13 | MonitoringDataStale |\n" +
      "| 14 | DoubleCountingDetected |\n" +
      "| 15 | RetirementIrreversible |\n" +
      "| 16 | ZeroAmountNotAllowed |\n" +
      "| 17 | ProjectAlreadyExists |\n" +
      "| 18 | InvalidSerialRange |"
    )
    .setVersion("1.0")
    .addApiKey({ type: "apiKey", in: "header", name: "Accept-Version", description: "API version (e.g. 1)" }, "Accept-Version")
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, config);
  const outPath = resolve(__dirname, "../docs/openapi.json");
  writeFileSync(outPath, JSON.stringify(document, null, 2));
  logger.info(`OpenAPI spec written to ${outPath}`, { path: outPath });

  // Also emit the repo-root openapi.yaml consumed by the frontend SDK
  // generator (frontend/package.json -> generate:api-types). This keeps the
  // committed spec in lockstep with the controller decorators.
  const yamlPath = resolve(__dirname, "../../openapi.yaml");
  writeFileSync(yamlPath, toYaml(document).replace(/^\n/, "") + "\n");
  logger.info(`OpenAPI spec written to ${yamlPath}`, { path: yamlPath });

  await app.close();
}
exportSpec();
