import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    buildWhatsAppLink,
    escapeTelegramHtml,
    formatHoursLabel,
    formatPhoneDisplay,
    normalizeWhatsAppDigits,
    sendTelegramOpsMessage,
    splitTelegramMessage,
} from '../../src/shared/infrastructure/notifications/telegramOpsClient';
import {
    buildNewRfqTelegramMessage,
    formatRfqCode,
    OperationalAlertsService,
    rankSuppliersForTelegram,
    shouldSkipOfferSummary,
    shouldSkipStalledNegotiation,
    CompanyContactSummary,
} from '../../src/modules/notifications/application/operationalAlertsService';
import {
    cancelOfferSummaryAlerts,
    enqueueNewRfqAlert,
    OPS_JOB_NAMES,
    scheduleOfferSummaryAlerts,
} from '../../src/modules/notifications/application/operationalAlertsScheduler';
import { settings } from '../../src/modules/settings/application/settingsService';
import { prisma } from '../../src/shared/infrastructure/database';
import { notificationsQueue } from '../../src/shared/infrastructure/queue/index.queue';

const restores: Array<() => void> = [];

function stub<T extends object, K extends keyof T>(obj: T, key: K, impl: T[K]) {
    const original = obj[key];
    obj[key] = impl;
    restores.push(() => {
        obj[key] = original;
    });
}

afterEach(() => {
    while (restores.length > 0) {
        restores.pop()!();
    }
});

function createSpies() {
    const emailsSent: any[] = [];
    const telegramSent: string[] = [];
    const fakeEmailService = {
        sendTemplate: async (msg: any) => {
            emailsSent.push(msg);
        },
    } as any;
    const fakeSendTelegram = async (html: string) => {
        telegramSent.push(html);
        return { sent: true, parts: 1 };
    };
    const service = new OperationalAlertsService(fakeEmailService, fakeSendTelegram);
    return { service, emailsSent, telegramSent };
}

