// Сбъркан запис в данните не събаря търсенето: npx tsx e2e/clean.test.ts
import assert from 'node:assert/strict';

import { complete } from '../lib/clean';
import { indexCatalog } from '../lib/search';
import type { CatalogItem, LastSeen } from '../lib/types';

// Точно такъв запис свали приложението на 08.12.2026.
const nameless = { c: 'kaufland', k: '20894069', cat: 'Деликатеси', p: 5.29, from: '2026-11-23', to: '2026-12-20', seen: '2026-12-08' } as unknown as LastSeen;
const ok = { ...nameless, k: '1', t: 'Сьомга', u: '100 г' } as LastSeen;
const noName = { c: 'billa', k: '2', g: 0, p: 1 } as unknown as CatalogItem;

assert.deepEqual(complete([nameless, ok], 't'), [ok]);
assert.deepEqual(complete(undefined as LastSeen[] | undefined, 't'), []);
assert.equal(indexCatalog(complete([noName], 'n'), [], {}, complete([nameless, ok], 't')).length, 1);
console.log('ok записи без име се пропускат');
