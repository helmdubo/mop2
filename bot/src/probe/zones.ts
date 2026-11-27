// ТОЛЬКО ДЛЯ ПРОБЫ (шаг 2, часть A). Часовой пояс человека для подсказок дня в /logwork.
// Подсказку Discord просит на каждое нажатие клавиши и ждёт ответа не больше трёх секунд, поэтому
// пояс, который назвал MOP, бот держит в памяти несколько минут: ключ — Discord автора
// взаимодействия. В журнал ни ключ, ни пояс не пишутся. В части C подсказки дня отдаёт база,
// а этот файл удаляется.
//
// Ответ get: имя пояса; null — MOP ответил, но пояса не назвал (человек не найден); undefined —
// MOP не ответил вовремя или ответил ошибкой. Тогда подсказок нет: дату компьютера бот не берёт.

export const ZONE_TTL_MS = 5 * 60 * 1000;
export const ZONE_WAIT_MS = 1500;
export const ZONE_MAX_PEOPLE = 1000;

export type ZoneCache = {
  get(userId: string, load: () => Promise<string | null>): Promise<string | null | undefined>;
  remember(userId: string, zone: string | null): void;
};

export function createZoneCache(
  opts: { ttlMs?: number; waitMs?: number; maxPeople?: number; now?: () => number } = {},
): ZoneCache {
  const ttlMs = opts.ttlMs ?? ZONE_TTL_MS;
  const waitMs = opts.waitMs ?? ZONE_WAIT_MS;
  const maxPeople = opts.maxPeople ?? ZONE_MAX_PEOPLE;
  const now = opts.now ?? Date.now;
  const known = new Map<string, { zone: string | null; at: number }>();
  // Один вопрос в MOP на человека за раз: следующие нажатия ждут тот же ответ.
  const pending = new Map<string, Promise<string | null | undefined>>();

  const remember = (userId: string, zone: string | null) => {
    known.delete(userId);
    known.set(userId, { zone, at: now() });
    while (known.size > maxPeople) {
      const oldest = known.keys().next().value;
      if (oldest === undefined) break;
      known.delete(oldest);
    }
  };

  return {
    remember,
    async get(userId, load) {
      const hit = known.get(userId);
      if (hit && now() - hit.at < ttlMs) return hit.zone;

      let request = pending.get(userId);
      if (!request) {
        request = load().then(
          (zone) => {
            remember(userId, zone);
            return zone;
          },
          () => undefined,
        );
        // request не отклоняется: ошибка MOP уже превращена в undefined.
        void request.finally(() => pending.delete(userId));
        pending.set(userId, request);
      }

      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), waitMs);
      });
      try {
        return await Promise.race([request, late]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
