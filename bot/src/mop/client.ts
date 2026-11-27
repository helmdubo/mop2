// Клиент MOP для бота. Бот входит в Supabase своей учётной записью (почта и пароль из настроек),
// supabase-js сам обновляет сессию; если она всё же истекла, бот входит заново один раз
// (./session.ts). Каждый запрос идёт «от имени» человека из Discord: заголовок ставит onBehalfOf
// (./header.ts), а права применяет база через RLS.
//
// Ключ service_role / sb_secret_ боту не выдаётся: конфигурация такой ключ не пропускает.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MopConfig } from '../config.js';
import { onBehalfOf } from './header.js';
import { MOP_TIMEOUT_MS, MopError, callWithSession, withTimeout } from './session.js';
import type { Whoami } from './types.js';

export { MopError };

export type MopClient = {
  signIn(): Promise<void>;
  whoami(discordUserId: string): Promise<Whoami>;
  close(): Promise<void>;
};

export function createMopClient(config: MopConfig, timeoutMs: number = MOP_TIMEOUT_MS): MopClient {
  const supabase: SupabaseClient = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });

  async function signIn(): Promise<void> {
    const { error } = await withTimeout(
      supabase.auth.signInWithPassword({ email: config.botEmail, password: config.botPassword }),
      timeoutMs,
    );
    if (error) throw new MopError(error.code ?? 'sign_in_failed');
  }

  return {
    signIn,

    async whoami(discordUserId) {
      const { data, error } = await callWithSession(
        (signal) => onBehalfOf(supabase.rpc('whoami'), discordUserId).abortSignal(signal),
        signIn,
        timeoutMs,
      );
      if (error) throw new MopError(error.code || 'rpc_failed');
      if (data === null || typeof data !== 'object') throw new MopError('whoami_empty');
      return data as Whoami;
    },

    async close() {
      await supabase.auth.stopAutoRefresh();
    },
  };
}
