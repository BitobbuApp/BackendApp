export type SettingType = 'string' | 'number' | 'boolean' | 'json';

export interface SettingDefinition {
    key: string;
    group: 'email' | 'telegram' | 'telegram_ops' | 'storage' | 'app' | 'limits' | 'features' | 'plans' | 'payments' | 'marketing';
    type: SettingType;
    default?: unknown;
    secret?: boolean;
    /** Extra format check applied when a value is saved (string settings only). */
    pattern?: RegExp;
    /** Safe to expose through the unauthenticated /metadata/settings endpoint. */
    public?: boolean;
    description?: string;
}

const def = (d: SettingDefinition) => d;

export const SETTINGS_REGISTRY: SettingDefinition[] = [
    // email
    def({ key: 'email.enabled', group: 'email', type: 'boolean', default: false, description: 'Habilita el envío de correos' }),
    def({ key: 'email.from_address', group: 'email', type: 'string', default: 'no-reply@bitobbu.com' }),
    def({ key: 'email.from_name', group: 'email', type: 'string', default: 'Bitobbu' }),
    def({ key: 'email.mailgun.api_key', group: 'email', type: 'string', secret: true }),
    def({ key: 'email.mailgun.domain', group: 'email', type: 'string' }),
    def({ key: 'email.template.welcome', group: 'email', type: 'string', default: '' }),
    def({ key: 'email.template.password_reset', group: 'email', type: 'string', default: '' }),
    def({ key: 'email.template.verification', group: 'email', type: 'string', default: '' }),
    // telegram
    def({ key: 'telegram.alerts_enabled', group: 'telegram', type: 'boolean', default: false }),
    def({ key: 'telegram.bot_token', group: 'telegram', type: 'string', secret: true }),
    def({ key: 'telegram.chat_id', group: 'telegram', type: 'string' }),
    def({ key: 'telegram.min_level', group: 'telegram', type: 'string', default: 'error', description: 'error | critical' }),
    def({ key: 'telegram.environments', group: 'telegram', type: 'json', default: [], description: 'Lista de entornos que envían alertas' }),
    // telegram_ops (Bot Operativo B2B — RFQs, seguimiento y recordatorios WhatsApp)
    def({ key: 'telegram_ops.enabled', group: 'telegram_ops', type: 'boolean', default: false, description: 'Enciende o apaga las notificaciones operativas de RFQs y negociaciones hacia Telegram' }),
    def({ key: 'telegram_ops.bot_token', group: 'telegram_ops', type: 'string', secret: true, description: 'Token del Bot de Telegram dedicado a operaciones B2B' }),
    def({ key: 'telegram_ops.chat_id', group: 'telegram_ops', type: 'string', default: '', description: 'ID del chat, grupo o canal de Telegram donde se reciben las alertas operativas' }),
    def({ key: 'telegram_ops.environments', group: 'telegram_ops', type: 'json', default: ['development', 'production'], description: 'Lista de entornos que envían alertas operativas (ej. ["development", "production"])' }),
    def({ key: 'telegram_ops.max_suppliers', group: 'telegram_ops', type: 'number', default: 20, description: 'Máximo de posibles proveedores listados en la alerta de nuevo RFQ' }),
    def({ key: 'telegram_ops.offers_summary_delay_hours', group: 'telegram_ops', type: 'number', default: 1, description: 'Horas tras la primera cotización para enviar el resumen agrupado al comprador' }),
    def({ key: 'telegram_ops.offers_reminder_delay_hours', group: 'telegram_ops', type: 'number', default: 6, description: 'Horas tras la primera cotización para enviar el recordatorio de ofertas sin responder' }),
    def({ key: 'telegram_ops.negotiation_idle_delay_hours', group: 'telegram_ops', type: 'number', default: 4, description: 'Horas sin actividad en el chat para disparar el Toque 1 de negociación' }),
    def({ key: 'telegram_ops.negotiation_stalled_delay_hours', group: 'telegram_ops', type: 'number', default: 48, description: 'Horas sin avance ni mensajes para disparar el Toque 2 de negociación estancada' }),
    def({ key: 'telegram_ops.review_request_delay_hours', group: 'telegram_ops', type: 'number', default: 4, description: 'Horas tras confirmar entrega/cierre para solicitar reseña si aún no calificó' }),
    // storage
    def({ key: 'storage.s3.region', group: 'storage', type: 'string' }),
    def({ key: 'storage.s3.endpoint', group: 'storage', type: 'string' }),
    def({ key: 'storage.s3.bucket', group: 'storage', type: 'string' }),
    def({ key: 'storage.s3.access_key_id', group: 'storage', type: 'string', secret: true }),
    def({ key: 'storage.s3.secret_access_key', group: 'storage', type: 'string', secret: true }),
    def({ key: 'storage.public_url', group: 'storage', type: 'string', public: true }),
    // app
    def({ key: 'app.frontend_url', group: 'app', type: 'string' }),
    def({ key: 'app.totp_issuer', group: 'app', type: 'string', default: 'Bitobbu' }),
    def({ key: 'app.password_reset_ttl_minutes', group: 'app', type: 'number', default: 20 }),
    def({ key: 'app.bcrypt_cost', group: 'app', type: 'number', default: 12 }),
    def({ key: 'app.log_level', group: 'app', type: 'string', default: 'info' }),
    // limits
    def({ key: 'limits.login_max_per_email_ip', group: 'limits', type: 'number', default: 5 }),
    def({ key: 'limits.login_max_per_ip', group: 'limits', type: 'number', default: 30 }),
    def({ key: 'limits.max_2fa_failures_per_hour', group: 'limits', type: 'number', default: 10 }),
    def({ key: 'limits.max_failures_per_mfa_token', group: 'limits', type: 'number', default: 5 }),
    def({ key: 'limits.reset_token_max_attempts', group: 'limits', type: 'number', default: 5 }),
    def({ key: 'limits.upload_max_bytes', group: 'limits', type: 'number', default: 5 * 1024 * 1024 }),
    def({ key: 'limits.jwt_session_ttl', group: 'limits', type: 'string', default: '1h' }),
    def({ key: 'limits.jwt_step_ttl', group: 'limits', type: 'string', default: '5m' }),
    // features
    def({ key: 'features.maintenance_mode', group: 'features', type: 'boolean', default: false, public: true, description: 'Muestra modo mantenimiento en los clientes' }),
    // plans
    def({ key: 'plans.free_unlimited_until', group: 'plans', type: 'string', default: '', pattern: /^(d{4}-d{2}-d{2})?$/, description: 'Fecha (AAAA-MM-DD) hasta la que el plan Gratis no tiene límites. Vacío = Gratis con límites' }),
    def({ key: 'plans.usage_timezone', group: 'plans', type: 'string', default: 'America/Caracas', description: 'Zona horaria que define el mes de las cuotas' }),
    def({ key: 'plans.grace_days', group: 'plans', type: 'number', default: 3, description: 'Días tras vencer un plan pago antes de volver a Gratis' }),
    def({ key: 'plans.expiry_notice_days', group: 'plans', type: 'number', default: 3, description: 'Días antes del vencimiento en que se avisa a la empresa' }),
    // payments (pago movil destination shown to companies)
    def({ key: 'payments.enabled', group: 'payments', type: 'boolean', default: false, description: 'Permite que las empresas reporten pagos de planes. Apagado: no se aceptan reportes nuevos' }),
    def({ key: 'payments.pago_movil.bank', group: 'payments', type: 'string', default: '', description: 'Banco receptor del pago móvil (código y nombre)' }),
    def({ key: 'payments.pago_movil.phone', group: 'payments', type: 'string', default: '', description: 'Teléfono receptor del pago móvil' }),
    def({ key: 'payments.pago_movil.document_id', group: 'payments', type: 'string', default: '', description: 'Cédula o RIF del receptor' }),
    def({ key: 'payments.pago_movil.holder_name', group: 'payments', type: 'string', default: '', description: 'Titular de la cuenta' }),
    // marketing & analytics (server-side conversion providers, e.g. Meta CAPI)
    def({ key: 'marketing.enabled', group: 'marketing', type: 'boolean', default: false, description: 'Interruptor maestro: habilita el envío de eventos de conversión desde el backend' }),
    def({ key: 'marketing.meta.enabled', group: 'marketing', type: 'boolean', default: false, description: 'Habilita el envío de eventos hacia Meta Conversions API (CAPI)' }),
    def({ key: 'marketing.meta.pixel_id', group: 'marketing', type: 'string', default: '', pattern: /^(\d+)?$/, description: 'ID del Pixel / Dataset de Meta (solo dígitos)' }),
    def({ key: 'marketing.meta.access_token', group: 'marketing', type: 'string', secret: true, description: 'Access Token de Meta Conversions API' }),
    def({ key: 'marketing.meta.api_version', group: 'marketing', type: 'string', default: 'v19.0', pattern: /^v\d+\.\d+$/, description: 'Versión de Meta Graph API (ej. v19.0)' }),
    def({ key: 'marketing.meta.test_event_code', group: 'marketing', type: 'string', default: '', description: 'Código opcional de Test Events de Meta (vacío en producción)' }),
];

export const REGISTRY_BY_KEY = new Map(SETTINGS_REGISTRY.map((d) => [d.key, d]));
