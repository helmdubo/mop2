// Порядок строк в справочниках: какие позиции записать, чтобы строка сдвинулась на одну вверх или вниз.
// Это только порядок показа, правил здесь нет.

export type PositionUpdate<T> = { item: T; position: number };

// Позиция для новой строки: после всех существующих.
export function nextPosition(list: readonly { position: number }[]): number {
  return list.reduce((max, item) => Math.max(max, item.position), 0) + 10;
}

// Список должен быть уже отсортирован по позиции. Если позиции соседей различаются, они меняются
// местами (два изменения). Если в списке есть одинаковые позиции, список нумеруется заново.
export function moveUpdates<T extends { position: number }>(
  list: readonly T[],
  index: number,
  delta: -1 | 1,
): PositionUpdate<T>[] {
  const target = index + delta;
  const current = list[index];
  const neighbour = list[target];
  if (current === undefined || neighbour === undefined) return [];

  const positions = list.map((item) => item.position);
  if (new Set(positions).size === positions.length) {
    return [
      { item: current, position: neighbour.position },
      { item: neighbour, position: current.position },
    ];
  }

  const reordered = [...list];
  reordered[index] = neighbour;
  reordered[target] = current;
  return reordered
    .map((item, i) => ({ item, position: (i + 1) * 10 }))
    .filter((update) => update.item.position !== update.position);
}
