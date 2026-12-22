import { Controller, Get } from "@nestjs/common";
import { MonitoringService, DashboardMetrics } from "./monitoring.service";

@Controller("observability")
export class DashboardController {
  constructor(private readonly monitoring: MonitoringService) {}

  @Get("metrics")
  async getMetrics(): Promise<DashboardMetrics> {
    return this.monitoring.getDashboardMetrics();
  }
}
