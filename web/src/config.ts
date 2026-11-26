// Куда подключается веб. Адрес проекта и публикуемый ключ (publishable) не секретны: они и так
// попадают в браузер каждого пользователя. Секретные ключи сюда не пишутся никогда.
//
// По умолчанию веб подключается к тестовому проекту mop-test. Рабочая база (к пилоту) задаётся
// при сборке переменными VITE_MOP_ENV=production, VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY.

export type MopEnvironment = {
  name: 'test' | 'production';
  label: string;
  supabaseUrl: string;
  publishableKey: string;
  // Вход по почте и паролю — только для тестовых учётных записей по ролям в тестовой базе.
  allowPasswordLogin: boolean;
};

const TEST: MopEnvironment = {
  name: 'test',
  label: 'Test database',
  supabaseUrl: 'https://bndgsvllvpelswvdrrma.supabase.co',
  publishableKey: 'sb_publishable_M3TSANfYyzMnCig1B9ee6A_VZkgmtFn',
  allowPasswordLogin: true,
};

function resolveEnvironment(): MopEnvironment {
  if (import.meta.env.VITE_MOP_ENV !== 'production') return TEST;
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    throw new Error('A production build needs VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY');
  }
  return { name: 'production', label: '', supabaseUrl, publishableKey, allowPasswordLogin: false };
}

export const environment = resolveEnvironment();
