import { prisma } from '../../../shared/infrastructure/database';
import logger from '../../../shared/infrastructure/logger';
import { getFrontendUrl } from '../../../shared/application/services/frontendUrl';
import { MailgunEmailAdapter } from '../../../shared/infrastructure/notifications/mailgunEmailAdapter';
import {
    buildWhatsAppLink,
    escapeTelegramHtml,
    formatHoursLabel,
    formatPhoneDisplay,
    loadTelegramOpsConfig,
    normalizeWhatsAppDigits,
    sendTelegramOpsMessage,
} from '../../../shared/infrastructure/notifications/telegramOpsClient';

export interface CompanyContactSummary {
    companyId: string;
    tradeName: string;
    areaCode: string | null;
    phoneNumber: string | null;
    email: string | null;
    recipientName: string;
}

const EXCLUDED_STALLED_TX_STATUSES = new Set([
    'preparing_order',
    'in_transit',
    'completed',
    'canceled',
]);

export function formatRfqCode(serialNumber?: number | null): string {
    if (!serialNumber) return 'RFQ';
    return `RFQ-${String(serialNumber).padStart(5, '0')}`;
}

/**
 * Ranks matching suppliers putting those with a valid primary phone number first,
 * then caps the list to `maxSuppliers` while reporting how many remain.
 */
export function rankSuppliersForTelegram(
    suppliers: CompanyContactSummary[],
    maxSuppliers: number
): { listed: CompanyContactSummary[]; remainingCount: number } {
    const sorted = [...suppliers].sort((a, b) => {
        const aHasPhone = normalizeWhatsAppDigits(a.areaCode, a.phoneNumber) ? 1 : 0;
        const bHasPhone = normalizeWhatsAppDigits(b.areaCode, b.phoneNumber) ? 1 : 0;
        if (bHasPhone !== aHasPhone) return bHasPhone - aHasPhone;
        return a.tradeName.localeCompare(b.tradeName, 'es');
    });

    const limit = Math.max(1, maxSuppliers);
    const listed = sorted.slice(0, limit);
    const remainingCount = Math.max(0, sorted.length - listed.length);
    return { listed, remainingCount };
}

export function shouldSkipOfferSummary(params: {
    requestStatus: string;
    activeOffersCount: number;
    hasNegotiationOrAccepted: boolean;
}): boolean {
    if (params.requestStatus !== 'active') return true;
    if (params.activeOffersCount <= 0) return true;
    if (params.hasNegotiationOrAccepted) return true;
    return false;
}

export function shouldSkipStalledNegotiation(params: {
    conversationStatus: string;
    transactionStatus?: string | null;
    hasNewerActivity: boolean;
}): boolean {
    if (params.conversationStatus !== 'active') return true;
    if (params.hasNewerActivity) return true;
    if (params.transactionStatus && EXCLUDED_STALLED_TX_STATUSES.has(params.transactionStatus)) {
        return true;
    }
    return false;
}

