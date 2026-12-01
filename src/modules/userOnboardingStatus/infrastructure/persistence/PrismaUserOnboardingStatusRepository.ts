import { prisma } from "../../../../shared/infrastructure/database";
import { OnboardingProgressStatus, UserOnboardingStatus } from "../../domain/entities/userOnboardingStatus.entity";
import {
    UpsertOnboardingProgressData,
    UserOnboardingStatusRepository,
} from "../../domain/repositories/userOnboardingStatus.repository";

export class PrismaUserOnboardingStatusRepository implements UserOnboardingStatusRepository {
    async findByUserAndCompany(userId: string, companyId: string): Promise<UserOnboardingStatus[]> {
        const items = await prisma.userOnboardingStatus.findMany({
            where: { user_id: userId, company_id: companyId },
            orderBy: { module_name: "asc" },
        });
        return items.map((item) => this.mapToEntity(item));
    }

    async findByUserCompanyAndModule(
        userId: string,
        companyId: string,
        moduleName: string,
    ): Promise<UserOnboardingStatus | null> {
        const item = await prisma.userOnboardingStatus.findUnique({
            where: {
                user_id_company_id_module_name: {
                    user_id: userId,
                    company_id: companyId,
                    module_name: moduleName,
                },
            },
        });
        return item ? this.mapToEntity(item) : null;
    }

    async upsertModule(userId: string, companyId: string, moduleName: string): Promise<UserOnboardingStatus> {
        const now = new Date();
        const result = await prisma.userOnboardingStatus.upsert({
            where: {
                user_id_company_id_module_name: {
                    user_id: userId,
                    company_id: companyId,
                    module_name: moduleName,
                },
            },
            create: {
                user_id: userId,
                company_id: companyId,
                module_name: moduleName,
                has_completed_tutorial: true,
                status: "completed",
                last_step: 0,
                replay_count: 0,
                completed_at: now,
            },
            update: {
                has_completed_tutorial: true,
                status: "completed",
                completed_at: now,
                updated_at: now,
            },
        });
        return this.mapToEntity(result);
    }

    async upsertProgress(data: UpsertOnboardingProgressData): Promise<UserOnboardingStatus> {
        const now = new Date();
        const existing = await this.findByUserCompanyAndModule(
            data.user_id,
            data.company_id,
            data.module_name,
        );

        const alreadyCompleted = existing?.has_completed_tutorial ?? false;
        const isCompleting = data.status === "completed";
        const nextHasCompleted = alreadyCompleted || isCompleting;
        // Preserve 'completed' status if a previously completed tutorial is replayed and exited mid-way
        const nextStatus: OnboardingProgressStatus =
            alreadyCompleted && data.status !== "completed" ? "completed" : data.status;

        const nextReplayCount =
            (existing?.replay_count ?? 0) + (data.is_replay ? 1 : 0);

        const nextDismissedAt =
            data.status === "skipped" ? now : (existing?.dismissed_at ?? null);
        const nextCompletedAt =
            isCompleting ? (existing?.completed_at ?? now) : (existing?.completed_at ?? null);

        const result = await prisma.userOnboardingStatus.upsert({
            where: {
                user_id_company_id_module_name: {
                    user_id: data.user_id,
                    company_id: data.company_id,
                    module_name: data.module_name,
                },
            },
            create: {
                user_id: data.user_id,
                company_id: data.company_id,
                module_name: data.module_name,
                has_completed_tutorial: isCompleting,
                status: data.status,
                last_step: data.last_step,
                replay_count: data.is_replay ? 1 : 0,
                dismissed_at: data.status === "skipped" ? now : null,
                completed_at: isCompleting ? now : null,
            },
            update: {
                has_completed_tutorial: nextHasCompleted,
                status: nextStatus,
                last_step: data.last_step,
                replay_count: nextReplayCount,
                dismissed_at: nextDismissedAt,
                completed_at: nextCompletedAt,
                updated_at: now,
            },
        });

        return this.mapToEntity(result);
    }

    private mapToEntity(db: any): UserOnboardingStatus {
        return new UserOnboardingStatus(
            db.id,
            db.user_id,
            db.company_id,
            db.module_name,
            db.has_completed_tutorial,
            (db.status as OnboardingProgressStatus) ?? (db.has_completed_tutorial ? "completed" : "not_started"),
            db.last_step ?? 0,
            db.replay_count ?? 0,
            db.dismissed_at ?? null,
            db.completed_at ?? null,
            db.created_at ?? null,
            db.updated_at ?? null,
        );
    }
}
