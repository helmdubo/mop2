// Клиент MOP для бота. Бот входит в Supabase своей учётной записью (почта и пароль из настроек),
// supabase-js сам обновляет сессию. Каждый запрос идёт «от имени» человека из Discord: заголовок
// ставит onBehalfOf (./header.ts), а права применяет база через RLS.
//
// Ключ service_role / sb_secret_ боту не выдаётся: конфигурация такой ключ не пропускает.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MopConfig } from '../config.js';
import { onBehalfOf } from './header.js';
import type { Whoami } from './types.js';

export class MopError extends Error {
  // Только код ошибки, без текста запроса и значений: он попадает в журнал.
  readonly code: string;
  constructor(code: string) {
    super(`MOP request failed: ${code}`);
    this.name = 'MopError';
    this.code = code;
  }
}

export type MopClient = {
  signIn(): Promise<void>;
  whoami(discordUserId: string): Promise<Whoami>;
  close(): Promise<void>;
};

export function createMopClient(config: MopConfig): MopClient {
  const supabase: SupabaseClient = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });

  return {
    async signIn() {
      const { error } = await supabase.auth.signInWithPassword({
        email: config.botEmail,
        password: config.botPassword,
      });
      if (error) throw new MopError(error.code ?? 'sign_in_failed');
    },

    async whoami(discordUserId) {
      const { data, error } = await onBehalfOf(supabase.rpc('whoami'), discordUserId);
      if (error) throw new MopError(error.code || 'rpc_failed');
      if (data === null || typeof data !== 'object') throw new MopError('whoami_empty');
      return data as Whoami;
    },

    async close() {
      await supabase.auth.stopAutoRefresh();
    },
  };
}
