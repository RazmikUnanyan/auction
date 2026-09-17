// Конфиг для автозаполнения формы FB Marketplace: подписи полей формы +
// словари соответствий "сырое значение с аукциона/vPIC" -> короткое
// ключевое слово, которое реально встречается в тексте опции выпадающего
// списка FB. Здесь же лежит правило для чекбокса "clean title".
//
// Подключается ПЕРЕД fb-fill.js в том же content_scripts-блоке манифеста
// (см. manifest.json) — это обычные скрипты, не ES-модули, поэтому все
// объявленные здесь имена доступны в fb-fill.js напрямую как глобальные
// (общий JS-контекст страницы, файлы выполняются по порядку из списка "js").
//
// Чтобы добавить новую формулировку с аукциона — просто добавь ключ
// (строчными буквами) в нужный *_MAP ниже, значение перезаписывать не нужно.

// Facebook перерисовал форму "Vehicle for sale" — большинство полей теперь
// ищутся по ТОЧНОМУ видимому тексту подписи (см. findLabelByText/
// findComboboxByText в fb-fill.js), а не по подстроке в aria-label/
// placeholder, как раньше. Поэтому тут — одна каноничная строка на поле,
// а не массив словечек-вариантов.
// Исключение — cleanTitle: чекбокс, похоже, разметку не поменял, так что
// для него сохранён старый формат (массив подстрок для widened substring-поиска
// по aria-label/aria-labelledby) — см. findCheckboxByWords в fb-fill.js.
const FIELD_LABELS = {
  vehicleType: 'Vehicle type',
  year: 'Year',
  make: 'Make',
  model: 'Model',
  mileage: 'Mileage',
  price: 'Price',
  bodyStyle: 'Body style',
  exteriorColor: 'Exterior color',
  interiorColor: 'Interior color',
  vehicleCondition: 'Vehicle condition',
  fuelType: 'Fuel type',
  transmission: 'Transmission',
  description: 'Description',
  cleanTitle: ['clean title']
};

const BODY_STYLE_MAP = {
  'suv': 'SUV',
  'sport utility': 'SUV',
  'sport utility vehicle': 'SUV',
  'crossover': 'SUV',
  'pickup': 'Truck',
  'pickup truck': 'Truck',
  'truck': 'Truck',
  'convertible': 'Convertible',
  'cabriolet': 'Convertible',
  'hatchback': 'Hatchback',
  'liftback': 'Hatchback',
  'minivan': 'Minivan',
  'van': 'Minivan',
  'wagon': 'Wagon',
  'coupe': 'Coupe',
  '2dr': 'Coupe',
  'sedan': 'Sedan',
  'saloon': 'Sedan',
  '4dr': 'Sedan'
};

const FUEL_TYPE_MAP = {
  'hybrid': 'Hybrid',
  'electric': 'Electric',
  'ev': 'Electric',
  'diesel': 'Diesel',
  'flex fuel': 'Flex',
  'flex': 'Flex',
  'ffv': 'Flex',
  'gasoline': 'Gasoline',
  'gas': 'Gasoline'
};

const TRANSMISSION_MAP = {
  'manual': 'Manual',
  'standard': 'Manual',
  'stick': 'Manual',
  'automatic': 'Automatic',
  'auto': 'Automatic',
  'cvt': 'Automatic'
};

// Прогоняет "сырое" значение через словарь: сначала точное совпадение всей
// строки, затем — любой ключ словаря, встречающийся в значении подстрокой.
function mapValue(raw, dict) {
  const s = (raw || '').toLowerCase().trim();
  if (!s) return '';
  if (dict[s]) return dict[s];
  const key = Object.keys(dict).find(k => s.includes(k));
  return key ? dict[key] : '';
}

function normalizeBodyStyle(raw) { return mapValue(raw, BODY_STYLE_MAP); }
function normalizeFuelType(raw) { return mapValue(raw, FUEL_TYPE_MAP); }
function normalizeTransmission(raw) { return mapValue(raw, TRANSMISSION_MAP); }

// "Clean title" — это ЮРИДИЧЕСКОЕ заявление в объявлении, а не просто поле.
// Единственный источник в проекте — aiTitleStatus, вольный текстовый вывод
// ИИ-анализа (см. /analysis в dashboard, lib/gemini.ts). Ставим галочку
// только когда там явно и однозначно "clean" без каких-либо оговорок;
// при любом сомнении (включая "Unknown") оставляем чекбокс снятым —
// пользователь ставит его руками после проверки AutoCheck.
const DIRTY_TITLE_KEYWORDS = [
  'salvage', 'rebuilt', 'flood', 'lemon', 'branded',
  'junk', 'fire', 'hail', 'frame damage', 'accident'
];

function isCleanTitle(aiTitleStatus) {
  const s = (aiTitleStatus || '').toLowerCase();
  if (!s || s.includes('unknown')) return false;
  if (DIRTY_TITLE_KEYWORDS.some(w => s.includes(w))) return false;
  return s.includes('clean');
}
