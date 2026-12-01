export type OnboardingProgressStatus = 'not_started' | 'in_progress' | 'skipped' | 'completed';

export class UserOnboardingStatus {
    constructor(
        public id: string,
        public user_id: string,
        public company_id: string,
        public module_name: string,
        public has_completed_tutorial: boolean = false,
        public status: OnboardingProgressStatus = 'not_started',
        public last_step: number = 0,
        public replay_count: number = 0,
        public dismissed_at: Date | null = null,
        public completed_at: Date | null = null,
        public created_at: Date | null = null,
        public updated_at: Date | null = null,
    ) { }
}
