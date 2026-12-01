process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key-for-unit-tests-123456';

import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../../../src/shared/infrastructure/database';
import { RegisterUserUseCase } from '../../../src/modules/users/application/registerUserUseCase';
import { PrismaUserRepository } from '../../../src/modules/users/infrastructure/persistence/PrismaUserRepository';
import { PrismaCompanyRepository } from '../../../src/modules/companies/infrastructure/persistence/PrismaCompanyRepository';
import { PrismaContactRepository } from '../../../src/modules/companies/infrastructure/persistence/PrismaContactRepository';
import { AddContactUseCase } from '../../../src/modules/companies/application/addContactUseCase';
import { UpdateContactUseCase } from '../../../src/modules/companies/application/updateContactUseCase';
import { companyWithRelationsSchema } from '../../../src/modules/companies/application/dtos/company.dto';
import { subscriptionLifecycle } from '../../../src/modules/subscriptions/application/subscriptionLifecycleService';
import { ValidationError } from '../../../src/shared/domain/error';
import { stub, restoreAll, recorder } from '../../helpers/stubs';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const COMPANY_ID = '22222222-2222-4222-8222-222222222222';
const CONTACT_ID = '33333333-3333-4333-8333-333333333333';

const VALID_REGISTER_PAYLOAD = {
    first_name: 'Carlos',
    last_name: 'Pérez',
    email: 'carlos@empresa.com',
    password: 'Password1!',
    trade_name: 'Distribuidora El Sol',
    country_id: 1,
    state_id: 5,
    sector_id: 2,
    area_code: '+58',
    phone_number: '412-123 4567',
    can_buy: true,
    can_sell: false,
};

afterEach(restoreAll);

describe('RegisterUserUseCase — area_code & phone_number validation and forwarding', () => {
    function buildUseCase() {
        const useCase = new RegisterUserUseCase();
        const createUser = recorder(async (data: any) => ({
            id: USER_ID,
            company_id: COMPANY_ID,
            first_name: data.first_name,
            last_name: data.last_name,
            email: data.email,
            is_active: true,
            last_access: null,
            token_version: 0,
        }));
        (useCase as any).userRepository = {
            findByEmail: async () => null,
            create: createUser,
        };
        (useCase as any).verificationRepository = {
            upsertVerification: recorder(async () => undefined),
        };
        (useCase as any).emailService = {
            sendTemplate: recorder(async () => undefined),
        };
        (useCase as any).jwtService = {
            generateToken: () => 'signed-jwt-token',
        };
        stub(prisma.passwordHistory, 'create', async () => ({ id: 'ph-1' }));
        stub(subscriptionLifecycle, 'assignDefaultPlan', async () => undefined);
        return { useCase, createUser };
    }

    test('rejects registration when area_code or phone_number is missing', async () => {
        const { useCase, createUser } = buildUseCase();
        const { area_code, phone_number, ...withoutPhone } = VALID_REGISTER_PAYLOAD;

        await assert.rejects(
            useCase.execute(withoutPhone),
            (err: any) => {
                assert.ok(err instanceof ValidationError);
                return true;
            }
        );
        assert.equal(createUser.calls.length, 0);
    });

    test('rejects invalid area_code or too-short phone_number', async () => {
        const { useCase, createUser } = buildUseCase();

        await assert.rejects(
            useCase.execute({ ...VALID_REGISTER_PAYLOAD, area_code: 'abc', phone_number: '123' }),
            ValidationError
        );
        assert.equal(createUser.calls.length, 0);
    });

    test('sanitizes phone_number digits and forwards area_code + phone_number to userRepository.create', async () => {
        const { useCase, createUser } = buildUseCase();

        const result = await useCase.execute(VALID_REGISTER_PAYLOAD);

        assert.equal(createUser.calls.length, 1);
        const passed = createUser.calls[0][0];
        assert.equal(passed.area_code, '+58');
        assert.equal(passed.phone_number, '4121234567');
        assert.equal(result.company_id, COMPANY_ID);
        assert.equal(result.has_company, true);
        assert.equal(result.token, 'signed-jwt-token');
    });
});

describe('PrismaUserRepository.create — creates primary CompanyContact inside transaction', () => {
    test('inserts company_contacts row with area_code, phone_number and is_primary = true', async () => {
        const txCalls = {
            userCreate: recorder(async (args: any) => ({
                id: USER_ID,
                company_id: null,
                ...args.data,
                is_active: true,
                last_access: null,
                created_at: new Date(),
                updated_at: new Date(),
                token_version: 0,
            })),
            companyCreate: recorder(async () => ({ id: COMPANY_ID })),
            locationCreate: recorder(async () => ({ id: 'loc-1' })),
            operatingCountryCreate: recorder(async () => ({ company_id: COMPANY_ID, country_id: 1 })),
            contactCreate: recorder(async (args: any) => ({ id: CONTACT_ID, ...args.data })),
            userUpdate: recorder(async (args: any) => ({
                id: USER_ID,
                company_id: args.data.company_id,
                first_name: 'Carlos',
                last_name: 'Pérez',
                email: 'carlos@empresa.com',
                password: 'hashed-password',
                salt: 10,
                is_active: true,
                last_access: null,
                created_at: new Date(),
                updated_at: new Date(),
                token_version: 0,
            })),
        };

        stub(prisma, '$transaction', async (cb: any) => {
            return cb({
                user: { create: txCalls.userCreate, update: txCalls.userUpdate },
                company: { create: txCalls.companyCreate },
                companyLocation: { create: txCalls.locationCreate },
                companyOperatingCountry: { create: txCalls.operatingCountryCreate },
                companyContact: { create: txCalls.contactCreate },
            });
        });

        const repo = new PrismaUserRepository();
        const created = await repo.create({
            id: '',
            company_id: null,
            first_name: 'Carlos',
            last_name: 'Pérez',
            email: 'carlos@empresa.com',
            password: 'hashed-password',
            salt: 10,
            trade_name: 'Distribuidora El Sol',
            founding_year: null,
            country_id: 1,
            sector_id: 2,
            state_id: 5,
            area_code: '+58',
            phone_number: '4121234567',
            can_buy: true,
            can_sell: false,
            is_active: true,
            last_access: null,
            created_at: new Date(),
            updated_at: new Date(),
            token_version: 0,
        });

        assert.equal(created.company_id, COMPANY_ID);
        assert.equal(txCalls.contactCreate.calls.length, 1);
        assert.deepEqual(txCalls.contactCreate.calls[0][0], {
            data: {
                company_id: COMPANY_ID,
                contact_person: 'Carlos Pérez',
                area_code: '+58',
                phone_number: '4121234567',
                corporate_email: 'carlos@empresa.com',
                is_primary: true,
            },
        });
    });
});

