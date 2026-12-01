import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../../src/shared/infrastructure/database';
import { UpdateOnboardingProgressUseCase } from '../../../src/modules/userOnboardingStatus/application/updateOnboardingProgressUseCase';
import { PrismaUserOnboardingStatusRepository } from '../../../src/modules/userOnboardingStatus/infrastructure/persistence/PrismaUserOnboardingStatusRepository';
import { ValidationError } from '../../../src/shared/domain/error';
import { stub, restoreAll, recorder } from '../../helpers/stubs';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const RECORD_ID = '33333333-3333-4333-8333-333333333333';

afterEach(restoreAll);

describe('UpdateOnboardingProgressUseCase & PrismaUserOnboardingStatusRepository', () => {
    test('rejects invalid status or negative last_step', async () => {
        const useCase = new UpdateOnboardingProgressUseCase();

        await assert.rejects(
            useCase.execute({
                user_id: USER_ID,
                company_id: COMPANY_ID,
                module_name: 'vitrina_products',
                status: 'invalid_status' as any,
                last_step: 1,
            }),
            ValidationError
        );

        await assert.rejects(
            useCase.execute({
                user_id: USER_ID,
                company_id: COMPANY_ID,
                module_name: 'vitrina_products',
                status: 'skipped',
                last_step: -1,
            }),
            ValidationError
        );
    });

    test('saves skipped state with last_step and dismissed_at without marking completed', async () => {
        stub(prisma.userOnboardingStatus, 'findUnique', async () => null);
        const upsert = recorder(async (args: any) => ({
            id: RECORD_ID,
            ...args.create,
            created_at: new Date(),
            updated_at: new Date(),
        }));
        stub(prisma.userOnboardingStatus, 'upsert', upsert);

        const useCase = new UpdateOnboardingProgressUseCase();
        const res = await useCase.execute({
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'vitrina_products',
            status: 'skipped',
            last_step: 2,
        });

        assert.equal(res.status, 'skipped');
        assert.equal(res.last_step, 2);
        assert.equal(res.has_completed_tutorial, false);
        assert.ok(res.dismissed_at instanceof Date);
        assert.equal(res.completed_at, null);
    });

    test('marks completed with has_completed_tutorial = true and completed_at', async () => {
        stub(prisma.userOnboardingStatus, 'findUnique', async () => ({
            id: RECORD_ID,
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'vitrina_products',
            has_completed_tutorial: false,
            status: 'skipped',
            last_step: 2,
            replay_count: 0,
            dismissed_at: new Date(),
            completed_at: null,
        }));
        const upsert = recorder(async (args: any) => ({
            id: RECORD_ID,
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'vitrina_products',
            ...args.update,
            created_at: new Date(),
        }));
        stub(prisma.userOnboardingStatus, 'upsert', upsert);

        const useCase = new UpdateOnboardingProgressUseCase();
        const res = await useCase.execute({
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'vitrina_products',
            status: 'completed',
            last_step: 3,
            is_replay: true,
        });

        assert.equal(res.status, 'completed');
        assert.equal(res.has_completed_tutorial, true);
        assert.equal(res.last_step, 3);
        assert.equal(res.replay_count, 1);
        assert.ok(res.completed_at instanceof Date);
    });

    test('replaying an already completed tutorial and exiting mid-way preserves completed status and increments replay_count', async () => {
        const originalCompletedAt = new Date('2026-11-20T10:00:00Z');
        stub(prisma.userOnboardingStatus, 'findUnique', async () => ({
            id: RECORD_ID,
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'welcome_nav',
            has_completed_tutorial: true,
            status: 'completed',
            last_step: 4,
            replay_count: 1,
            dismissed_at: null,
            completed_at: originalCompletedAt,
        }));
        const upsert = recorder(async (args: any) => ({
            id: RECORD_ID,
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'welcome_nav',
            ...args.update,
            created_at: new Date(),
        }));
        stub(prisma.userOnboardingStatus, 'upsert', upsert);

        const repo = new PrismaUserOnboardingStatusRepository();
        const res = await repo.upsertProgress({
            user_id: USER_ID,
            company_id: COMPANY_ID,
            module_name: 'welcome_nav',
            status: 'skipped',
            last_step: 1,
            is_replay: true,
        });

        assert.equal(res.has_completed_tutorial, true);
        assert.equal(res.status, 'completed');
        assert.equal(res.replay_count, 2);
        assert.equal(res.last_step, 1);
        assert.equal(res.completed_at?.toISOString(), originalCompletedAt.toISOString());
    });
});