export function buildNewRfqTelegramMessage(params: {
    rfqCode: string;
    buyerCompany: string;
    buyerUserName?: string | null;
    productService: string;
    quantity: number | string;
    unitName: string;
    categoryName: string;
    subcategoryName?: string | null;
    stateName: string;
    isDirect: boolean;
    suppliers: CompanyContactSummary[];
    maxSuppliers: number;
    rfqUrl: string;
}): string {
    const { listed, remainingCount } = rankSuppliersForTelegram(params.suppliers, params.maxSuppliers);
    const categoryLabel = params.subcategoryName
        ? `${params.categoryName} / ${params.subcategoryName}`
        : params.categoryName;

    const lines: string[] = [
        `🆕 <b>Nuevo RFQ Creado — ${escapeTelegramHtml(params.rfqCode)}</b>${params.isDirect ? ' <i>(Solicitud Directa)</i>' : ''}`,
        '',
        `🏢 <b>Comprador:</b> ${escapeTelegramHtml(params.buyerCompany)}${params.buyerUserName ? ` (${escapeTelegramHtml(params.buyerUserName)})` : ''}`,
        `📦 <b>Producto/Servicio:</b> ${escapeTelegramHtml(params.productService)} (${escapeTelegramHtml(params.quantity)} ${escapeTelegramHtml(params.unitName)})`,
        `🏷️ <b>Categoría:</b> ${escapeTelegramHtml(categoryLabel)}`,
        `📍 <b>Entrega:</b> ${escapeTelegramHtml(params.stateName)}`,
        '',
    ];

    const copyableWhatsAppText =
        `Hola! En Bitobbu acaban de publicar una nueva solicitud para "${params.productService}" ` +
        `(${params.quantity} ${params.unitName}, entrega en ${params.stateName}). ` +
        `Entra para enviar tu cotización: ${params.rfqUrl}`;

    if (listed.length === 0) {
        lines.push('🎯 <b>Posibles proveedores (Público objetivo):</b>');
        lines.push('⚠️ <i>Aún no existen proveedores registrados en esta categoría.</i>');
    } else {
        lines.push(`🎯 <b>Posibles proveedores (${listed.length}${remainingCount > 0 ? ` de ${listed.length + remainingCount}` : ''}):</b>`);
        listed.forEach((sup, idx) => {
            const phoneDisplay = formatPhoneDisplay(sup.areaCode, sup.phoneNumber);
            const waText =
                `Hola ${sup.tradeName}! En Bitobbu publicaron una solicitud de "${params.productService}" ` +
                `(${params.quantity} ${params.unitName}, entrega en ${params.stateName}). ` +
                `Cotiza aquí: ${params.rfqUrl}`;
            const waLink = buildWhatsAppLink(sup.areaCode, sup.phoneNumber, waText);
            const linkTag = waLink ? ` · <a href="${waLink}">Abrir WhatsApp</a>` : '';
            lines.push(`${idx + 1}. <b>${escapeTelegramHtml(sup.tradeName)}</b> — 📞 ${escapeTelegramHtml(phoneDisplay)}${linkTag}`);
        });
        if (remainingCount > 0) {
            lines.push(`<i>...y ${remainingCount} proveedor(es) más en esta categoría.</i>`);
        }
    }

    lines.push('');
    lines.push('📋 <b>Texto listo para copiar (WhatsApp):</b>');
    lines.push(`<pre>${escapeTelegramHtml(copyableWhatsAppText)}</pre>`);

    return lines.join('\n');
}

function extractCompanyContact(company: any): CompanyContactSummary {
    const contacts = Array.isArray(company?.contacts) ? company.contacts : [];
    // Prioritize public.company_contacts (area_code + phone_number)
    const primaryWithPhone =
        contacts.find((c: any) => c.is_primary && c.phone_number) ||
        contacts.find((c: any) => c.phone_number) ||
        contacts.find((c: any) => c.is_primary && c.whatsapp) ||
        contacts.find((c: any) => c.whatsapp) ||
        contacts.find((c: any) => c.is_primary) ||
        contacts[0];

    const user = Array.isArray(company?.users) ? company.users[0] : null;
    const phone = primaryWithPhone?.phone_number || primaryWithPhone?.whatsapp || null;
    const email = user?.email || primaryWithPhone?.corporate_email || null;
    const recipientName =
        [user?.first_name, user?.last_name].filter(Boolean).join(' ').trim() ||
        primaryWithPhone?.contact_person ||
        company?.trade_name ||
        'Equipo';

    return {
        companyId: company?.id ?? '',
        tradeName: company?.trade_name || company?.legal_name || 'Empresa',
        areaCode: primaryWithPhone?.area_code ?? null,
        phoneNumber: phone,
        email,
        recipientName,
    };
}

