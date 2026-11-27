// Ответ public.whoami() (supabase/migrations/20261126150000_interface_codes.sql).

export type WhoamiRole = {
  role_key: string;
  role_name: string;
  cell_id: string | null;
  cell_name: string | null;
  valid_from: string;
  valid_to: string | null;
};

export type Whoami = {
  via: 'web' | 'bot' | string;
  person: {
    id: string;
    display_name: string;
    status: string;
    country_code: string;
    timezone: string;
    today: string;
  } | null;
  roles: WhoamiRole[];
  permissions: string[];
  is_staff: boolean;
  is_founder: boolean;
  web_access: boolean;
};
