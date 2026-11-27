// Настройки бота из переменных окружения. Проверяются при запуске; текст ошибки называет только
// переменную и никогда не повторяет её значение.
//
// Адрес тестового проекта mop-test и его публикуемый ключ не секретны (те же, что в
// web/src/config.ts). Секретный ключ Supabase (service_role, sb_secret_) боту не выдаётся никогда.

export const TEST_SUPABASE_URL = 'https://bndgsvllvpelswvdrrma.supabase.co';
export const TEST_PUBLISHABLE_KEY = 'sb_publishable_M3TSANfYyzMnCig1B9ee6A_VZkgmtFn';
export const DEFAULT_BOT_EMAIL = 'bot@mop.example';

export type DiscordConfig = {
  token: string;
  guildId: string;
  categoryId: string;
};

export type MopConfig = {
  supabaseUrl: string;
  publishableKey: string;
  botEmail: string;
  botPassword: string;
};

export type BotConfig = { discord: DiscordConfig; mop: MopConfig };
export type RegisterConfig = { token: string; guildId: string };

export class ConfigError extends Error {
  readonly problems: readonly string[];
  constructor(problems: string[]) {
    super(`Bot settings are not valid:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

type Env = Record<string, string | undefined>;

const SNOWFLAKE = /^\d{17,20}$/;

// Пустая строка (как в скопированном .env.example) считается «не задано».
function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

function required(env: Env, name: string, problems: string[]): string {
  const value = read(env, name);
  if (!value) problems.push(`${name} is not set.`);
  return value ?? '';
}

function snowflake(env: Env, name: string, problems: string[]): string {
  const value = read(env, name);
  if (!value) problems.push(`${name} is not set.`);
  else if (!SNOWFLAKE.test(value)) problems.push(`${name} must be a Discord id: 17 to 20 digits.`);
  return value ?? '';
}

// Ключ с полными правами узнаётся по префиксу нового формата или по роли в старом JWT.
export function isSecretSupabaseKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  const parts = key.split('.');
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const payload: unknown = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return typeof payload === 'object' && payload !== null && (payload as { role?: unknown }).role === 'service_role';
  } catch {
    return false;
  }
}

function discordToken(env: Env, problems: string[]): string {
  return required(env, 'DISCORD_BOT_TOKEN', problems);
}

export function loadRegisterConfig(env: Env): RegisterConfig {
  const problems: string[] = [];
  const token = discordToken(env, problems);
  const guildId = snowflake(env, 'DISCORD_GUILD_ID', problems);
  if (problems.length) throw new ConfigError(problems);
  return { token, guildId };
}

export function loadBotConfig(env: Env): BotConfig {
  const problems: string[] = [];
  const token = discordToken(env, problems);
  const guildId = snowflake(env, 'DISCORD_GUILD_ID', problems);
  const categoryId = snowflake(env, 'DISCORD_CATEGORY_ID', problems);

  // До пилота бот говорит только с тестовой базой: другой адрес — ошибка, иначе одна неверная
  // строка .env отправила бы пароль бота в чужой проект. Дальше идёт сама константа.
  const givenUrl = read(env, 'SUPABASE_URL');
  if (givenUrl !== undefined && givenUrl !== TEST_SUPABASE_URL) {
    problems.push('SUPABASE_URL must be empty or the address of the test project mop-test.');
  }
  const supabaseUrl = TEST_SUPABASE_URL;

  const publishableKey = read(env, 'SUPABASE_ANON_KEY') ?? TEST_PUBLISHABLE_KEY;
  if (isSecretSupabaseKey(publishableKey)) {
    problems.push('SUPABASE_ANON_KEY holds a secret key. The bot takes only the publishable key.');
  }

  const botEmail = read(env, 'MOP_BOT_EMAIL') ?? DEFAULT_BOT_EMAIL;
  if (!/^[^@\s]+@[^@\s]+$/.test(botEmail)) problems.push('MOP_BOT_EMAIL must be an email address.');
  const botPassword = required(env, 'MOP_BOT_PASSWORD', problems);

  if (problems.length) throw new ConfigError(problems);
  return {
    discord: { token, guildId, categoryId },
    mop: { supabaseUrl, publishableKey, botEmail, botPassword },
  };
}
