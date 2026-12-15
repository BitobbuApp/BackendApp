import { notificationsQueue } from '../../../shared/infrastructure/queue/index.queue';
import { loadTelegramOpsConfig } from '../../../shared/infrastructure/notifications/telegramOpsClient';
import logger from '../../../shared/infrastructure/logger';

const HOUR_MS = 60 * 60 * 1000;

export const OPS_JOB_NAMES = {
    NEW_RFQ: 'ops-new-rfq',
    OFFER_SUMMARY: 'ops-offer-summary',
    OFFER_REMINDER: 'ops-offer-reminder',
    NEGOTIATION_STARTED: 'ops-negotiation-started',
    NEGOTIATION_IDLE: 'ops-negotiation-idle',
    NEGOTIATION_STALLED: 'ops-negotiation-stalled',
    REVIEW_REQUEST: 'ops-review-request',
} as const;

async function safeRemoveJob(jobId: string): Promise<void> {
    try {
        const job = await notificationsQueue.getJob(jobId);
        if (!job) return;
        const state = await job.getState();
        // Remove delayed, waiting, prioritized, AND completed/failed jobs so the same deterministic jobId can be re-scheduled
        if (state !== 'active') {
            await job.remove();
        }
    } catch (err) {
        logger.debug({ jobId, err: err instanceof Error ? err.message : String(err) }, 'Could not remove scheduled ops job');
    }
}

/** Event #1 (Minuto 0): Notify Telegram Ops about a newly created RFQ and matching suppliers. */
export async function enqueueNewRfqAlert(requestId: string): Promise<void> {
    try {
        await notificationsQueue.add(
            OPS_JOB_NAMES.NEW_RFQ,
            { requestId },
            { jobId: `ops-new-rfq-${requestId}`, delay: 500 }
        );
    } catch (err) {
        logger.error({ requestId, err }, 'Failed to enqueue ops-new-rfq alert (non-blocking)');
    }
}

/**
 * Events #2 & #3: Schedule grouped offer summary (default 1h) and reminder (default 6h) for the buyer.
 * Uses deterministic jobIds so multiple incoming quotes do NOT duplicate alerts.
 */
export async function scheduleOfferSummaryAlerts(requestId: string): Promise<void> {
    try {
        const cfg = loadTelegramOpsConfig();
        const summaryDelay = Math.max(60_000, Math.round(cfg.offersSummaryDelayHours * HOUR_MS));
        const reminderDelay = Math.max(summaryDelay + 60_000, Math.round(cfg.offersReminderDelayHours * HOUR_MS));

        await notificationsQueue.add(
            OPS_JOB_NAMES.OFFER_SUMMARY,
            { requestId, kind: 'summary' },
            { jobId: `ops-offer-summary-${requestId}`, delay: summaryDelay }
        );

        await notificationsQueue.add(
            OPS_JOB_NAMES.OFFER_REMINDER,
            { requestId, kind: 'reminder' },
            { jobId: `ops-offer-reminder-${requestId}`, delay: reminderDelay }
        );
    } catch (err) {
        logger.error({ requestId, err }, 'Failed to schedule offer summary alerts (non-blocking)');
    }
}

/** Stop condition for Events #2 & #3: cancel pending offer summaries when buyer starts negotiating or closes RFQ. */
export async function cancelOfferSummaryAlerts(requestId: string): Promise<void> {
    await Promise.all([
        safeRemoveJob(`ops-offer-summary-${requestId}`),
        safeRemoveJob(`ops-offer-reminder-${requestId}`),
    ]);
}

/** Event #4 (Minuto 0): Notify supplier (Mailgun + Telegram Ops) when buyer starts negotiation. */
export async function enqueueNegotiationStartedAlert(
    conversationId: string,
    quoteResponseId: string,
    actorCompanyId: string
): Promise<void> {
    try {
        await notificationsQueue.add(
            OPS_JOB_NAMES.NEGOTIATION_STARTED,
            { conversationId, quoteResponseId, actorCompanyId },
            { jobId: `ops-neg-started-${quoteResponseId}`, delay: 500 }
        );
    } catch (err) {
        logger.error({ conversationId, quoteResponseId, err }, 'Failed to enqueue ops-negotiation-started alert');
    }
}

/**
 * Events #5 & #6: Reset and schedule Negotiation Idle (Touch 1, default 4h) and Stalled (Touch 2, default 48h).
 * Called when negotiation starts and whenever a new chat message is sent.
 */
export async function rescheduleNegotiationFollowUps(
    conversationId: string,
    lastSenderCompanyId: string,
    lastActivityIso: string
): Promise<void> {
    try {
        const cfg = loadTelegramOpsConfig();
        const idleDelay = Math.max(60_000, Math.round(cfg.negotiationIdleDelayHours * HOUR_MS));
        const stalledDelay = Math.max(idleDelay + 60_000, Math.round(cfg.negotiationStalledDelayHours * HOUR_MS));

        await Promise.all([
            safeRemoveJob(`ops-neg-idle-${conversationId}`),
            safeRemoveJob(`ops-neg-stalled-${conversationId}`),
        ]);

        await notificationsQueue.add(
            OPS_JOB_NAMES.NEGOTIATION_IDLE,
            { conversationId, expectedLastSenderId: lastSenderCompanyId, expectedActivityIso: lastActivityIso },
            { jobId: `ops-neg-idle-${conversationId}`, delay: idleDelay }
        );

        await notificationsQueue.add(
            OPS_JOB_NAMES.NEGOTIATION_STALLED,
            { conversationId, expectedActivityIso: lastActivityIso },
            { jobId: `ops-neg-stalled-${conversationId}`, delay: stalledDelay }
        );
    } catch (err) {
        logger.error({ conversationId, err }, 'Failed to reschedule negotiation follow-up alerts');
    }
}

/** Stop condition for Event #6 when transaction reaches payment confirmed (preparing_order) or in_transit. */
export async function cancelNegotiationStalledAlert(conversationId: string): Promise<void> {
    await safeRemoveJob(`ops-neg-stalled-${conversationId}`);
}

export async function cancelAllNegotiationAlerts(conversationId: string): Promise<void> {
    await Promise.all([
        safeRemoveJob(`ops-neg-idle-${conversationId}`),
        safeRemoveJob(`ops-neg-stalled-${conversationId}`),
    ]);
}

/** Event #7: Schedule delayed review reminder (default 4h) after delivery confirmed / transaction completed. */
export async function scheduleDelayedReviewAlert(transactionId: string, conversationId: string): Promise<void> {
    try {
        const cfg = loadTelegramOpsConfig();
        const reviewDelay = Math.max(60_000, Math.round(cfg.reviewRequestDelayHours * HOUR_MS));

        await notificationsQueue.add(
            OPS_JOB_NAMES.REVIEW_REQUEST,
            { transactionId, conversationId },
            { jobId: `ops-review-req-${transactionId}`, delay: reviewDelay }
        );
    } catch (err) {
        logger.error({ transactionId, conversationId, err }, 'Failed to schedule delayed review alert');
    }
}

