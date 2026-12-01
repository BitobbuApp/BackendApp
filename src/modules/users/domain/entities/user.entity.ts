// src/modules/domain/userEntity.ts

export class User {
    constructor(
        public id: string,
        public company_id: string | null,
        public first_name: string,
        public last_name: string,
        public email: string,
        public password: string,
        public salt: number | null,
        public trade_name: string | null,
        public founding_year: number | null,
        public country_id: number | null,
        public sector_id: number | null,
        public state_id: number | null,
        public can_buy: boolean | null,
        public can_sell: boolean | null,
        public is_active: boolean | null,
        public last_access: Date | null,
        public created_at: Date | null,
        public updated_at: Date | null,
        /** Bumped on password change / 2FA changes; a session token is valid only for the version it was issued at */
        public token_version: number = 0,
        public area_code: string | null = null,
        public phone_number: string | null = null
    ) {
        this.id = id;
        this.company_id = company_id;
        this.first_name = first_name;
        this.last_name = last_name;
        this.email = email;
        this.password = password;
        this.salt = salt;
        this.trade_name = trade_name;
        this.founding_year = founding_year;
        this.country_id = country_id;
        this.sector_id = sector_id;
        this.state_id = state_id;
        this.can_buy = can_buy;
        this.can_sell = can_sell;
        this.is_active = is_active;
        this.last_access = last_access;
        this.created_at = created_at;
        this.updated_at = updated_at;
        this.token_version = token_version;
        this.area_code = area_code;
        this.phone_number = phone_number;
    }
}
