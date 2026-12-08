/** Запис без код или име (сбъркан в източника) не бива да събаря приложението — просто го няма. */
export function complete<T extends { c?: string; k?: string }>(items: T[] | null | undefined, name: keyof T): T[] {
  return (items ?? []).filter((x) => !!x && !!x.c && !!x.k && typeof x[name] === 'string' && (x[name] as string).trim() !== '');
}
