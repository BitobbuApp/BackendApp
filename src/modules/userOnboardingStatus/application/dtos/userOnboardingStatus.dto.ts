import Joi from "joi";

const onboardingStatusItemSchema = Joi.object({
    id: Joi.string().required(),
    user_id: Joi.string().uuid().required(),
    company_id: Joi.string().uuid().required(),
    module_name: Joi.string().required(),
    has_completed_tutorial: Joi.boolean().required(),
    status: Joi.string().valid("not_started", "in_progress", "skipped", "completed").required(),
    last_step: Joi.number().integer().min(0).required(),
    replay_count: Joi.number().integer().min(0).required(),
    dismissed_at: Joi.date().allow(null),
    completed_at: Joi.date().allow(null),
}).options({ stripUnknown: true });

export const getOnboardingStatusDtoResponseSchema = Joi.array()
    .items(onboardingStatusItemSchema)
    .required()
    .options({ stripUnknown: true });

export const completeOnboardingDtoRequestSchema = Joi.object({
    module_name: Joi.string().trim().min(1).max(100).required(),
    user_id: Joi.string().uuid().required(),
    company_id: Joi.string().uuid().required(),
});

export const completeOnboardingDtoResponseSchema = onboardingStatusItemSchema;

export const updateOnboardingProgressDtoRequestSchema = Joi.object({
    module_name: Joi.string().trim().min(1).max(100).required(),
    status: Joi.string().valid("in_progress", "skipped", "completed").required(),
    last_step: Joi.number().integer().min(0).max(100).default(0),
    is_replay: Joi.boolean().default(false),
    user_id: Joi.string().uuid().required(),
    company_id: Joi.string().uuid().required(),
}).options({ stripUnknown: true });

export const updateOnboardingProgressDtoResponseSchema = onboardingStatusItemSchema;