describe('Telegram Ops Client & Formatting (Tickets #66 & #79)', () => {
    it('normalizes Venezuelan and international phones into valid wa.me links without duplicating +58', () => {
        assert.equal(normalizeWhatsAppDigits('+58', '04141234567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('+58', '412-555-1234'), '584125551234');
        assert.equal(normalizeWhatsAppDigits('+58', '584141234567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('+58', '5804141234567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('+58', '+58 414-123-4567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('+58', '00584141234567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('', '04241234567'), '584241234567');
        assert.equal(normalizeWhatsAppDigits(null, '584121234567'), '584121234567');
        assert.equal(normalizeWhatsAppDigits('0414', '1234567'), '584141234567');
        assert.equal(normalizeWhatsAppDigits('+58', ''), null);

        assert.equal(formatPhoneDisplay('+58', '4141234567'), '+58 4141234567');
        assert.equal(formatPhoneDisplay('+58', '584141234567'), '+58 4141234567');
        assert.equal(formatPhoneDisplay('+58', '5804141234567'), '+58 4141234567');
        assert.equal(formatPhoneDisplay('+58', null), 'Sin teléfono registrado');

        const link = buildWhatsAppLink('+58', '5804141234567', 'Hola Bitobbu!');
        assert.equal(link, 'https://wa.me/584141234567?text=Hola%20Bitobbu!');
        assert.equal(buildWhatsAppLink('+58', '', 'Hola'), null);
    });

    it('escapes HTML and splits messages exceeding 4096 characters safely along line boundaries', () => {
        assert.equal(escapeTelegramHtml('A & B <C>'), 'A &amp; B &lt;C&gt;');
        assert.equal(formatHoursLabel(1), '1 hora');
        assert.equal(formatHoursLabel(4), '4 horas');
        assert.equal(formatHoursLabel(48), '2 días');
        assert.equal(formatRfqCode(49), 'RFQ-00049');

        const longLines = Array.from({ length: 120 }, (_, i) => `${i + 1}. Empresa Proveedora #${i + 1} — +58 4140000000`).join('\n');
        const chunks = splitTelegramMessage(longLines, 1000);
        assert.ok(chunks.length > 1);
        for (const chunk of chunks) {
            assert.ok(chunk.length <= 1000);
        }
        assert.equal(chunks.join('\n'), longLines);
    });

    it('ranks suppliers with primary phones first, respects maxSuppliers cap, and renders fallback when empty', () => {
        const suppliers: CompanyContactSummary[] = [
            { companyId: '1', tradeName: 'Alfa Sin Teléfono', areaCode: null, phoneNumber: null, email: null, recipientName: 'A' },
            { companyId: '2', tradeName: 'Zeta Con Teléfono', areaCode: '+58', phoneNumber: '04121112233', email: null, recipientName: 'Z' },
            { companyId: '3', tradeName: 'Beta Con Teléfono', areaCode: '+58', phoneNumber: '04149998877', email: null, recipientName: 'B' },
        ];

        const { listed, remainingCount } = rankSuppliersForTelegram(suppliers, 2);
        assert.equal(listed.length, 2);
        assert.equal(remainingCount, 1);
        assert.equal(listed[0].tradeName, 'Beta Con Teléfono');
        assert.equal(listed[1].tradeName, 'Zeta Con Teléfono');

        const msgWithSuppliers = buildNewRfqTelegramMessage({
            rfqCode: 'RFQ-00049',
            buyerCompany: 'Alimentos del Centro C.A.',
            buyerUserName: 'Carlos Pérez',
            productService: 'Cajas de cartón',
            quantity: 500,
            unitName: 'Unidades',
            categoryName: 'Embalaje',
            stateName: 'Carabobo',
            isDirect: false,
            suppliers,
            maxSuppliers: 2,
            rfqUrl: 'https://hub.bitobbu.app/prospects/123',
        });
        assert.match(msgWithSuppliers, /RFQ-00049/);
        assert.match(msgWithSuppliers, /wa\.me\/584149998877/);
        assert.match(msgWithSuppliers, /\.\.\.y 1 proveedor\(es\) más/);
        assert.match(msgWithSuppliers, /<pre>/);

        const msgNoSuppliers = buildNewRfqTelegramMessage({
            rfqCode: 'RFQ-00050',
            buyerCompany: 'Alimentos del Centro C.A.',
            productService: 'Sensor industrial',
            quantity: 2,
            unitName: 'Unidades',
            categoryName: 'IT',
            stateName: 'Miranda',
            isDirect: false,
            suppliers: [],
            maxSuppliers: 20,
            rfqUrl: 'https://hub.bitobbu.app/prospects/124',
        });
        assert.match(msgNoSuppliers, /Aún no existen proveedores registrados/);
    });

    it('sendTelegramOpsMessage respects enabled flag, handles HTTP 200, and fails safely on 500 or network error', async () => {
        stub(settings, 'isEnabled', () => false);
        const disabledRes = await sendTelegramOpsMessage('Hola');
        assert.deepEqual(disabledRes, { sent: false, reason: 'disabled' });

        stub(settings, 'isEnabled', () => true);
        stub(settings, 'get', ((key: string) => {
            if (key === 'telegram_ops.bot_token') return 'TEST_TOKEN';
            if (key === 'telegram_ops.chat_id') return '-100123456';
            return undefined;
        }) as any);

        const fetchCalls: any[] = [];
        const okFetch = (async (url: any, init: any) => {
            fetchCalls.push({ url, body: JSON.parse(init.body) });
            return { ok: true, status: 200, text: async () => '{"ok":true}' } as any;
        }) as any;
        const okRes = await sendTelegramOpsMessage('<b>Test</b>', okFetch);
        assert.deepEqual(okRes, { sent: true, parts: 1 });
        assert.equal(fetchCalls[0].url, 'https://api.telegram.org/botTEST_TOKEN/sendMessage');
        assert.equal(fetchCalls[0].body.chat_id, '-100123456');
        assert.equal(fetchCalls[0].body.parse_mode, 'HTML');

        const err500Fetch = (async () => ({ ok: false, status: 500, text: async () => 'server error' }) as any) as any;
        const res500 = await sendTelegramOpsMessage('<b>Test</b>', err500Fetch);
        assert.deepEqual(res500, { sent: false, reason: 'http_500' });

        const netFailFetch = (async () => {
            throw new Error('ECONNRESET');
        }) as any;
        const resNet = await sendTelegramOpsMessage('<b>Test</b>', netFailFetch);
        assert.deepEqual(resNet, { sent: false, reason: 'network_error' });
    });
});

describe('OperationalAlertsService — 7 Lifecycle Handlers & Stop Conditions', () => {
    it('enforces pure stop predicates for offer summaries and stalled negotiations', () => {
        assert.equal(shouldSkipOfferSummary({ requestStatus: 'completed', activeOffersCount: 3, hasNegotiationOrAccepted: false }), true);
        assert.equal(shouldSkipOfferSummary({ requestStatus: 'active', activeOffersCount: 0, hasNegotiationOrAccepted: false }), true);
        assert.equal(shouldSkipOfferSummary({ requestStatus: 'active', activeOffersCount: 2, hasNegotiationOrAccepted: true }), true);
        assert.equal(shouldSkipOfferSummary({ requestStatus: 'active', activeOffersCount: 2, hasNegotiationOrAccepted: false }), false);

        assert.equal(shouldSkipStalledNegotiation({ conversationStatus: 'completed', transactionStatus: null, hasNewerActivity: false }), true);
        assert.equal(shouldSkipStalledNegotiation({ conversationStatus: 'active', transactionStatus: 'preparing_order', hasNewerActivity: false }), true);
        assert.equal(shouldSkipStalledNegotiation({ conversationStatus: 'active', transactionStatus: 'in_transit', hasNewerActivity: false }), true);
        assert.equal(shouldSkipStalledNegotiation({ conversationStatus: 'active', transactionStatus: 'awaiting_payment', hasNewerActivity: true }), true);
        assert.equal(shouldSkipStalledNegotiation({ conversationStatus: 'active', transactionStatus: 'awaiting_payment', hasNewerActivity: false }), false);
    });

    it('Event #1 (handleNewRfqAlert): sends buyer + matching suppliers with normalized company_contacts phones', async () => {
        const { service, telegramSent } = createSpies();

        stub(prisma.request, 'findUnique', (async () => ({
            id: 'req-1',
            serial_number: 51,
            company_id: 'buyer-1',
            product_service: 'Aceite hidráulico',
            quantity: 100,
            category_id: 4,
            target_company_id: null,
            company: { id: 'buyer-1', trade_name: 'Industrias Alfa' },
            user: { first_name: 'Luis', last_name: 'Mora' },
            category: { name_es: 'Automotriz', name_en: 'Automotive' },
            subcategory: null,
            state: { name: 'Carabobo' },
            unit_of_measure: { name_es: 'Litros', name_en: 'Liters' },
            target_company: null,
        })) as any);

        let capturedWhere: any = null;
        stub(prisma.company, 'findMany', (async (args: any) => {
            capturedWhere = args?.where;
            return [
                {
                    id: 'sup-1',
                    trade_name: 'Lubricantes VZLA',
                    contacts: [{ is_primary: true, area_code: '+58', phone_number: '5804141112233' }],
                    users: [{ first_name: 'Ana', last_name: 'Rojas', email: 'ana@lub.com' }],
                },
            ];
        }) as any);

        await service.handleNewRfqAlert('req-1');

        assert.deepEqual(capturedWhere?.OR, [
            { sector_id: 4 },
            { categories_of_interest: { some: { category_id: 4 } } },
        ]);
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /RFQ-00051/);
        assert.match(telegramSent[0], /Industrias Alfa/);
        assert.match(telegramSent[0], /Lubricantes VZLA/);
        assert.match(telegramSent[0], /wa\.me\/584141112233/);
    });

    it('Events #2 & #3 (handleOfferSummaryAlert): dispatches Mailgun + Telegram when active, skips if negotiation started', async () => {
        const { service, emailsSent, telegramSent } = createSpies();

        stub(prisma.request, 'findUnique', (async () => ({
            id: 'req-2',
            serial_number: 52,
            status: 'active',
            product_service: 'Papel Bond A4',
            company: {
                id: 'buyer-1',
                trade_name: 'Oficina Central',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '04125550000' }],
                users: [{ first_name: 'Pedro', last_name: 'Díaz', email: 'pedro@oficina.com' }],
            },
            quote_responses: [
                { id: 'q1', status: 'pending', unit_price_usd: 15, total_amount_usd: 150, delivery_time: '24 horas' },
                { id: 'q2', status: 'pending', unit_price_usd: 12.5, total_amount_usd: 125, delivery_time: '48 horas' },
            ],
            conversations: [],
        })) as any);

        await service.handleOfferSummaryAlert('req-2', 'summary');
        assert.equal(emailsSent.length, 1);
        assert.equal(emailsSent[0].templateKey, 'rfq_offers_summary');
        assert.equal(emailsSent[0].variables.best_price, '$12.50');
        assert.equal(emailsSent[0].variables.offers_count, '2');
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /wa\.me\/584125550000/);

        // Now simulate negotiation already started -> must skip both
        stub(prisma.request, 'findUnique', (async () => ({
            id: 'req-2',
            serial_number: 52,
            status: 'active',
            product_service: 'Papel Bond A4',
            company: { id: 'buyer-1', trade_name: 'Oficina Central', contacts: [], users: [] },
            quote_responses: [{ id: 'q1', status: 'negotiating', unit_price_usd: 15, total_amount_usd: 150, delivery_time: '24h' }],
            conversations: [{ id: 'conv-1' }],
        })) as any);

        await service.handleOfferSummaryAlert('req-2', 'reminder');
        assert.equal(emailsSent.length, 1);
        assert.equal(telegramSent.length, 1);
    });

    it('Event #4 (handleNegotiationStartedAlert): notifies supplier via Mailgun + Telegram', async () => {
        const { service, emailsSent, telegramSent } = createSpies();

        stub(prisma.quoteResponse, 'findUnique', (async () => ({
            id: 'q-10',
            request: {
                serial_number: 53,
                product_service: 'Cabillas 3/8',
                company: { id: 'buyer-1', trade_name: 'Constructora Norte' },
            },
            supplier: {
                id: 'sup-1',
                trade_name: 'Hierro Total',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4249876543' }],
                users: [{ first_name: 'María', last_name: 'Gómez', email: 'maria@hierro.com' }],
            },
        })) as any);

        await service.handleNegotiationStartedAlert('conv-10', 'q-10', 'buyer-1');
        assert.equal(emailsSent.length, 1);
        assert.equal(emailsSent[0].templateKey, 'negotiation_started');
        assert.equal(emailsSent[0].to, 'maria@hierro.com');
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /Constructora Norte/);
        assert.match(telegramSent[0], /wa\.me\/584249876543/);
    });

    it('Event #5 (handleNegotiationIdleAlert): notifies turn holder and skips if newer chat message arrived', async () => {
        const { service, emailsSent, telegramSent } = createSpies();
        const t0 = new Date('2026-12-14T10:00:00.000Z');
        const tNewer = new Date('2026-12-14T11:00:00.000Z');

        const baseConv = {
            id: 'conv-20',
            status: 'active',
            last_message_date: t0,
            request: { product_service: 'Tornillos M8', serial_number: 54 },
            participant_1: {
                id: 'buyer-1',
                trade_name: 'Taller Sur',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4141111111' }],
                users: [{ first_name: 'José', last_name: 'A', email: 'jose@taller.com' }],
            },
            participant_2: {
                id: 'sup-1',
                trade_name: 'Ferretería Max',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4142222222' }],
                users: [{ first_name: 'Rosa', last_name: 'B', email: 'rosa@ferre.com' }],
            },
        };

        stub(prisma.conversation, 'findUnique', (async () => baseConv) as any);
        // buyer-1 sent last message -> supplier (sup-1 / rosa@ferre.com) must be notified
        await service.handleNegotiationIdleAlert('conv-20', 'buyer-1', t0.toISOString());
        assert.equal(emailsSent.length, 1);
        assert.equal(emailsSent[0].templateKey, 'negotiation_idle_touch1');
        assert.equal(emailsSent[0].to, 'rosa@ferre.com');
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /wa\.me\/584142222222/);

        // Newer activity -> must skip
        stub(prisma.conversation, 'findUnique', (async () => ({ ...baseConv, last_message_date: tNewer })) as any);
        await service.handleNegotiationIdleAlert('conv-20', 'buyer-1', t0.toISOString());
        assert.equal(emailsSent.length, 1);
        assert.equal(telegramSent.length, 1);
    });

    it('Event #6 (handleNegotiationStalledAlert): notifies both roles when stalled, skips in preparing_order / in_transit', async () => {
        const { service, emailsSent, telegramSent } = createSpies();
        const t0 = new Date('2026-12-12T10:00:00.000Z');

        const baseConv = {
            id: 'conv-30',
            status: 'active',
            last_message_date: t0,
            request: { product_service: 'Sacos de cemento', serial_number: 55 },
            transaction: { status: 'awaiting_payment' },
            participant_1: {
                id: 'buyer-1',
                trade_name: 'Obras CA',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4121000001' }],
                users: [{ first_name: 'Juan', last_name: 'P', email: 'juan@obras.com' }],
            },
            participant_2: {
                id: 'sup-1',
                trade_name: 'Cemento Express',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4121000002' }],
                users: [{ first_name: 'Carla', last_name: 'M', email: 'carla@cemento.com' }],
            },
        };

        stub(prisma.conversation, 'findUnique', (async () => baseConv) as any);
        await service.handleNegotiationStalledAlert('conv-30', t0.toISOString());
        assert.equal(emailsSent.length, 2);
        assert.equal(emailsSent[0].templateKey, 'negotiation_stalled_touch2');
        assert.equal(emailsSent[1].templateKey, 'negotiation_stalled_touch2');
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /584121000001/);
        assert.match(telegramSent[0], /584121000002/);

        // Payment confirmed (preparing_order) -> must skip
        stub(prisma.conversation, 'findUnique', (async () => ({ ...baseConv, transaction: { status: 'preparing_order' } })) as any);
        await service.handleNegotiationStalledAlert('conv-30', t0.toISOString());
        assert.equal(emailsSent.length, 2);
        assert.equal(telegramSent.length, 1);
    });

    it('Event #7 (handleDelayedReviewAlert): skips participant who already reviewed, skips entirely if both reviewed', async () => {
        const { service, emailsSent, telegramSent } = createSpies();

        const baseTx = {
            id: 'tx-40',
            status: 'completed',
            product_description: 'Laptops corporativas',
            buyer: {
                id: 'buyer-1',
                trade_name: 'Tech Buyer',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4143000001' }],
                users: [{ first_name: 'Diego', last_name: 'L', email: 'diego@tech.com' }],
            },
            supplier: {
                id: 'sup-1',
                trade_name: 'CompuMayor',
                contacts: [{ is_primary: true, area_code: '+58', phone_number: '4143000002' }],
                users: [{ first_name: 'Elena', last_name: 'S', email: 'elena@compu.com' }],
            },
        };

        // Buyer already reviewed -> ONLY supplier should be notified
        stub(prisma.transaction, 'findUnique', (async () => ({
            ...baseTx,
            reviews: [{ author_company_id: 'buyer-1' }],
        })) as any);

        await service.handleDelayedReviewAlert('tx-40', 'conv-40');
        assert.equal(emailsSent.length, 1);
        assert.equal(emailsSent[0].templateKey, 'review_request_delayed');
        assert.equal(emailsSent[0].to, 'elena@compu.com');
        assert.equal(telegramSent.length, 1);
        assert.match(telegramSent[0], /Proveedor sin calificar/);
        assert.match(telegramSent[0], /CompuMayor/);
        assert.doesNotMatch(telegramSent[0], /Comprador sin calificar/);
        assert.doesNotMatch(telegramSent[0], /584143000001/);

        // Both reviewed -> 0 new emails, 0 new Telegram messages
        stub(prisma.transaction, 'findUnique', (async () => ({
            ...baseTx,
            reviews: [{ author_company_id: 'buyer-1' }, { author_company_id: 'sup-1' }],
        })) as any);

        await service.handleDelayedReviewAlert('tx-40', 'conv-40');
        assert.equal(emailsSent.length, 1);
        assert.equal(telegramSent.length, 1);
    });
});

