import Joi from "joi";
import { UseCase } from "../../../shared/application/useCase";
import {
    updateOnboardingProgressDtoRequestSchema,
    updateOnboardingProgressDtoResponseSchema,
} from "./dtos/userOnboardingStatus.dto";
import { UserOnboardingStatusRepository } from "../domain/repositories/userOnboardingStatus.repository";
import { PrismaUserOnboardingStatusRepository } from "../infrastructure/persistence/PrismaUserOnboardingStatusRepository";
import { OnboardingProgressStatus } from "../domain/entities/userOnboardingStatus.entity";

interface UpdateOnboardingProgressInput {
    user_id: string;
    company_id: string;
    module_name: string;
    status: Exclude<OnboardingProgressStatus, 'not_started'>;
    last_step?: number;
    is_replay?: boolean;
}

export class UpdateOnboardingProgressUseCase extends UseCase<UpdateOnboardingProgressInput, any> {
    protected inputSchema: Joi.Schema = updateOnboardingProgressDtoRequestSchema;
    protected outputSchema: Joi.Schema = updateOnboardingProgressDtoResponseSchema;
    private readonly repository: UserOnboardingStatusRepository;

    constructor(repository?: UserOnboardingStatusRepository) {
        super();
        this.repository = repository ?? new PrismaUserOnboardingStatusRepository();
    }

    protected async implementation(data: UpdateOnboardingProgressInput): Promise<any> {
        return this.repository.upsertProgress({
            user_id: data.user_id,
            company_id: data.company_id,
            module_name: data.module_name,
            status: data.status,
            last_step: data.last_step ?? 0,
            is_replay: data.is_replay ?? false,
        });
    }
}

