// Раздели на кошницата. Продуктите от kolkostruva имат категория по КЗП (1..101);
// офертите от брошурите се разпознават по категорията на веригата и по името.

export type GroupId =
  | 'bread' | 'dairy' | 'meat' | 'deli' | 'fish' | 'eggs' | 'grains' | 'basics' | 'canned'
  | 'fruit' | 'veg' | 'baby' | 'sweets' | 'coffee' | 'drinks' | 'alcohol' | 'tobacco'
  | 'frozen' | 'household' | 'hygiene' | 'pets' | 'other';

export const GROUPS: { id: GroupId; label: string; emoji: string }[] = [
  { id: 'dairy', label: 'Млечни продукти', emoji: '🥛' },
  { id: 'meat', label: 'Месо', emoji: '🥩' },
  { id: 'deli', label: 'Колбаси и деликатеси', emoji: '🥓' },
  { id: 'fish', label: 'Риба', emoji: '🐟' },
  { id: 'eggs', label: 'Яйца', emoji: '🥚' },
  { id: 'bread', label: 'Хляб и тестени', emoji: '🍞' },
  { id: 'grains', label: 'Зърнени и бобови', emoji: '🌾' },
  { id: 'basics', label: 'Основни (олио, захар, брашно)', emoji: '🧂' },
  { id: 'canned', label: 'Консерви и буркани', emoji: '🥫' },
  { id: 'fruit', label: 'Плодове', emoji: '🍎' },
  { id: 'veg', label: 'Зеленчуци', emoji: '🥕' },
  { id: 'frozen', label: 'Замразени', emoji: '🧊' },
  { id: 'sweets', label: 'Сладко и снакс', emoji: '🍫' },
  { id: 'coffee', label: 'Кафе и чай', emoji: '☕' },
  { id: 'drinks', label: 'Напитки', emoji: '🧃' },
  { id: 'alcohol', label: 'Алкохол', emoji: '🍷' },
  { id: 'baby', label: 'Бебешки', emoji: '🍼' },
  { id: 'household', label: 'Домакинство', emoji: '🧽' },
  { id: 'hygiene', label: 'Хигиена и козметика', emoji: '🧴' },
  { id: 'pets', label: 'Домашни любимци', emoji: '🐾' },
  { id: 'tobacco', label: 'Цигари', emoji: '🚬' },
  { id: 'other', label: 'Други', emoji: '🛒' },
];

export const groupLabel = (g: GroupId) => GROUPS.find((x) => x.id === g)?.label ?? 'Други';
export const groupEmoji = (g: GroupId) => GROUPS.find((x) => x.id === g)?.emoji ?? '🛒';

/** Категориите на КЗП (изведени от данните: 1–5 хляб, 6–14 млечни, ...). */
export function groupFromKzp(g: number): GroupId {
  if (g >= 1 && g <= 5) return 'bread';
  if (g >= 6 && g <= 14) return 'dairy';
  if (g >= 15 && g <= 25) return 'meat';
  if (g >= 26 && g <= 28) return 'deli';
  if (g >= 29 && g <= 30) return 'fish';
  if (g >= 31 && g <= 32) return 'eggs';
  if (g >= 33 && g <= 37) return 'grains';
  if (g >= 38 && g <= 45) return 'basics';
  if ((g >= 46 && g <= 49) || g === 62) return 'canned';
  if (g >= 50 && g <= 53) return 'fruit';
  if (g >= 54 && g <= 61) return 'veg';
  if (g >= 63 && g <= 65) return 'baby';
  if (g === 66 || g === 67 || g === 69) return 'sweets';
  if (g === 68) return 'bread';
  if (g >= 70 && g <= 72) return 'coffee';
  if (g === 73) return 'drinks';
  if (g >= 74 && g <= 77) return 'alcohol';
  if (g === 78) return 'tobacco';
  if (g === 79 || g === 85) return 'household';
  if (g >= 80 && g <= 84) return 'hygiene';
  return 'other';
}

const RULES: [RegExp, GroupId][] = [
  [/бебе|бебешк|памперс|пелен/i, 'baby'],
  [/котк|куче|кучета|домашни любимци|храна за (котки|кучета)/i, 'pets'],
  [/вино|бира|ракия|уиски|водка|джин|ром|ликьор|алкохол|мастика|коняк|шампанско|пенливо/i, 'alcohol'],
  [/кафе|чай|какао|капсули/i, 'coffee'],
  [/вода|сок|нектар|газирана|кола|напитк|лимонада|айрян/i, 'drinks'],
  [/мляко|кисело|сирене|кашкавал|масло краве|извара|йогурт|млечн|крема сирене|моцарела|ементал|гауда|сметана/i, 'dairy'],
  [/салам|луканка|шунка|кренвирш|наденица|суджук|бекон|пастърма|шпек|филе елена|колбас|деликатес|кайзер/i, 'deli'],
  [/месо|свинск|телешк|пилешк|пиле|пуешк|кайма|джолан|кебапч|кюфте|агнешк|птиче|бут|врат|плешка/i, 'meat'],
  [/риба|скумрия|сьомга|ципура|лаврак|пъстърва|скариди|миди|риба тон|херинга/i, 'fish'],
  [/яйца/i, 'eggs'],
  // Преди „основни“: иначе „солети“ съдържа „сол“.
  [/солет|крекер|снакс|чипс|барче|протеинов бар|гризин|пуканк|бисквит|вафл|шоколад|бонбон|ядки/i, 'sweets'],
  [/хляб|питка|багета|кифл|кроасан|баница|кори|тесто|франзела|земел/i, 'bread'],
  [/ориз|боб|леща|паста|спагети|макарон|нахут|овес|овесени|мюсли|корнфлейкс|кус-кус|булгур/i, 'grains'],
  [/олио|захар|брашно|сол|оцет|маслиново масло|подправк|мая|нишесте/i, 'basics'],
  [/консерв|буркан|лютеница|доматено пюре|пасирани|туршия|маслини|грах|царевица/i, 'canned'],
  [/ябълк|банан|портокал|лимон|мандарин|грозде|круш|киви|ягод|плод|авокадо|нар|сливи|праскови/i, 'fruit'],
  [/домат|краставиц|картоф|лук|морков|зеле|чушк|чесън|гъби|печурк|салата|броколи|тиквичк|зеленчук|спанак/i, 'veg'],
  [/замразен|сладолед/i, 'frozen'],
  [/шоколад|бисквит|вафл|бонбон|чипс|снакс|ядки|кекс|торта|сладк|дъвк/i, 'sweets'],
  [/цигар/i, 'tobacco'],
  [/препарат|перилн|омекотител|кърпи|салфетк|тоалетна хартия|торби|фолио|гъба|почиств|white|прах за пране|капсули за пране/i, 'household'],
  [/шампоан|сапун|паста за зъби|четка за зъби|душ гел|дезодорант|крем|балсам|козмет|самобръсн|дамски превръзки|тампони/i, 'hygiene'],
];

/** За продукти без категория по КЗП: по категорията на веригата и името. */
export function groupFromText(...texts: (string | undefined)[]): GroupId {
  const s = texts.filter(Boolean).join(' ');
  for (const [re, g] of RULES) if (re.test(s)) return g;
  return 'other';
}