describe('operationalAlertsScheduler — Deterministic JobIds, Cancellation & Fail-Safe', () => {
    it('schedules deterministic offer jobs, cancels them cleanly, and never throws when Redis/BullMQ fails', async () => {
        const added: any[] = [];
        const removedIds: string[] = [];

        stub(notificationsQueue, 'add', (async (name: string, data: any, opts: any) => {
            added.push({ name, data, opts });
            return {} as any;
        }) as any);

        await scheduleOfferSummaryAlerts('req-99');
        assert.equal(added.length, 2);
        assert.equal(added[0].name, OPS_JOB_NAMES.OFFER_SUMMARY);
        assert.equal(added[0].opts.jobId, 'ops-offer-summary-req-99');
        assert.equal(added[1].name, OPS_JOB_NAMES.OFFER_REMINDER);
        assert.equal(added[1].opts.jobId, 'ops-offer-reminder-req-99');

        stub(notificationsQueue, 'getJob', (async (id: string) => ({
            getState: async () => 'delayed',
            remove: async () => {
                removedIds.push(id);
            },
        })) as any);

        await cancelOfferSummaryAlerts('req-99');
        assert.deepEqual(removedIds, ['ops-offer-summary-req-99', 'ops-offer-reminder-req-99']);

        // Fail-safe when Redis throws
        stub(notificationsQueue, 'add', (async () => {
            throw new Error('Redis down');
        }) as any);
        await assert.doesNotReject(() => enqueueNewRfqAlert('req-99'));
    });
});
