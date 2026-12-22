import { Module } from "@nestjs/common";
import { BullModule } from "@nestjs/bullmq";
import { UploadsController } from "./uploads.controller";
import { IpfsUploadService } from "./ipfs-upload.service";
import { IpfsRetryProcessor } from "./ipfs-retry.processor";
import { IPFS_RETRY_QUEUE } from "./ipfs-retry.constants";
import { PrismaService } from "../prisma.service";
import { PoliciesModule } from "../policies/policies.module";

@Module({
  imports: [PoliciesModule, BullModule.registerQueue({ name: IPFS_RETRY_QUEUE })],
  controllers: [UploadsController],
  providers: [IpfsUploadService, IpfsRetryProcessor, PrismaService],
  exports: [IpfsUploadService],
})
export class UploadsModule {}
