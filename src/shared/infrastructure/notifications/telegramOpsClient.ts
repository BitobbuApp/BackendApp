import { settings } from '../../../modules/settings/application/settingsService';
import logger from '../logger';

export const TELEGRAM_MAX_MESSAGE_LENGTH = 4096;

export interface TelegramOpsConfig {
    enabled: boolean;
    botToken: string;
    chatId: string;
    environments: string[];
    maxSuppliers: number;
    offersSummaryDelayHours: number;
    offersReminderDelayHours: number;
    negotiationIdleDelayHours: number;
    negotiationStalledDelayHours: number;
    reviewRequestDelayHours: number;
}

function positiveNumber(raw: unknown, fallback: number): number {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function loadTelegramOpsConfig(): TelegramOpsConfig {
    const rawEnvs = settings.get<unknown>('telegram_ops.environments');
    const environments = Array.isArray(rawEnvs)
        ? rawEnvs.map((e) => String(e).trim().toLowerCase()).filter(Boolean)
        : [];

    return {
        enabled: settings.isEnabled('telegram_ops.enabled'),
        botToken: (settings.get<string>('telegram_ops.bot_token') ?? '').trim(),
        chatId: (settings.get<string>('telegram_ops.chat_id') ?? '').trim(),
        environments,
        maxSuppliers: Math.floor(positiveNumber(settings.get<number>('telegram_ops.max_suppliers'), 20)),
        offersSummaryDelayHours: positiveNumber(settings.get<number>('telegram_ops.offers_summary_delay_hours'), 1),
        offersReminderDelayHours: positiveNumber(settings.get<number>('telegram_ops.offers_reminder_delay_hours'), 6),
        negotiationIdleDelayHours: positiveNumber(settings.get<number>('telegram_ops.negotiation_idle_delay_hours'), 4),
        negotiationStalledDelayHours: positiveNumber(settings.get<number>('telegram_ops.negotiation_stalled_delay_hours'), 48),
        reviewRequestDelayHours: positiveNumber(settings.get<number>('telegram_ops.review_request_delay_hours'), 4),
    };
}

export function formatHoursLabel(hours: number): string {
    if (!Number.isFinite(hours) || hours <= 0) return '1 hora';
    if (hours < 1) {
        const mins = Math.max(1, Math.round(hours * 60));
        return mins === 1 ? '1 minuto' : `${mins} minutos`;
    }
    if (hours % 24 === 0 && hours >= 48) {
        const days = hours / 24;
        return `${days} días`;
    }
    if (hours === 1) return '1 hora';
    return `${hours} horas`;
}

/** Escapes special HTML characters for Telegram `parse_mode: 'HTML'`. */
export function escapeTelegramHtml(raw: unknown): string {
    if (raw === null || raw === undefined) return '';
    return String(raw)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Normalizes `area_code` + `phone_number` from `public.company_contacts` into
 * clean international digits for `https://wa.me/<digits>`.
 *
 * Handles Venezuelan edge cases where users already typed `58`, `+58`, `0058`,
 * or `580414...` inside `phone_number` while `area_code` is `+58`.
 */
export function normalizeWhatsAppDigits(areaCode?: string | null, phoneNumber?: string | null): string | null {
    let phoneDigits = String(phoneNumber ?? '').replace(/\D/g, '');
    if (!phoneDigits) return null;

    // Strip international dialing prefix "00" if typed inside phone_number (e.g. 0058414...)
    if (phoneDigits.startsWith('00') && phoneDigits.length >= 12) {
        phoneDigits = phoneDigits.slice(2);
    }

    const rawArea = String(areaCode ?? '').replace(/\D/g, '');
    // Default country code is Venezuela (58) when area_code is empty
    const isLocalCarrierArea = rawArea.startsWith('0') && rawArea.length === 4; // e.g. "0414"

    let combined = '';
    if (isLocalCarrierArea) {
        // e.g. area_code="0414", phone_number="1234567" -> "584141234567"
        const carrier = rawArea.slice(1);
        combined = phoneDigits.startsWith(carrier)
            ? `58${phoneDigits}`
            : `58${carrier}${phoneDigits}`;
    } else {
        const countryCode = rawArea || '58';

        // If phone_number already starts with the country code (e.g. "584141234567" or "5804141234567")
        if (phoneDigits.startsWith(countryCode) && phoneDigits.length >= countryCode.length + 9) {
            let localPart = phoneDigits.slice(countryCode.length);
            if (localPart.startsWith('0') && localPart.length >= 10) {
                localPart = localPart.slice(1);
            }
            combined = `${countryCode}${localPart}`;
        } else {
            // Strip leading trunk '0' from local mobile/landline number (e.g. "04141234567" -> "4141234567")
            const localPart = phoneDigits.startsWith('0') ? phoneDigits.slice(1) : phoneDigits;
            combined = `${countryCode}${localPart}`;
        }
    }

    return combined.length >= 9 ? combined : null;
}

export function formatPhoneDisplay(areaCode?: string | null, phoneNumber?: string | null): string {
    const digits = normalizeWhatsAppDigits(areaCode, phoneNumber);
    if (!digits) {
        const fallback = String(phoneNumber ?? '').replace(/\D/g, '');
        return fallback ? fallback : 'Sin teléfono registrado';
    }

    const rawArea = String(areaCode ?? '').replace(/\D/g, '');
    const countryCode = rawArea && !rawArea.startsWith('0') ? rawArea : '58';

    if (digits.startsWith(countryCode) && digits.length > countryCode.length) {
        return `+${countryCode} ${digits.slice(countryCode.length)}`;
    }
    return `+${digits}`;
}

export function buildWhatsAppLink(
    areaCode: string | null | undefined,
    phoneNumber: string | null | undefined,
    messageText: string
): string | null {
    const digits = normalizeWhatsAppDigits(areaCode, phoneNumber);
    if (!digits) return null;
    const encoded = encodeURIComponent(messageText);
    return `https://wa.me/${digits}?text=${encoded}`;
}

/**
 * Splits a Telegram HTML message cleanly along line boundaries so no chunk exceeds maxLength (4096).
 */
export function splitTelegramMessage(text: string, maxLength = TELEGRAM_MAX_MESSAGE_LENGTH): string[] {
    if (!text) return [];
    if (text.length <= maxLength) return [text];

    const chunks: string[] = [];
    const lines = text.split('\n');
    let current = '';

    for (const line of lines) {
        const candidate = current ? `${current}\n${line}` : line;
        if (candidate.length <= maxLength) {
            current = candidate;
            continue;
        }

        if (current) {
            chunks.push(current);
            current = '';
        }

        if (line.length <= maxLength) {
            current = line;
        } else {
            // Hard-slice very long single line as last resort
            for (let i = 0; i < line.length; i += maxLength) {
                const slice = line.slice(i, i + maxLength);
                if (slice.length === maxLength) {
                    chunks.push(slice);
                } else {
                    current = slice;
                }
            }
        }
    }

    if (current) chunks.push(current);
    return chunks;
}

export interface SendTelegramOpsResult {
    sent: boolean;
    parts?: number;
    reason?: string;
}

export function getCurrentEnvironmentLabel(nodeEnv = process.env.NODE_ENV): { env: string; badge: string } {
    const env = String(nodeEnv || 'development').trim().toLowerCase();
    if (env === 'production' || env === 'prod') {
        return { env, badge: '🚀 <b>[PRODUCTION]</b>' };
    }
    return { env, badge: `🧪 <b>[${escapeTelegramHtml(env.toUpperCase())}]</b>` };
}

const TELEGRAM_TIMEOUT_MS = 15_000;
const TELEGRAM_MAX_ATTEMPTS = 3;

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Sends an operational HTML message to the configured Telegram Ops chat.
 * Retries transient network/timeout/5xx/429 failures up to 3 times.
 * Always non-blocking / fail-safe: logs errors and never throws.
 */
export async function sendTelegramOpsMessage(
    htmlText: string,
    fetchImpl: typeof fetch = fetch
): Promise<SendTelegramOpsResult> {
    const config = loadTelegramOpsConfig();
    if (!config.enabled) {
        logger.debug('Telegram Ops alert skipped (telegram_ops.enabled is false)');
        return { sent: false, reason: 'disabled' };
    }

    const { env, badge } = getCurrentEnvironmentLabel();
    if (config.environments.length > 0 && !config.environments.includes(env)) {
        logger.debug({ env, allowed: config.environments }, 'Telegram Ops alert skipped (environment not in telegram_ops.environments)');
        return { sent: false, reason: 'env_filtered' };
    }

    if (!config.botToken || !config.chatId) {
        logger.warn('Telegram Ops is enabled but telegram_ops.bot_token or telegram_ops.chat_id is missing');
        return { sent: false, reason: 'missing_config' };
    }

    const taggedText = `${badge}\n${htmlText}`;
    const parts = splitTelegramMessage(taggedText, TELEGRAM_MAX_MESSAGE_LENGTH);
    const url = `https://api.telegram.org/bot${config.botToken}/sendMessage`;

    for (const part of parts) {
        let lastReason = 'network_error';
        let delivered = false;

        for (let attempt = 1; attempt <= TELEGRAM_MAX_ATTEMPTS; attempt++) {
            try {
                const res = await fetchImpl(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_id: config.chatId,
                        text: part,
                        parse_mode: 'HTML',
                        disable_web_page_preview: true,
                    }),
                    signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
                });

                if (res.ok) {
                    delivered = true;
                    break;
                }

                lastReason = `http_${res.status}`;
                const body = await res.text().catch(() => '');
                const isRetryable = res.status >= 500 || res.status === 429;
                logger.warn(
                    { status: res.status, attempt, body: body.slice(0, 300) },
                    'Telegram Ops sendMessage returned non-OK status'
                );
                if (!isRetryable || attempt === TELEGRAM_MAX_ATTEMPTS) {
                    break;
                }
            } catch (err) {
                lastReason = 'network_error';
                logger.warn(
                    { attempt, error: err instanceof Error ? err.message : String(err) },
                    'Telegram Ops sendMessage failed with network/timeout error'
                );
                if (attempt === TELEGRAM_MAX_ATTEMPTS) {
                    break;
                }
            }

            await sleep(attempt * 1000);
        }

        if (!delivered) {
            logger.error({ reason: lastReason }, 'Telegram Ops sendMessage exhausted retries');
            return { sent: false, reason: lastReason };
        }
    }

    return { sent: true, parts: parts.length };
}

