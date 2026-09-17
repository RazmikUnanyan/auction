// Общий модуль для работы с Gemini API: генерация описания и обработка фото
// (добавление реального номерного знака на машину + опциональная замена
// фона на привлекательную парковку жилого комплекса с деревьями).
// Подключается в background.js через importScripts().
//
// ВАЖНО: точные названия моделей/параметров Gemini API (особенно для
// генерации/редактирования изображений) могут меняться — этот код не был
// протестирован вживую против реального Gemini API. Если что-то не сработает,
// открой консоль service worker'а (chrome://extensions → «service worker»),
// найди строки [gemini] и пришли текст ошибки — поправлю под актуальный формат.

const GEMINI_TEXT_MODEL = 'gemini-3.1-flash-lite';
const GEMINI_IMAGE_MODEL = 'gemini-3.1-flash-image';

// Короткий статус тайтла для заголовка ("Clean Title" и т.п.) — только если
// он реально известен из данных, никогда не придумываем.
function shortTitleStatus(carData) {
  const status = carData.aiTitleStatus || carData.titleStatus || '';
  if (!status) return null;
  if (/clean/i.test(status)) return 'Clean Title';
  if (/salvage/i.test(status)) return 'Salvage Title';
  if (/rebuilt/i.test(status)) return 'Rebuilt Title';
  if (/flood/i.test(status)) return 'Flood Title';
  return null;
}

function formatNumber(value) {
  const n = Number(value);
  return value && Number.isFinite(n) ? n.toLocaleString() : value;
}

// Шапка объявления собирается кодом, а не моделью (чтобы цена/VIN/пробег
// никогда не были искажены ИИ) — формат зафиксирован под пример:
// "2017 Nissan Pathfinder S - Clean Title" / "Price: $6,750" / "VIN: ..." / "93,869 miles"
function buildDescriptionHeader(carData) {
  const carLine = [carData.year, carData.make, carData.model, carData.trim].filter(Boolean).join(' ');
  const status = shortTitleStatus(carData);
  const titleLine = status ? [carLine, status].filter(Boolean).join(' - ') : carLine;
  const priceLine = carData.price ? `Price: $${formatNumber(carData.price)}` : null;
  const vinLine = carData.vin ? `VIN: ${carData.vin}` : null;
  const mileageLine = carData.mileage ? `${formatNumber(carData.mileage)} miles` : null;
  return [titleLine, priceLine, vinLine, mileageLine].filter(Boolean).join('\n');
}

async function geminiGenerateParagraph(apiKey, carData) {
  const prompt = `Write ONE short paragraph (3-5 sentences, under 100 words) for the body of a Facebook Marketplace car listing, in the voice of a real private owner selling their own car (e.g. "has been a great vehicle for our family", "we've taken good care of it") — warm and honest, never mention an auction, dealer, or wholesale.

Do NOT restate price, VIN, or mileage — those are shown separately above this paragraph. Do NOT invent any concrete fact (accident history, number of owners, specific issues) that is not present in the data below — only use what's given. Naturally weave in 2-4 concrete features from the list instead of dumping the whole list. If "Known cosmetic issues" lists anything, honestly note it in one short sentence (like "Please note there is some cosmetic wear on ..."). End with one short reassuring closing sentence. No emojis, no markdown, no headers — plain text only.

Transmission: ${carData.transmission || ''}
Drivetrain: ${carData.drivetrain || ''}
Engine: ${carData.engine || ''}
Body style: ${carData.body || ''}
Exterior color: ${carData.exteriorColor || ''}
Interior color: ${carData.interiorColor || ''}
Notable features: ${(carData.features || []).slice(0, 15).join(', ') || 'none listed'}
Known cosmetic issues: ${(carData.damage || []).join('; ') || 'none reported'}`;

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TEXT_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] })
    }
  );
  const data = await resp.json();
  if (!resp.ok) {
    console.error('[gemini] text generation error:', data);
    throw new Error(data?.error?.message || 'Gemini text API error');
  }
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

async function geminiGenerateDescription(apiKey, carData) {
  const header = buildDescriptionHeader(carData);
  const paragraph = await geminiGenerateParagraph(apiKey, carData);
  return [header, paragraph].filter(Boolean).join('\n\n');
}

async function fetchAsDataUrl(url) {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function dataUrlParts(dataUrl) {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/s);
  if (!match) return null;
  return { mimeType: match[1], base64: match[2] };
}

// Один запрос на редактирование фото: по необходимости (1) добавляет на
// машину номерной знак в нужном месте под правильным углом — НО максимально
// заблюренный, так чтобы ни одну цифру или букву нельзя было разобрать
// (публикуем фото на Facebook Marketplace, реальный номер туда попадать не
// должен — блюр нужен для приватности, сам факт наличия знака только для
// реалистичности фото), и/или (2) заменяет фон на привлекательную парковку
// жилого комплекса с деревьями. Машина сама по себе не должна меняться.
async function geminiEditPhoto(apiKey, imageDataUrl, plateNumber, replaceBackground) {
  const parts = dataUrlParts(imageDataUrl);
  if (!parts) return null;

  const instructions = [];
  if (plateNumber) {
    instructions.push(
      'This vehicle has no visible license plate in this photo. Add a plate-shaped license plate mount in the correct location for this angle (front or rear plate bracket, whichever is visible), sized, angled and lit naturally to match the vehicle and photo perspective. IMPORTANT: the plate itself must be heavily blurred/out-of-focus, like a strong privacy blur or motion blur — it must be completely illegible, with no readable digits, letters, or sharp character edges whatsoever, just a plausible blurred plate-colored rectangle. Do not render any specific, legible characters or text on it — the goal is that nobody can tell what the plate number is.'
    );
  }
  if (replaceBackground) {
    instructions.push(
      'Replace only the background of this photo with an attractive apartment complex parking lot setting — clean paved parking area, nicely landscaped with lush green trees and soft natural daylight.'
    );
  }
  instructions.push(
    'Keep the vehicle itself completely unchanged otherwise: same angle, same colors, same shape, same body lighting and reflections. Do not add any other text, logos, or watermarks.'
  );

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_IMAGE_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: instructions.join(' ') },
            { inlineData: { mimeType: parts.mimeType, data: parts.base64 } }
          ]
        }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
      })
    }
  );
  const data = await resp.json();
  if (!resp.ok) {
    console.warn('[gemini] photo edit error, using original photo:', data);
    return null;
  }
  const outParts = data?.candidates?.[0]?.content?.parts || [];
  const imgPart = outParts.find(p => p.inlineData);
  if (!imgPart) {
    console.warn('[gemini] photo edit: no image in response, using original photo. Full response:', data);
    return null;
  }
  return `data:${imgPart.inlineData.mimeType};base64,${imgPart.inlineData.data}`;
}

// Полный конвейер для одного фото: скачать -> (если нужно) отредактировать через Gemini.
async function processPhoto(apiKey, sourceUrl, plateNumber, replaceBackground) {
  let dataUrl = sourceUrl.startsWith('data:') ? sourceUrl : await fetchAsDataUrl(sourceUrl);

  if (plateNumber || replaceBackground) {
    try {
      const edited = await geminiEditPhoto(apiKey, dataUrl, plateNumber, replaceBackground);
      if (edited) dataUrl = edited;
    } catch (e) {
      console.warn('[gemini] ошибка обработки фото, используем оригинал:', e);
    }
  }

  return dataUrl;
}

self.__geminiPipeline = {
  generateDescription: geminiGenerateDescription,
  processPhoto
};
