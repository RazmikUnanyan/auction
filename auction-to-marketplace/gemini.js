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

async function geminiGenerateDescription(apiKey, carData) {
  const prompt = `Write an appealing, honest Facebook Marketplace listing description for a used car, written as a private seller (do not mention any auction). Keep it under 130 words, plain text, no emojis, no headers.

Year: ${carData.year || ''}
Make: ${carData.make || ''}
Model: ${carData.model || ''} ${carData.trim || ''}
Mileage: ${carData.mileage || ''} miles
Transmission: ${carData.transmission || ''}
Drivetrain: ${carData.drivetrain || ''}
Engine: ${carData.engine || ''}
Body style: ${carData.body || ''}
Exterior color: ${carData.exteriorColor || ''}
Interior color: ${carData.interiorColor || ''}
Notable features: ${(carData.features || []).slice(0, 15).join(', ') || 'none listed'}
Known cosmetic issues to mention honestly: ${(carData.damage || []).join('; ') || 'none reported'}`;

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
