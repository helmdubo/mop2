// Как бот ждёт ответа MOP: у каждого запроса предел времени, а если сессия бота истекла (база
// ответила 401), бот один раз входит заново и повторяет запрос. Второй 401 подряд — ошибка.
//
// Модуль не зависит от supabase-js, чтобы его можно было проверить тестом на подставных функциях.

export const MOP_TIMEOUT_MS = 10_000;

export type RpcResult = { data: unknown; error: { code?: string } | null; status: number };

export class MopError extends Error {
  // Только код ошибки, без текста запроса и значений: он попадает в журнал.
  readonly code: string;
  constructor(code: string) {
    super(`MOP request failed: ${code}`);
    this.name = 'MopError';
    this.code = code;
  }
}

// Предел времени для того, что нельзя прервать сигналом (вход учётной записью бота).
export async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MopError('timeout')), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function attempt(call: (signal: AbortSignal) => PromiseLike<RpcResult>, ms: number): Promise<RpcResult> {
  const signal = AbortSignal.timeout(ms);
  let result: RpcResult;
  try {
    result = await call(signal);
  } catch (error) {
    if (signal.aborted) throw new MopError('timeout');
    throw error;
  }
  if (signal.aborted) throw new MopError('timeout');
  return result;
}

export async function callWithSession(
  call: (signal: AbortSignal) => PromiseLike<RpcResult>,
  signIn: () => Promise<void>,
  ms: number = MOP_TIMEOUT_MS,
): Promise<RpcResult> {
  const first = await attempt(call, ms);
  if (first.status !== 401) return first;
  await withTimeout(signIn(), ms);
  return attempt(call, ms);
}
