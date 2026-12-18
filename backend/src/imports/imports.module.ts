import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { CreditsModule } from "../credits/credits.module";
import { ImportsController } from "./imports.controller";
import { ImportsService } from "./imports.service";
import { ImportsProcessor } from "./imports.processor";
import { IMPORTS_QUEUE } from "./imports.constants";

@Module({
  imports: [BullModule.registerQueue({ name: IMPORTS_QUEUE }), CreditsModule],
  controllers: [ImportsController],
  providers: [ImportsService, ImportsProcessor],
  exports: [ImportsService],
})
export class ImportsModule {}
