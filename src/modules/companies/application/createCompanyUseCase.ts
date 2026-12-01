import { UseCase } from "../../../shared/application/useCase";
import { CompanyRepository } from "../domain/repositories/company.repository";
import { UpdateUserUseCase } from "../../users/application/updateUserUseCase";
import { PrismaCompanyRepository } from "../infrastructure/persistence/PrismaCompanyRepository";
import { createCompanyDtoRequestSchema, createCompanyDtoResponseSchema } from "./dtos/company.dto";
import Joi from "joi";
import { CompanyAlreadyExistsError } from "../domain/errors/company.errors";
import { SubcategoryRepository } from "../../subcategories/domain/repositories/subcategory.repository";
import { PrismaSubcategoryRepository } from "../../subcategories/infrastructure/persistence/PrismaSubcategoryRepository";
import { deriveInterestTaxonomy, findSelectedSubcategories } from "./helpers/interestTaxonomy";
import { subscriptionLifecycle } from '../../subscriptions/application/subscriptionLifecycleService';
import logger from '../../../shared/infrastructure/logger';

interface CreateCompanyInput {
    trade_name: string;
    legal_name?: string;
    tax_id?: string;
    bio?: string;
    logo_url?: string;
    sector_id?: number | null;
    company_type_id?: number | null;
    can_buy?: boolean;
    can_sell?: boolean;
    monthly_transactions_id?: string | null;
    company_size_id?: string | null;

    country_id?: number | null;
    state_id?: number | null;
    city_id?: number | null;
    tax_address?: string;
    national_coverage?: boolean;

    contact_person?: string;
    contact_role?: string;
    area_code?: string;
    phone_number?: string;
    whatsapp?: string;
    corporate_email?: string;

    retention_agent?: boolean;
    works_with_credit?: boolean;

    email_notifications?: boolean;
    web_notifications?: boolean;
    whatsapp_notifications?: boolean;

    payment_method_ids?: number[];
    interest_category_ids?: number[];
    interest_subcategory_ids?: number[];
    creatorId: string;
}

interface CreateCompanyOutput {
    id: string;
    trade_name: string;
    legal_name: string | null;
    tax_id: string | null;
    sector: string | null;
    logo_url: string | null;
    created_at: Date;
}

export class CreateCompanyUseCase extends UseCase<CreateCompanyInput, CreateCompanyOutput> {
    protected inputSchema: Joi.Schema = createCompanyDtoRequestSchema;
    protected outputSchema: Joi.Schema = createCompanyDtoResponseSchema;
    private readonly companyRepository: CompanyRepository;
    private readonly updateUserUseCase: UpdateUserUseCase;
    private readonly subcategoryRepository: SubcategoryRepository;

    constructor() {
        super();
        this.companyRepository = new PrismaCompanyRepository();
        this.updateUserUseCase = new UpdateUserUseCase();
        this.subcategoryRepository = new PrismaSubcategoryRepository();
    }

    protected async implementation(data: CreateCompanyInput): Promise<CreateCompanyOutput> {
        // En un futuro podríamos validar que el tax_id no esté duplicado aquí si se provee
        if (data.tax_id) {
            const existing = await this.companyRepository.findByTaxId(data.tax_id);
            if (existing) {
                throw new CompanyAlreadyExistsError(data.tax_id);
            }
        }

        // Subcategories add their parent categories to the categories of interest
        const selected = await findSelectedSubcategories(this.subcategoryRepository, data.interest_subcategory_ids);
        Object.assign(data, deriveInterestTaxonomy(data, { categoryIds: [], subcategories: [] }, selected));

        const company = await this.companyRepository.create(data);
        // Never fail the signup over the plan: entitlements fall back to the default plan and
        // scripts/backfillFreeSubscriptions.ts repairs missing rows.
        await subscriptionLifecycle.assignDefaultPlan(company.id!).catch((err) => {
            logger.error({ err, companyId: company.id }, 'Failed to assign default subscription plan');
        });

        // Associate company with user using the UpdateUserUseCase
        await this.updateUserUseCase.execute({
            id: data.creatorId,
            company_id: company.id
        });

        return {
            id: company.id,
            trade_name: company.trade_name,
            legal_name: company.legal_name,
            tax_id: company.tax_id,
            sector: company.sector,
            logo_url: company.logo_url,
            created_at: company.created_at!
        };
    }
}
