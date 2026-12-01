import { OnboardingProgressStatus, UserOnboardingStatus } from "../entities/userOnboardingStatus.entity";

export interface UpsertOnboardingProgressData {
    user_id: string;
    company_id: string;
    module_name: string;
    status: Exclude<OnboardingProgressStatus, 'not_started'>;
    last_step: number;
    is_replay?: boolean;
}

export interface UserOnboardingStatusRepository {
    findByUserAndCompany(userId: string, companyId: string): Promise<UserOnboardingStatus[]>;
    findByUserCompanyAndModule(
        userId: string,
        companyId: string,
        moduleName: string,
    ): Promise<UserOnboardingStatus | null>;
    upsertModule(userId: string, companyId: string, moduleName: string): Promise<UserOnboardingStatus>;
    upsertProgress(data: UpsertOnboardingProgressData): Promise<UserOnboardingStatus>;
}
