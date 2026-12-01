import Joi from 'joi';

export const createCompanyDtoRequestSchema = Joi.object({
    trade_name: Joi.string().max(200).required(),
    legal_name: Joi.string().max(200).allow(null, '').optional(),
    tax_id: Joi.string().max(20).allow(null, '').optional(),
    bio: Joi.string().allow(null, '').optional(),
    logo_url: Joi.string().allow(null, '').uri().optional(),
    sector_id: Joi.number().integer().min(1).allow(null).optional(),
    company_type_id: Joi.number().integer().min(1).allow(null).optional(),
    can_buy: Joi.boolean().default(false),
    can_sell: Joi.boolean().default(false),
    founding_year: Joi.number().integer().min(1800).max(new Date().getFullYear()).allow(null).optional(),
    monthly_transactions_id: Joi.string().uuid().allow(null, '').optional(),
    company_size_id: Joi.string().uuid().allow(null, '').optional(),

    // Flat mapping for Locations
    country_id: Joi.number().integer().min(1).allow(null).optional(),
    state_id: Joi.number().integer().min(1).allow(null).optional(),
    city_id: Joi.number().integer().min(1).allow(null).optional(),
    tax_address: Joi.string().allow(null, '').optional(),
    national_coverage: Joi.boolean().default(false),

    // Flat mapping for Contacts
    contact_person: Joi.string().max(200).allow(null, '').optional(),
    contact_role: Joi.string().max(100).allow(null, '').optional(),
    area_code: Joi.string().trim().max(10).allow(null, '').optional(),
    phone_number: Joi.string().trim().max(20).allow(null, '').optional(),
    whatsapp: Joi.string().max(20).allow(null, '').optional(),
    corporate_email: Joi.string().allow(null, '').email().optional(),

    // Flat mapping for Commercial Profile
    retention_agent: Joi.boolean().default(false),
    works_with_credit: Joi.boolean().default(false),

    // Flat mapping for Settings
    email_notifications: Joi.boolean().default(true),
    web_notifications: Joi.boolean().default(true),
    whatsapp_notifications: Joi.boolean().default(false),

    // Arrays
    payment_method_ids: Joi.array().items(Joi.number().integer().min(1)).default([]),
    interest_category_ids: Joi.array().items(Joi.number().integer().min(1)).default([]),
    // Their parent categories are added to interest_category_ids automatically
    interest_subcategory_ids: Joi.array().items(Joi.number().integer().min(1)).unique().default([]),
    creatorId: Joi.string().uuid().optional()
});

export const createCompanyDtoResponseSchema = Joi.object({
    id: Joi.string().required(),
    trade_name: Joi.string().required(),
    legal_name: Joi.string().allow(null, ''),
    tax_id: Joi.string().allow(null, ''),
    sector: Joi.string().allow(null, ''),
    logo_url: Joi.string().allow(null, ''),
    created_at: Joi.date().required()
}).options({ stripUnknown: true });

export const updateCompanyDtoRequestSchema = Joi.object({
    trade_name: Joi.string().max(200),
    legal_name: Joi.string().max(200).allow(null, '').optional(),
    tax_id: Joi.string().max(20).allow(null, '').optional(),
    bio: Joi.string().allow(null, '').optional(),
    logo_url: Joi.string().allow(null, '').uri().optional(),
    sector_id: Joi.number().integer().min(1).allow(null).optional(),
    company_type_id: Joi.number().integer().min(1).allow(null).optional(),
    can_buy: Joi.boolean(),
    can_sell: Joi.boolean(),
    founding_year: Joi.number().integer().min(1800).max(new Date().getFullYear()).allow(null).optional(),
    monthly_transactions_id: Joi.string().uuid().allow(null, '').optional(),
    company_size_id: Joi.string().uuid().allow(null, '').optional(),

    // Flat mapping for Locations
    country_id: Joi.number().integer().min(1).allow(null).optional(),
    state_id: Joi.number().integer().min(1).allow(null).optional(),
    city_id: Joi.number().integer().min(1).allow(null).optional(),
    tax_address: Joi.string().allow(null, '').optional(),
    national_coverage: Joi.boolean(),

    // Flat mapping for Contacts
    contact_person: Joi.string().max(200).allow(null, '').optional(),
    contact_role: Joi.string().max(100).allow(null, '').optional(),
    area_code: Joi.string().trim().max(10).allow(null, '').optional(),
    phone_number: Joi.string().trim().max(20).allow(null, '').optional(),
    whatsapp: Joi.string().max(20).allow(null, '').optional(),
    corporate_email: Joi.string().allow(null, '').email().optional(),

    // Flat mapping for Commercial Profile
    retention_agent: Joi.boolean(),
    works_with_credit: Joi.boolean(),

    // Flat mapping for Settings
    email_notifications: Joi.boolean(),
    web_notifications: Joi.boolean(),
    whatsapp_notifications: Joi.boolean(),

    // Arrays
    payment_method_ids: Joi.array().items(Joi.number().integer().min(1)),
    interest_category_ids: Joi.array().items(Joi.number().integer().min(1)),
    // Their parent categories are added to interest_category_ids automatically
    interest_subcategory_ids: Joi.array().items(Joi.number().integer().min(1)).unique(),

    // Social media links
    social_media_links: Joi.array().items(
        Joi.object({
            platform: Joi.string().valid('instagram', 'tiktok', 'facebook', 'website', 'google_business', 'linkedin', 'twitter').required(),
            url: Joi.string().uri().allow('', null).optional()
        })
    ).optional(),

    // File uploads (multipart)
    rawFiles: Joi.any().optional()
}).min(1).options({ stripUnknown: true });

