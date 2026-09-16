// Service worker живёт независимо от попапа — попап можно закрыть в любой
// момент, обработка (генерация описания + фото через Gemini) продолжится
// здесь и не оборвётся.
importScripts('gemini.js');

chrome.runtime.onInstalled.addListener(() => {
  console.log('Auction → FB Marketplace: установлено');
});

async function setProgress(carId, text) {
  await chrome.storage.local.set({ [`progress_${carId}`]: text });
}

async function processCar(carId, apiKey, watermarkText, replaceBackground, selectedIndices) {
  const { carList } = await chrome.storage.local.get('carList');
  const car = (carList || []).find(c => c.id === carId);
  if (!car) {
    await setProgress(carId, 'error: ' + chrome.i18n.getMessage('backgroundCarNotFound'));
    return;
  }

  const indicesToProcess = new Set(
    Array.isArray(selectedIndices) && selectedIndices.length
      ? selectedIndices
      : [0, 1, 2].filter(i => i < car.images.length)
  );

  await setProgress(carId, chrome.i18n.getMessage('backgroundGeneratingDescription'));
  try {
    car.description = await self.__geminiPipeline.generateDescription(apiKey, car);
  } catch (e) {
    console.error('[background] ошибка генерации описания:', e);
    await setProgress(carId, 'error: ' + e.message);
    return;
  }

  const total = car.images.length;
  const toProcessCount = indicesToProcess.size;
  let doneCount = 0;
  const processedImages = [];
  for (let i = 0; i < total; i++) {
    if (indicesToProcess.has(i)) {
      doneCount++;
      await setProgress(carId, chrome.i18n.getMessage('backgroundProcessingPhoto', [String(doneCount), String(toProcessCount)]));
      try {
        const processed = await self.__geminiPipeline.processPhoto(
          apiKey, car.images[i], watermarkText, replaceBackground
        );
        processedImages.push(processed);
      } catch (e) {
        console.warn('[background] не удалось обработать фото', i, e);
        processedImages.push(car.images[i]); // используем оригинал при ошибке
      }
    } else {
      // Остальные фото загружаем как есть, без обработки.
      processedImages.push(car.images[i]);
    }
    // Сохраняем промежуточный результат, чтобы попап видел прогресс даже
    // если его открыли посреди процесса.
    car.images = processedImages.concat(car.images.slice(processedImages.length));
    const idx = carList.findIndex(c => c.id === carId);
    carList[idx] = car;
    await chrome.storage.local.set({ carList });
  }

  car.images = processedImages;
  const idx = carList.findIndex(c => c.id === carId);
  carList[idx] = car;
  await chrome.storage.local.set({ carList });
  await setProgress(carId, 'done');
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'PROCESS_CAR') {
    processCar(msg.carId, msg.apiKey, msg.watermarkText, msg.replaceBackground, msg.selectedIndices);
    sendResponse({ started: true });
    return true;
  }
});