function formatUsd(value: number): string {
    return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function buildContactTelegramBlock(label: string, contact: CompanyContactSummary, waMessage: string): string {
    const phoneDisplay = formatPhoneDisplay(contact.areaCode, contact.phoneNumber);
    const waLink = buildWhatsAppLink(contact.areaCode, contact.phoneNumber, waMessage);
    const linkPart = waLink ? ` · <a href="${waLink}">Abrir WhatsApp</a>` : '';
    return [
        `${label}: <b>${escapeTelegramHtml(contact.tradeName)}</b> — 📞 ${escapeTelegramHtml(phoneDisplay)}${linkPart}`,
        `<pre>${escapeTelegramHtml(waMessage)}</pre>`,
    ].join('\n');
}

export class OperationalAlertsService {
    private readonly emailService: MailgunEmailAdapter;
    private readonly sendTelegram: (htmlText: string) => Promise<unknown>;

    constructor(
        emailService?: MailgunEmailAdapter,
        sendTelegram?: (htmlText: string) => Promise<unknown>
    ) {
        this.emailService = emailService ?? new MailgunEmailAdapter();
        this.sendTelegram = sendTelegram ?? sendTelegramOpsMessage;
    }

    /** Event #1 (Minuto 0): New RFQ created -> Telegram Ops with buyer + matching suppliers & primary phones. */
    async handleNewRfqAlert(requestId: string): Promise<void> {
        const request = await prisma.request.findUnique({
            where: { id: requestId },
            include: {
                company: true,
                user: { select: { first_name: true, last_name: true } },
                category: { select: { name_es: true, name_en: true } },
                subcategory: { select: { name_es: true, name_en: true } },
                state: { select: { name: true } },
                unit_of_measure: { select: { name_es: true, name_en: true } },
                target_company: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
            },
        });

        if (!request) {
            logger.warn({ requestId }, 'ops-new-rfq: request not found');
            return;
        }

        const cfg = loadTelegramOpsConfig();
        let suppliers: CompanyContactSummary[] = [];

        if (request.target_company) {
            suppliers = [extractCompanyContact(request.target_company)];
        } else if (request.category_id) {
            const matchedCompanies = await prisma.company.findMany({
                where: {
                    can_sell: true,
                    id: { not: request.company_id },
                    OR: [
                        { sector_id: request.category_id },
                        {
                            categories_of_interest: {
                                some: { category_id: request.category_id },
                            },
                        },
                    ],
                },
                include: {
                    contacts: true,
                    users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                },
                take: 100,
            });
            suppliers = matchedCompanies.map(extractCompanyContact);
        }

        const frontendUrl = getFrontendUrl();
        const rfqUrl = `${frontendUrl}/prospects/${request.id}`;
        const buyerUserName = [request.user?.first_name, request.user?.last_name].filter(Boolean).join(' ').trim() || null;

        const message = buildNewRfqTelegramMessage({
            rfqCode: formatRfqCode(request.serial_number),
            buyerCompany: request.company?.trade_name || 'Comprador',
            buyerUserName,
            productService: request.product_service,
            quantity: Number(request.quantity),
            unitName: request.unit_of_measure?.name_es || request.unit_of_measure?.name_en || 'Unidades',
            categoryName: request.category?.name_es || request.category?.name_en || 'General',
            subcategoryName: request.subcategory?.name_es || request.subcategory?.name_en || null,
            stateName: request.state?.name || 'Venezuela',
            isDirect: Boolean(request.target_company_id),
            suppliers,
            maxSuppliers: cfg.maxSuppliers,
            rfqUrl,
        });

        await this.sendTelegram(message);
    }

    /** Events #2 & #3: Grouped Offer Summary (1h) and Reminder (6h) for Buyer. */
    async handleOfferSummaryAlert(requestId: string, kind: 'summary' | 'reminder'): Promise<void> {
        const request = await prisma.request.findUnique({
            where: { id: requestId },
            include: {
                company: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
                quote_responses: {
                    where: { status: { notIn: ['rejected', 'expired'] } },
                    select: {
                        id: true,
                        status: true,
                        unit_price_usd: true,
                        total_amount_usd: true,
                        delivery_time: true,
                    },
                },
                conversations: {
                    where: { status: { in: ['active', 'pending_review', 'completed'] } },
                    select: { id: true },
                    take: 1,
                },
            },
        });

        if (!request) return;

        const hasNegotiationOrAccepted =
            request.conversations.length > 0 ||
            request.quote_responses.some((q) => q.status === 'negotiating' || q.status === 'accepted');

        if (
            shouldSkipOfferSummary({
                requestStatus: request.status,
                activeOffersCount: request.quote_responses.length,
                hasNegotiationOrAccepted,
            })
        ) {
            logger.debug({ requestId, kind }, 'Skipping offer summary alert due to stop condition');
            return;
        }

        const buyer = extractCompanyContact(request.company);
        const offersCount = request.quote_responses.length;
        const unitPrices = request.quote_responses
            .map((q) => Number(q.unit_price_usd))
            .filter((n) => Number.isFinite(n) && n > 0);
        const bestPrice = unitPrices.length > 0 ? formatUsd(Math.min(...unitPrices)) : 'Ver en plataforma';
        const fastestDelivery =
            request.quote_responses.find((q) => q.delivery_time?.trim())?.delivery_time?.trim() || 'A convenir';

        const frontendUrl = getFrontendUrl();
        const ctaUrl = `${frontendUrl}/Requests/${request.id}/summary`;
        const rfqCode = formatRfqCode(request.serial_number);

        // 1. Send Mailgun email (Ticket #79)
        if (buyer.email) {
            const templateKey = kind === 'summary' ? 'rfq_offers_summary' : 'rfq_offers_reminder';
            const subject =
                kind === 'summary'
                    ? `Tienes ${offersCount} cotizaciones nuevas para "${request.product_service}"`
                    : `Tus ${offersCount} cotizaciones de "${request.product_service}" siguen esperando`;

            await this.emailService.sendTemplate({
                to: buyer.email,
                templateKey,
                subject,
                variables: {
                    recipient_name: buyer.recipientName,
                    offers_count: String(offersCount),
                    request_name: request.product_service,
                    best_price: bestPrice,
                    fastest_delivery: fastestDelivery,
                    cta_url: ctaUrl,
                },
            });
        }

        // 2. Send Telegram Ops alert for WhatsApp follow-up (Ticket #66)
        const waText =
            kind === 'summary'
                ? `Hola ${buyer.recipientName}! Ya tienes ${offersCount} cotizaciones nuevas para "${request.product_service}" en Bitobbu (desde ${bestPrice}). Compáralas aquí: ${ctaUrl}`
                : `Hola ${buyer.recipientName}! Tus ${offersCount} cotizaciones de "${request.product_service}" siguen disponibles en Bitobbu (desde ${bestPrice}). Revísalas antes de que cambie el stock: ${ctaUrl}`;

        const header =
            kind === 'summary'
                ? `📊 <b>Resumen de Ofertas — ${escapeTelegramHtml(rfqCode)}</b>`
                : `⏰ <b>Recordatorio Ofertas Sin Responder — ${escapeTelegramHtml(rfqCode)}</b>`;

        const tgText = [
            header,
            `📦 <b>Solicitud:</b> ${escapeTelegramHtml(request.product_service)} (${offersCount} ofertas · mejor precio ${escapeTelegramHtml(bestPrice)})`,
            '',
            buildContactTelegramBlock('🏢 <b>Comprador</b>', buyer, waText),
        ].join('\n');

        await this.sendTelegram(tgText);
    }

    /** Event #4 (Minuto 0): Buyer started negotiation -> Supplier (Mailgun + Telegram Ops). */
    async handleNegotiationStartedAlert(
        conversationId: string,
        quoteResponseId: string,
        _actorCompanyId: string
    ): Promise<void> {
        const quote = await prisma.quoteResponse.findUnique({
            where: { id: quoteResponseId },
            include: {
                request: {
                    include: {
                        company: { select: { id: true, trade_name: true, legal_name: true } },
                    },
                },
                supplier: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
            },
        });

        if (!quote || !quote.request) return;

        const supplier = extractCompanyContact(quote.supplier);
        const buyerName = quote.request.company?.trade_name || 'Un comprador';
        const requestName = quote.request.product_service;
        const rfqCode = formatRfqCode(quote.request.serial_number);
        const ctaUrl = `${getFrontendUrl()}/Chat/${conversationId}`;

        // 1. Send Mailgun email
        if (supplier.email) {
            await this.emailService.sendTemplate({
                to: supplier.email,
                templateKey: 'negotiation_started',
                subject: `${buyerName} quiere negociar tu oferta de "${requestName}"`,
                variables: {
                    recipient_name: supplier.recipientName,
                    buyer_name: buyerName,
                    request_name: requestName,
                    cta_url: ctaUrl,
                },
            });
        }

        // 2. Send Telegram Ops alert
        const waText = `Hola ${supplier.recipientName}! ¡Buenas noticias! ${buyerName} seleccionó tu oferta de "${requestName}" en Bitobbu y quiere negociar contigo. Entra al chat aquí: ${ctaUrl}`;
        const tgText = [
            `💬 <b>Negociación Iniciada — ${escapeTelegramHtml(rfqCode)}</b>`,
            `🏢 <b>Comprador:</b> ${escapeTelegramHtml(buyerName)}`,
            `📦 <b>Producto:</b> ${escapeTelegramHtml(requestName)}`,
            '',
            buildContactTelegramBlock('🏪 <b>Proveedor</b>', supplier, waText),
        ].join('\n');

        await this.sendTelegram(tgText);
    }

    /** Event #5 (Toque 1): Negotiation idle without reply -> Turn holder (Mailgun + Telegram Ops). */
    async handleNegotiationIdleAlert(
        conversationId: string,
        expectedLastSenderId: string,
        expectedActivityIso: string
    ): Promise<void> {
        const conversation = await prisma.conversation.findUnique({
            where: { id: conversationId },
            include: {
                request: { select: { product_service: true, serial_number: true, company_id: true } },
                participant_1: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
                participant_2: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
            },
        });

        if (!conversation || conversation.status !== 'active') return;

        // Stop if there was newer activity after the scheduled message
        const expectedTs = new Date(expectedActivityIso).getTime();
        const actualTs = conversation.last_message_date ? conversation.last_message_date.getTime() : 0;
        if (actualTs > expectedTs + 1500) {
            logger.debug({ conversationId }, 'Skipping negotiation idle alert: newer activity detected');
            return;
        }

        const p1 = extractCompanyContact(conversation.participant_1);
        const p2 = extractCompanyContact(conversation.participant_2);
        const target = expectedLastSenderId === p1.companyId ? p2 : p1;
        const counterparty = expectedLastSenderId === p1.companyId ? p1 : p2;

        const cfg = loadTelegramOpsConfig();
        const idleLabel = formatHoursLabel(cfg.negotiationIdleDelayHours);
        const requestName = conversation.request?.product_service || 'tu solicitud';
        const rfqCode = formatRfqCode(conversation.request?.serial_number);
        const ctaUrl = `${getFrontendUrl()}/Chat/${conversation.id}`;
        const buyerCompanyId = conversation.request?.company_id;
        const targetRole = buyerCompanyId && target.companyId === buyerCompanyId ? 'Comprador' : 'Proveedor';
        const counterpartyRole = targetRole === 'Comprador' ? 'Proveedor' : 'Comprador';

        if (target.email) {
            await this.emailService.sendTemplate({
                to: target.email,
                templateKey: 'negotiation_idle_touch1',
                subject: `Tienes una negociación pendiente por "${requestName}"`,
                variables: {
                    recipient_name: target.recipientName,
                    request_name: requestName,
                    counterparty_name: counterparty.tradeName,
                    idle_time_label: idleLabel,
                    cta_url: ctaUrl,
                },
            });
        }

        const waText = `Hola ${target.recipientName}! Tu negociación por "${requestName}" en Bitobbu lleva ${idleLabel} sin respuesta y ${counterparty.tradeName} está esperando. Retómala aquí: ${ctaUrl}`;
        const tgText = [
            `⏳ <b>Negociación Sin Respuesta (${escapeTelegramHtml(idleLabel)}) — ${escapeTelegramHtml(rfqCode)}</b>`,
            `📦 <b>Producto:</b> ${escapeTelegramHtml(requestName)}`,
            `🤝 <b>Esperando respuesta de (${targetRole}):</b> ${escapeTelegramHtml(target.tradeName)} (${counterpartyRole}: ${escapeTelegramHtml(counterparty.tradeName)})`,
            '',
            buildContactTelegramBlock(`👤 <b>Turno pendiente (${targetRole})</b>`, target, waText),
        ].join('\n');

        await this.sendTelegram(tgText);
    }

    /** Event #6 (Toque 2): Stalled negotiation -> Both roles (excludes preparing_order / in_transit). */
    async handleNegotiationStalledAlert(conversationId: string, expectedActivityIso: string): Promise<void> {
        const conversation = await prisma.conversation.findUnique({
            where: { id: conversationId },
            include: {
                request: { select: { product_service: true, serial_number: true, company_id: true } },
                transaction: { select: { status: true } },
                participant_1: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
                participant_2: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
            },
        });

        if (!conversation) return;

        const expectedTs = new Date(expectedActivityIso).getTime();
        const actualTs = conversation.last_message_date ? conversation.last_message_date.getTime() : 0;
        if (
            shouldSkipStalledNegotiation({
                conversationStatus: conversation.status,
                transactionStatus: conversation.transaction?.status ?? null,
                hasNewerActivity: actualTs > expectedTs + 1500,
            })
        ) {
            logger.debug({ conversationId }, 'Skipping stalled negotiation alert due to stop condition');
            return;
        }

        const p1 = extractCompanyContact(conversation.participant_1);
        const p2 = extractCompanyContact(conversation.participant_2);
        const cfg = loadTelegramOpsConfig();
        const stalledLabel = formatHoursLabel(cfg.negotiationStalledDelayHours);
        const requestName = conversation.request?.product_service || 'tu solicitud';
        const rfqCode = formatRfqCode(conversation.request?.serial_number);
        const ctaUrl = `${getFrontendUrl()}/Chat/${conversation.id}`;

        const buyerCompanyId = conversation.request?.company_id;
        const pairs: Array<{ roleLabel: string; target: CompanyContactSummary; counterparty: CompanyContactSummary }> = [
            {
                roleLabel: buyerCompanyId && p1.companyId === buyerCompanyId ? '🏢 <b>Comprador</b>' : '🏪 <b>Proveedor</b>',
                target: p1,
                counterparty: p2,
            },
            {
                roleLabel: buyerCompanyId && p2.companyId === buyerCompanyId ? '🏢 <b>Comprador</b>' : '🏪 <b>Proveedor</b>',
                target: p2,
                counterparty: p1,
            },
        ];

        const tgBlocks: string[] = [];
        for (const { roleLabel, target, counterparty } of pairs) {
            if (target.email) {
                await this.emailService.sendTemplate({
                    to: target.email,
                    templateKey: 'negotiation_stalled_touch2',
                    subject: `¿Seguimos adelante con "${requestName}"?`,
                    variables: {
                        recipient_name: target.recipientName,
                        counterparty_name: counterparty.tradeName,
                        request_name: requestName,
                        stalled_time_label: stalledLabel,
                        cta_url: ctaUrl,
                    },
                });
            }

            const waText = `Hola ${target.recipientName}! Notamos que tu negociación con ${counterparty.tradeName} por "${requestName}" lleva ${stalledLabel} sin avance en Bitobbu. ¿Desean retomarla o cerrarla? Entra aquí: ${ctaUrl}`;
            tgBlocks.push(buildContactTelegramBlock(roleLabel, target, waText));
        }

        const tgText = [
            `🚨 <b>Negociación Estancada (${escapeTelegramHtml(stalledLabel)}) — ${escapeTelegramHtml(rfqCode)}</b>`,
            `📦 <b>Producto:</b> ${escapeTelegramHtml(requestName)}`,
            '',
            ...tgBlocks,
        ].join('\n\n');

        await this.sendTelegram(tgText);
    }

    /** Event #7 (Diferida): Review reminder post-close -> Only for participants who haven't submitted a review. */
    async handleDelayedReviewAlert(transactionId: string, conversationId: string): Promise<void> {
        const transaction = await prisma.transaction.findUnique({
            where: { id: transactionId },
            include: {
                buyer: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
                supplier: {
                    include: {
                        contacts: true,
                        users: { take: 1, select: { first_name: true, last_name: true, email: true } },
                    },
                },
                reviews: {
                    where: { review_status: 'submitted' },
                    select: { author_company_id: true },
                },
            },
        });

        if (!transaction || transaction.status === 'canceled') return;

        const submittedAuthors = new Set(transaction.reviews.map((r) => r.author_company_id));
        const buyer = extractCompanyContact(transaction.buyer);
        const supplier = extractCompanyContact(transaction.supplier);

        const pendingTargets: Array<{ roleLabel: string; target: CompanyContactSummary; counterparty: CompanyContactSummary }> = [];
        if (!submittedAuthors.has(buyer.companyId)) {
            pendingTargets.push({ roleLabel: 'Comprador', target: buyer, counterparty: supplier });
        }
        if (!submittedAuthors.has(supplier.companyId)) {
            pendingTargets.push({ roleLabel: 'Proveedor', target: supplier, counterparty: buyer });
        }

        if (pendingTargets.length === 0) {
            logger.debug({ transactionId }, 'Skipping delayed review alert: both parties already reviewed');
            return;
        }

        const requestName = transaction.product_description || 'tu operación';
        const ctaUrl = `${getFrontendUrl()}/Chat/${conversationId}`;
        const tgBlocks: string[] = [];

        for (const { roleLabel, target, counterparty } of pendingTargets) {
            if (target.email) {
                await this.emailService.sendTemplate({
                    to: target.email,
                    templateKey: 'review_request_delayed',
                    subject: `¿Cómo te fue negociando con ${counterparty.tradeName}? ⭐`,
                    variables: {
                        recipient_name: target.recipientName,
                        request_name: requestName,
                        counterparty_name: counterparty.tradeName,
                        cta_url: ctaUrl,
                    },
                });
            }

            const waText = `Hola ${target.recipientName}! ¡Felicidades por cerrar tu operación de "${requestName}" en Bitobbu! ¿Nos ayudas dejando una calificación rápida de 30 segundos para ${counterparty.tradeName}? Entra aquí: ${ctaUrl}`;
            tgBlocks.push(buildContactTelegramBlock(`⭐ <b>${roleLabel} sin calificar</b>`, target, waText));
        }

        const tgText = [
            `⭐ <b>Solicitud de Reseña Pendiente</b>`,
            `📦 <b>Operación:</b> ${escapeTelegramHtml(requestName)}`,
            '',
            ...tgBlocks,
        ].join('\n\n');

        await this.sendTelegram(tgText);
    }
}
