import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { MAIL_QUEUE, MailEvent } from './mail.constants';
import { PrismaService } from '../prisma.service';
import { enqueueWithTrace } from '../telemetry/tracing';
import { resolveMailLocale } from './mail.locale';

@Injectable()
export class MailService {
  constructor(
    @InjectQueue(MAIL_QUEUE) private mailQueue: Queue,
    private prisma: PrismaService,
  ) {}

  async sendEmail(to: string, event: MailEvent, payload: any) {
    const log = await this.prisma.emailLog.create({
      data: { to, template: event, subject: this.getSubject(event), status: 'Pending' },
    });
    await enqueueWithTrace(MAIL_QUEUE, event, { logId: log.id, to, payload }, (data) =>
      this.mailQueue.add(event, data, {
        attempts: 3,
        backoff: { type: 'exponential', delay: 2000 },
        removeOnComplete: { age: 3600, count: 1000 },
        removeOnFail: { age: 86400 },
      }),
    );
    return log;
  }

  /** Send only if the user has the corresponding preference enabled. Locale is normalized with an English fallback. */
  async sendIfEnabled(publicKey: string, event: MailEvent, payload: any) {
    const user = await this.prisma.user.findUnique({
      where: { publicKey },
      include: { notificationPreferences: true },
    });
    if (!user?.email || !user.isSubscribed) return null;

    const prefs = user.notificationPreferences;
    const enabled = prefs ? this.isEventEnabled(prefs, event) : true; // default: all on
    if (!enabled) return null;

    return this.sendEmail(user.email, event, {
      ...payload,
      locale: resolveMailLocale((prefs as { locale?: unknown } | null)?.locale),
    });
  }

  /**
   * Send an admin error alert. Uses ADMIN_ALERT_EMAIL env var.
   * Never throws — email failures must not break the main flow.
   */
  async sendAdminAlert(
    errorTitle: string,
    errorMessage: string,
    service = 'carbonledger-backend',
  ): Promise<void> {
    const adminEmail = process.env.ADMIN_ALERT_EMAIL;
    if (!adminEmail) return;
    try {
      await this.sendEmail(adminEmail, MailEvent.ERROR_ALERT, {
        errorTitle,
        errorMessage,
        timestamp: new Date().toISOString(),
        service,
      });
    } catch {
      // swallow — alert failures must never propagate
    }
  }

  private isEventEnabled(prefs: any, event: MailEvent): boolean {
    switch (event) {
      case MailEvent.PROJECT_APPROVED:     return prefs.projectApproved;
      case MailEvent.CREDITS_MINTED:       return prefs.creditsMinted;
      case MailEvent.PURCHASE_CONFIRMED:   return prefs.purchaseConfirmed;
      case MailEvent.RETIREMENT_CONFIRMED: return prefs.retirementConfirmed;
      // WELCOME and ERROR_ALERT are always sent regardless of preferences
      default: return true;
    }
  }

  private getSubject(event: MailEvent): string {
    switch (event) {
      case MailEvent.PROJECT_APPROVED:     return 'Project Approved - CarbonLedger';
      case MailEvent.CREDITS_MINTED:       return 'Credits Minted Successfully';
      case MailEvent.PURCHASE_CONFIRMED:   return 'Purchase Confirmed - CarbonLedger';
      case MailEvent.RETIREMENT_CONFIRMED: return 'Retirement Confirmed & Certificate Attached';
      case MailEvent.WELCOME:              return 'Welcome to CarbonLedger 🌿';
      case MailEvent.ERROR_ALERT:          return '[ALERT] CarbonLedger Error Notification';
      default: return 'Notification from CarbonLedger';
    }
  }
}
