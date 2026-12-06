import type { CardId, ChainId } from './types';

export const CHAIN_STYLE: Record<ChainId, { label: string; bg: string; fg: string }> = {
  lidl: { label: 'Lidl', bg: '#0050AA', fg: '#FFF000' },
  kaufland: { label: 'Kaufland', bg: '#E10915', fg: '#FFFFFF' },
  billa: { label: 'Billa', bg: '#FFE500', fg: '#CE1126' },
  fantastico: { label: 'Fantastico', bg: '#E30613', fg: '#FFFFFF' },
  metro: { label: 'Metro', bg: '#002D72', fg: '#FFED00' },
  ebag: { label: 'eBag', bg: '#7AB800', fg: '#FFFFFF' },
  tmarket: { label: 'T-Market', bg: '#E2001A', fg: '#FFFFFF' },
  bulmag: { label: 'BulMag', bg: '#1B5E20', fg: '#FFFFFF' },
  avanti: { label: 'Аванти', bg: '#F57C00', fg: '#FFFFFF' },
  dar: { label: 'Дар', bg: '#00843D', fg: '#FFFFFF' },
  sibies: { label: 'СиБиЕс', bg: '#0D47A1', fg: '#FFFFFF' },
  leksi: { label: 'Лекси', bg: '#6A1B9A', fg: '#FFFFFF' },
  janet: { label: 'Жанет', bg: '#C2185B', fg: '#FFFFFF' },
  bolero: { label: 'Болеро', bg: '#5D4037', fg: '#FFFFFF' },
  cba: { label: 'Коме CBA', bg: '#D32F2F', fg: '#FFEB3B' },
  zhizel: { label: 'Жизел', bg: '#00796B', fg: '#FFFFFF' },
};

export const ALL_CHAINS: ChainId[] = Object.keys(CHAIN_STYLE);

export const chainLabel = (c: ChainId) => CHAIN_STYLE[c]?.label ?? c;

export const CHAIN_NOTE: Partial<Record<ChainId, string>> = {
  metro: 'пазаруване само с карта Metro',
  ebag: 'онлайн, с доставка',
};

export const CARDS: { id: CardId; chain: ChainId; label: string; note?: string }[] = [
  { id: 'kaufland_card', chain: 'kaufland', label: 'Kaufland Card XTRA' },
  { id: 'lidl_plus', chain: 'lidl', label: 'Lidl Plus' },
  { id: 'billa_card', chain: 'billa', label: 'BILLA Card' },
  { id: 'fantastico_card', chain: 'fantastico', label: 'Fantastico карта', note: 'цените с карта от брошурата — скоро' },
  { id: 'metro_card', chain: 'metro', label: 'Metro клиентска карта', note: 'без нея Metro не се показва' },
];

export const cardLabel = (id: CardId) => CARDS.find((c) => c.id === id)?.label ?? id;