describe('Company & Contact repositories and UseCases — area_code & phone_number support', () => {
    test('PrismaCompanyRepository.update updates primary contact area_code and phone_number without duplicating', async () => {
        stub(prisma.companyContact, 'findFirst', async () => ({
            id: CONTACT_ID,
            company_id: COMPANY_ID,
            is_primary: true,
        }));
        const companyUpdate = recorder(async () => ({ id: COMPANY_ID, trade_name: 'El Sol', created_at: new Date() }));
        stub(prisma.company, 'update', companyUpdate);

        await new PrismaCompanyRepository().update(COMPANY_ID, {
            trade_name: 'El Sol',
            area_code: '+58',
            phone_number: '4249876543',
        });

        const contactPayload = companyUpdate.calls[0][0].data.contacts;
        assert.deepEqual(contactPayload, {
            update: {
                where: { id: CONTACT_ID },
                data: {
                    area_code: '+58',
                    phone_number: '4249876543',
                },
            },
        });
    });

    test('PrismaCompanyRepository.update creates primary contact when none exists yet', async () => {
        stub(prisma.companyContact, 'findFirst', async () => null);
        const companyUpdate = recorder(async () => ({ id: COMPANY_ID, trade_name: 'El Sol', created_at: new Date() }));
        stub(prisma.company, 'update', companyUpdate);

        await new PrismaCompanyRepository().update(COMPANY_ID, {
            trade_name: 'El Sol',
            contact_person: 'Ana Gómez',
            area_code: '+58',
            phone_number: '4145556677',
            corporate_email: 'ana@elsol.com',
        });

        const contactPayload = companyUpdate.calls[0][0].data.contacts;
        assert.deepEqual(contactPayload, {
            create: {
                is_primary: true,
                contact_person: 'Ana Gómez',
                position: undefined,
                area_code: '+58',
                phone_number: '4145556677',
                whatsapp: undefined,
                corporate_email: 'ana@elsol.com',
            },
        });
    });

    test('AddContactUseCase & UpdateContactUseCase persist and return area_code and phone_number', async () => {
        stub(prisma.companyContact, 'findMany', async () => []);
        stub(prisma.companyContact, 'create', async (args: any) => ({
            id: CONTACT_ID,
            ...args.data,
        }));

        const added = await new AddContactUseCase().execute({
            company_id: COMPANY_ID,
            full_name: 'María López',
            position: 'Ventas',
            area_code: '+58',
            phone_number: '4161112233',
            email: 'maria@empresa.com',
        });

        assert.equal(added.is_primary, true);
        assert.equal(added.area_code, '+58');
        assert.equal(added.phone_number, '4161112233');

        stub(prisma.companyContact, 'findUnique', async () => ({
            id: CONTACT_ID,
            company_id: COMPANY_ID,
            contact_person: 'María López',
            position: 'Ventas',
            area_code: '+58',
            phone_number: '4161112233',
            whatsapp: null,
            corporate_email: 'maria@empresa.com',
            is_primary: true,
        }));
        stub(prisma.companyContact, 'update', async (args: any) => ({
            id: CONTACT_ID,
            company_id: COMPANY_ID,
            contact_person: 'María López',
            position: 'Ventas',
            whatsapp: null,
            corporate_email: 'maria@empresa.com',
            is_primary: true,
            ...args.data,
        }));

        const updated = await new UpdateContactUseCase().execute({
            id: CONTACT_ID,
            area_code: '+57',
            phone_number: '3001234567',
        });

        assert.equal(updated.area_code, '+57');
        assert.equal(updated.phone_number, '3001234567');
    });

    test('companyWithRelationsSchema preserves area_code and phone_number in contacts array', () => {
        const { error, value } = companyWithRelationsSchema.validate({
            id: COMPANY_ID,
            trade_name: 'Distribuidora El Sol',
            created_at: new Date(),
            contacts: [
                {
                    id: CONTACT_ID,
                    contact_person: 'Carlos Pérez',
                    position: null,
                    area_code: '+58',
                    phone_number: '4121234567',
                    whatsapp: null,
                    corporate_email: 'carlos@empresa.com',
                    is_primary: true,
                },
            ],
        });

        assert.equal(error, undefined);
        assert.equal(value.contacts[0].area_code, '+58');
        assert.equal(value.contacts[0].phone_number, '4121234567');
        assert.equal(value.contacts[0].is_primary, true);
    });
});
