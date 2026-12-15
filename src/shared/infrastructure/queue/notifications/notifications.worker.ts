import { Worker } from 'bullmq';
import { redisConnection } from '../../redis';
import { SendRfqMatchEmailUseCase } from '../../../../modules/notifications/application/sendRfqMatchEmailUseCase';
import { ProcessPasswordResetJob } from '../../../../modules/auth/application/processPasswordResetJob';
import { OPS_JOB_NAMES } from '../../../../modules/notifications/application/operationalAlertsScheduler';
import { OperationalAlertsService } from '../../../../modules/notifications/application/operationalAlertsService';

import logger from '../../logger';

const operationalAlerts = new OperationalAlertsService();

export const notificationsWorker = new Worker(
  'notifications',
  async (job) => {
    switch (job.name) {
      case 'rfq-match-email': {
        const useCase = new SendRfqMatchEmailUseCase();
        await useCase.execute({
          companyId: job.data.companyId,
          requestId: job.data.requestId
        });
        break;
      }
      case 'password-reset-email': {
        const jobProcessor = new ProcessPasswordResetJob();
        await jobProcessor.execute(job.data);
        break;
      }
      case OPS_JOB_NAMES.NEW_RFQ: {
        await operationalAlerts.handleNewRfqAlert(job.data.requestId);
        break;
      }
      case OPS_JOB_NAMES.OFFER_SUMMARY:
      case OPS_JOB_NAMES.OFFER_REMINDER: {
        await operationalAlerts.handleOfferSummaryAlert(job.data.requestId, job.data.kind);
        break;
      }
      case OPS_JOB_NAMES.NEGOTIATION_STARTED: {
        await operationalAlerts.handleNegotiationStartedAlert(
          job.data.conversationId,
          job.data.quoteResponseId,
          job.data.actorCompanyId
        );
        break;
      }
      case OPS_JOB_NAMES.NEGOTIATION_IDLE: {
        await operationalAlerts.handleNegotiationIdleAlert(
          job.data.conversationId,
          job.data.expectedLastSenderId,
          job.data.expectedActivityIso
        );
        break;
      }
      case OPS_JOB_NAMES.NEGOTIATION_STALLED: {
        await operationalAlerts.handleNegotiationStalledAlert(
          job.data.conversationId,
          job.data.expectedActivityIso
        );
        break;
      }
      case OPS_JOB_NAMES.REVIEW_REQUEST: {
        await operationalAlerts.handleDelayedReviewAlert(
          job.data.transactionId,
          job.data.conversationId
        );
        break;
      }
      default:
        logger.warn(`Unknown job name in notifications queue: ${job.name}`);
    }
  },
  { connection: redisConnection, concurrency: 10 }
);

notificationsWorker.on('failed', (job, err) => {
  logger.error(`[notifications] Job ${job?.id} (${job?.name}) failed: ${err.message}`);
});