export const companyWithRelationsSchema = Joi.object({
    id: Joi.string().required(),
    trade_name: Joi.string().required(),
    legal_name: Joi.string().allow(null, ''),
    tax_id: Joi.string().allow(null, ''),
    sector: Joi.string().allow(null, ''),
    company_type: Joi.string().allow(null, ''),
    can_buy: Joi.boolean(),
    can_sell: Joi.boolean(),
    is_founder_badge: Joi.boolean(),
    founding_year: Joi.number().integer().allow(null).optional(),
    monthly_transactions_id: Joi.string().allow(null, ''),
    company_size_id: Joi.string().allow(null, ''),
    logo_url: Joi.string().allow(null, ''),
    bio: Joi.string().allow(null, ''),
    average_rating: Joi.number().allow(null),
    transaction_count: Joi.number(),
    review_count: Joi.number(),
    product_count: Joi.number().min(0).optional(),
    locations: Joi.array().items(Joi.object({
        id: Joi.string().required(),
        country_id: Joi.number().integer().allow(null),
        state_id: Joi.number().integer().allow(null),
        city_id: Joi.number().integer().allow(null),
        tax_address: Joi.string().allow(null, ''),
        national_coverage: Joi.boolean(),
        is_main_headquarters: Joi.boolean(),
        country: Joi.object({
            id: Joi.number().integer().required(),
            name: Joi.string().required(),
            iso_code: Joi.string().required(),
        }).allow(null).optional(),
        state: Joi.object({
            id: Joi.number().integer().required(),
            name: Joi.string().required(),
            code: Joi.string().allow(null, ''),
        }).allow(null).optional(),
        city: Joi.object({
            id: Joi.number().integer().required(),
            name: Joi.string().required(),
        }).allow(null).optional(),
    })).optional(),
    contacts: Joi.array().items(Joi.object({
        id: Joi.string().required(),
        contact_person: Joi.string().allow(null, ''),
        position: Joi.string().allow(null, ''),
        area_code: Joi.string().allow(null, ''),
        phone_number: Joi.string().allow(null, ''),
        whatsapp: Joi.string().allow(null, ''),
        corporate_email: Joi.string().allow(null, ''),
        is_primary: Joi.boolean(),
    })).optional(),
    commercial_profile: Joi.object({
        retention_agent: Joi.boolean(),
        works_with_credit: Joi.boolean(),
    }).allow(null).optional(),
    settings: Joi.object({
        email_notifications: Joi.boolean(),
        web_notifications: Joi.boolean(),
    }).allow(null).optional(),
    payment_methods: Joi.array().items(Joi.object({
        id: Joi.number().integer().required(),
        name: Joi.string().required(),
    })).optional(),
    categories_of_interest: Joi.array().items(Joi.object({
        id: Joi.number().integer().required(),
        name: Joi.string().required(),
    })).optional(),
    // Active subcategories only (links to inactive ones are kept but hidden)
    subcategories_of_interest: Joi.array().items(Joi.object({
        id: Joi.number().integer().required(),
        name: Joi.string().required(),
        category_id: Joi.number().integer().required(),
    })).optional(),
    verification_info: Joi.object({
        status: Joi.string().required(),
        rejection_reason: Joi.string().allow(null, '').optional(),
        verified_at: Joi.date().allow(null).optional(),
        documents: Joi.array().items(Joi.object({
            id: Joi.string().required(),
            type_id: Joi.number().integer().required(),
            type_name: Joi.string().allow(null, '').optional(),
            url: Joi.string().uri().required(),
            status: Joi.string().required(),
            notes: Joi.string().allow(null, '').optional(),
            created_at: Joi.date().required(),
            reviewed_at: Joi.date().allow(null).optional()
        })).default([])
    }).allow(null).optional(),
    social_media: Joi.array().items(Joi.object({
        id: Joi.string().required(),
        platform: Joi.string().required(),
        url: Joi.string().required(),
    })).optional(),
    created_at: Joi.date().required(),
    updated_at: Joi.date().allow(null),
}).options({ stripUnknown: true });

export const listCompaniesDtoResponseSchema = Joi.object({
    data: Joi.array().items(companyWithRelationsSchema).required(),
    total: Joi.number().integer().min(0).required(),
    page: Joi.number().integer().min(1).required(),
    limit: Joi.number().integer().min(1).required(),
}).options({ stripUnknown: true });
