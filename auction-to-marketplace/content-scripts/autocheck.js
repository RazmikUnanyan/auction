// Страница отчёта AutoCheck — парсит структурированные поля прямо со
// страницы и одним POST-запросом отправляет их на дашборд. Experian отдаёт
// РАЗНУЮ вёрстку в зависимости от того, откуда открыт отчёт:
//   - CarMax (autocheck.com/reportservice/report/fullReport/... либо
//     встроено в carmaxauctions.com/autocheck/{VIN}) — "Full Report",
//     разбирает scrapeAutoCheckFull().
//   - ADESA (marketplace.adesa.com) отдаёт ссылку на статический HTML в
//     Azure Blob Storage вида https://cvnauctionvehicleprod.blob.core.
//     windows.net/auto-check/SummaryReports/{VIN}/{guid}.html?<SAS-токен> —
//     это "Summary Report", совсем другая вёрстка (короче: нет детальной
//     истории/recall-таблиц/секции Odometer Check), разбирает
//     scrapeAutoCheckSummary(). scrapeAutoCheck() пробует оба парсера по
//     очереди.
//
// Разметка обоих форматов подтверждена по РЕАЛЬНОМУ HTML (прислан
// пользователем 2026-09-18 — Full Report, 2026-09-19 — Summary Report), а
// не собрана по памяти:
//   Full Report:
//   - .decode-box-row .decode-label / .decode-data — сводка вверху отчёта
//     (VIN, класс, возраст, страна сборки, последний пробег+дата).
//   - #at-glance .card .large-title / .card-footer-text-adjustment —
//     карточки "Vehicle History at a Glance" (State Title Brand, Accident /
//     Damage, Open Recall Check и т.п.) — это и есть проверка по пунктам,
//     сохраняем как autoCheckProblems.
//   - .owner-card-header-detail (<strong>Owned From:</strong><span>...</span>) —
//     блок последнего владельца.
//   - table.table-stripedX — таблицы событий (desktop-вёрстка; мобильная
//     версия того же контента свёрстана через div/p и этим селектором не
//     задевается, так что данные не задваиваются).
//   Summary Report:
//   - .veh-info.rTable .rTableRow > .vehinfoCell + .vehinfoCell.rTableCellValue —
//     VIN/класс/возраст/страна сборки.
//   - .recordSummary-body .rTableRow > .rTableCell + .rTableCellResult.rTableCellValue —
//     штат/номер title/дата владельца/дата последнего события/одометр/
//     число записей истории.
//   - .vehicleCheck-body .rTableRow с .vehicleCheck-result (Yes/No) —
//     плоский список пунктов проверки (и "Problem(s) Reported", и
//     "Information Reported" — обе секции идут в одну autoCheckProblems).
// Если Experian поменяет вёрстку — чини по тому же принципу: DevTools на
// странице отчёта, ищи строки "[autocheck]" в консоли.
//
// Машину, к которой относится отчёт, узнаём по ?carId=... в адресе страницы —
// его подставляет дашборд в ссылку "Отчёт AutoCheck" на карточке машины
// (см. app/[locale]/cars/[id]/page.tsx, withCarId()), либо (если параметра
// нет — например, страница открылась не через дашборд) ищем машину на
// дашборде по VIN, который сами же распознали со страницы (см. resolveCarId
// ниже).

console.log('[autocheck] content script loaded');

function sleep(ms) {
  return new Promise((res) => setTimeout(res, ms));
}

function normalizeLabel(s) {
  return (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// <div class="decode-label">VIN:</div><div class="decode-data">...</div>
function decodeBoxValue(label) {
  const target = normalizeLabel(label);
  const rows = Array.from(document.querySelectorAll('.decode-box-row'));
  for (const row of rows) {
    const labelEl = row.querySelector('.decode-label');
    if (!labelEl) continue;
    const text = normalizeLabel(labelEl.textContent).replace(/:$/, '');
    if (text !== target) continue;
    const dataEl = row.querySelector('.decode-data');
    if (dataEl && dataEl.textContent.trim()) return dataEl.textContent.trim();
  }
  return '';
}

// Карточки "Vehicle History at a Glance" — проверка по пунктам ("State Title
// Brand: Clean", "Open Recall Check: 2 Open Recall(s)" и т.п.).
function scrapeProblems() {
  const problems = {};
  const cards = document.querySelectorAll('#at-glance .card');
  cards.forEach((card) => {
    const titleEl = card.querySelector('.large-title');
    if (!titleEl) return;
    const title = titleEl.textContent.trim();
    if (!title) return;
    const statusEl = card.querySelector('.card-footer-text-adjustment');
    const status = statusEl ? statusEl.textContent.trim() : '';
    if (status) problems[title] = status;
  });
  return problems;
}

// Последний по документу блок .owner-card-header-detail с нужным лейблом —
// ищем с конца, чтобы получить данные САМОГО СВЕЖЕГО владельца.
function ownerHeaderField(label) {
  const target = normalizeLabel(label);
  const blocks = Array.from(document.querySelectorAll('.owner-card-header-detail'));
  for (let i = blocks.length - 1; i >= 0; i--) {
    const strong = blocks[i].querySelector('strong');
    if (!strong || !normalizeLabel(strong.textContent).startsWith(target)) continue;
    const span = blocks[i].querySelector('span');
    if (span && span.textContent.trim()) return span.textContent.trim();
  }
  return '';
}

// Последняя строка последней таблицы событий — самое недавнее событие.
function lastHistoryRowField(columnLabel) {
  const tables = Array.from(document.querySelectorAll('table.table-stripedX'));
  if (!tables.length) return '';
  const lastTable = tables[tables.length - 1];
  const headers = Array.from(lastTable.querySelectorAll('thead th')).map((th) => normalizeLabel(th.textContent));
  const colIndex = headers.indexOf(normalizeLabel(columnLabel));
  if (colIndex === -1) return '';
  const rows = Array.from(lastTable.querySelectorAll('tbody tr'));
  for (let i = rows.length - 1; i >= 0; i--) {
    const cells = rows[i].querySelectorAll('td');
    const text = cells[colIndex] ? cells[colIndex].textContent.trim() : '';
    if (text) return text;
  }
  return '';
}

function totalHistoryRecords() {
  const count = document.querySelectorAll('table.table-stripedX tbody tr').length;
  return count || null;
}

// Полный список событий (все таблицы table.table-stripedX, не только
// последняя строка, как в lastHistoryRowField). Колонки берём динамически из
// <thead th> каждой таблицы — так не нужно угадывать точные названия
// (Location/Event Date/Data Source/...), и если Experian добавит/уберёт
// колонку, событие всё равно попадёт в дашборд, просто с другим набором
// ключей.
function scrapeHistoryEvents() {
  const events = [];
  document.querySelectorAll('table.table-stripedX').forEach((table) => {
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim().replace(/\s+/g, ' '));
    if (!headers.length) return;
    table.querySelectorAll('tbody tr').forEach((row) => {
      const cells = row.querySelectorAll('td');
      if (!cells.length) return;
      const event = {};
      headers.forEach((header, i) => {
        if (!header) return;
        event[header] = cells[i] ? cells[i].textContent.trim().replace(/\s+/g, ' ') : '';
      });
      events.push(event);
    });
  });
  return events;
}

// Секция Recall — селекторы (#recallSection .rTableRow / .rTableCell) не
// подтверждены на реальном отчёте (только по описанию разметки), поэтому
// намеренно защищено: если разметка другая, просто вернёт [] и остальной
// парсинг не пострадает. Если что-то не приходит в дашборд — проверь в
// DevTools на странице отчёта реальные селекторы этой секции и поправь здесь.
function scrapeRecalls() {
  const recalls = [];
  document.querySelectorAll('#recallSection .rTableRow').forEach((row) => {
    const cells = row.querySelectorAll('.rTableCell');
    if (cells.length < 4) return;
    recalls.push({
      date: cells[0].textContent.trim(),
      type: cells[1].textContent.trim(),
      number: cells[2].textContent.trim(),
      description: cells[3].textContent.trim().replace(/\s+/g, ' '),
    });
  });
  return recalls;
}

// Секция Odometer Check (#odometer .odometer-box) — как и с recall'ами,
// селекторы не подтверждены на реальном отчёте; при пустом результате
// odometerChecks просто останется [].
function scrapeOdometerChecks() {
  const checks = [];
  document.querySelectorAll('#odometer .odometer-box').forEach((box) => {
    const titleEl = box.querySelector('.box-title-odometer');
    if (!titleEl) return;
    const resultEl = box.querySelector('.odometer-box-text span');
    checks.push({
      title: titleEl.textContent.trim(),
      result: resultEl ? resultEl.textContent.trim() : '',
    });
  });
  return checks;
}

// btoa() падает на не-latin1 символах (кириллица в адресах штатов и т.п.) —
// стандартный обходной путь для unicode-safe base64 в браузере без Buffer.
function toBase64Unicode(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

// Полный HTML страницы отчёта как есть — сохраняется на дашборде тем же
// способом, что и вручную загруженный файл отчёта (car.reportFileData, см.
// POST /api/cars/[id]/report на дашборде), чтобы AI-анализ (/api/analyze,
// extractReportText) мог вытащить из него текст без ручной загрузки.
// Серверный fetch(autocheckUrl) для этого не подходит: CarMax отдаёт
// /autocheck/{VIN} как пустую SPA-страницу без авторизации сервера
// (проверено — обычный curl без cookies получает только shell), так что
// единственный способ забрать реальный контент — это здесь, из уже
// залогиненной вкладки.
function captureReportHtml() {
  try {
    return toBase64Unicode(document.documentElement.outerHTML);
  } catch (e) {
    console.error('[autocheck] не удалось сохранить HTML отчёта:', e);
    return '';
  }
}

// Возвращает null, если страница не похожа на Full Report (нет VIN) —
// чтобы scrapeAutoCheck() мог откатиться на scrapeAutoCheckSummary().
function scrapeAutoCheckFull() {
  const vin = decodeBoxValue('VIN');
  if (!vin || vin.length < 11) return null;

  // "Last Reported Odometer:" -> "85,436 (10/21/2025)"
  const odometerRaw = decodeBoxValue('Last Reported Odometer');
  const odometerMatch = odometerRaw.match(/([\d,]+)\s*\(([^)]+)\)/);
  const odometer = odometerMatch ? parseInt(odometerMatch[1].replace(/,/g, ''), 10) : null;
  const odometerDate = odometerMatch ? odometerMatch[2].trim() : '';

  return {
    vin,
    carClass: decodeBoxValue('Class'),
    vehicleAge: decodeBoxValue('Vehicle Age'),
    lastState: lastHistoryRowField('Location'),
    titleNumber: '', // в этом отчёте номер title не показывается — оставляем пустым
    ownerStartDate: ownerHeaderField('Owned From') || decodeBoxValue('Estimated In Service'),
    lastEventDate: lastHistoryRowField('Event Date'),
    odometer,
    odometerDate,
    recordCount: totalHistoryRecords(),
    problems: scrapeProblems(),
    recalls: scrapeRecalls(),
    odometerChecks: scrapeOdometerChecks(),
    historyEvents: scrapeHistoryEvents(),
    reportHtml: captureReportHtml(),
  };
}

// ---- Summary Report (ADESA — Azure Blob Storage, см. комментарий вверху
// файла) — короткий формат, без детальной истории/recall'ов/odometer-check
// секции. VIN/класс/возраст лежат в .veh-info.rTable, остальная сводка
// (штат/title/владелец/событие/одометр/число записей) — в
// .recordSummary-body, пункты проверки — в .vehicleCheck-body.
function summaryVehInfoValue(label) {
  const target = normalizeLabel(label);
  const rows = Array.from(document.querySelectorAll('.veh-info.rTable .rTableRow'));
  for (const row of rows) {
    const cells = row.querySelectorAll('.vehinfoCell');
    if (cells.length < 2) continue;
    const text = normalizeLabel(cells[0].textContent).replace(/:$/, '');
    if (text !== target) continue;
    if (cells[1].textContent.trim()) return cells[1].textContent.trim();
  }
  return '';
}

function summaryRecordValue(label) {
  const target = normalizeLabel(label);
  const rows = Array.from(document.querySelectorAll('.recordSummary-body .rTableRow'));
  for (const row of rows) {
    const labelEl = row.querySelector('.rTableCell');
    const valueEl = row.querySelector('.rTableCellResult');
    if (!labelEl || !valueEl) continue;
    const text = normalizeLabel(labelEl.textContent).replace(/:$/, '');
    if (text !== target) continue;
    if (valueEl.textContent.trim()) return valueEl.textContent.trim();
  }
  return '';
}

// "Detailed Vehicle Check" — плоский список Yes/No (и "Problem(s)
// Reported", и "Information Reported" — обе секции складываем в один
// объект). Строки-заголовки секций (класс gradient-hr) пропускаем — у них
// нет .vehicleCheck-result.
function summaryProblems() {
  const problems = {};
  document.querySelectorAll('.vehicleCheck-body .rTableRow').forEach((row) => {
    const resultEl = row.querySelector('.vehicleCheck-result');
    if (!resultEl) return;
    const labelEl = Array.from(row.querySelectorAll('.rTableCellProblem')).find(
      (c) => c !== resultEl && !c.classList.contains('imageCell')
    );
    const label = labelEl ? labelEl.textContent.trim() : '';
    if (!label) return;
    problems[label] = resultEl.textContent.trim();
  });
  return problems;
}

// Возвращает null, если страница не похожа на Summary Report (нет VIN).
function scrapeAutoCheckSummary() {
  const vin = summaryVehInfoValue('VIN');
  if (!vin || vin.length < 11) return null;

  const odometerRaw = summaryRecordValue('Last reported odometer reading');
  const odometerMatch = odometerRaw.match(/([\d,]+)\s*\(([^)]+)\)/);
  const odometer = odometerMatch ? parseInt(odometerMatch[1].replace(/,/g, ''), 10) : null;
  const odometerDate = odometerMatch ? odometerMatch[2].trim() : '';

  const recordCountRaw = summaryRecordValue('Number of historical records');
  const recordCount = recordCountRaw ? parseInt(recordCountRaw.replace(/[^\d]/g, ''), 10) || null : null;

  return {
    vin,
    carClass: summaryVehInfoValue('Class'),
    vehicleAge: summaryVehInfoValue('Vehicle Age'),
    lastState: summaryRecordValue('Last reported state or province'),
    titleNumber: summaryRecordValue('Last reported title number'),
    ownerStartDate: summaryRecordValue('Current owner start date'),
    lastEventDate: summaryRecordValue('Last reported event date'),
    odometer,
    odometerDate,
    recordCount,
    problems: summaryProblems(),
    recalls: [], // не показываются в Summary Report
    odometerChecks: [], // не показываются в Summary Report
    historyEvents: [], // не показываются в Summary Report
    reportHtml: captureReportHtml(),
  };
}

// ---- Snapshot Report (Manheim — кнопка "View Report" на карточке машины,
// vehiclehistservice.manheim.com/vehiclehistservice/autocheckreport?vin=...).
// Разметка подтверждена по реальному HTML (прислан пользователем 2026-10-07).
// Короткий отчёт: шапка (год/модель, h2.vin), .veh-info.rTable с числом
// событий / владельцев / аварий, последняя дата и пробег (<p><span>Label:
// </span><span>value</span></p>), AutoCheck Score с таблицей факторов
// (Positive / Negative Factors) и список проверок .summarycheckCellText
// ("Damage Check - <span class=resulttext-bad>Damage Reported</span>").
// Детальной истории, recall-таблиц и номера title здесь нет.
function snapshotRowValue(label) {
  const target = normalizeLabel(label);
  for (const row of document.querySelectorAll('.veh-info.rTable .rTableRow')) {
    const labelEl = row.querySelector('.rTableCell');
    if (!labelEl || normalizeLabel(labelEl.textContent) !== target) continue;
    const valueEl = labelEl.nextElementSibling;
    if (valueEl && valueEl.textContent.trim()) return valueEl.textContent.trim();
  }
  return '';
}

// <p><span>Last Reported Mileage: </span><span>114,663</span></p>
function snapshotPairValue(label) {
  const target = normalizeLabel(label);
  for (const span of document.querySelectorAll('p > span:first-child')) {
    if (normalizeLabel(span.textContent).replace(/:$/, '') !== target) continue;
    const valueEl = span.nextElementSibling;
    if (valueEl && valueEl.textContent.trim()) return valueEl.textContent.trim();
  }
  return '';
}

// Проверки по пунктам: "Major State Title Brand Check" -> "OK",
// "Damage Check" -> "Damage Reported" и т.п. Плюс факторы, которые ПОНИЖАЮТ
// AutoCheck Score (например "Frame") — отдельным пунктом, это важный сигнал.
function snapshotProblems() {
  const problems = {};
  document.querySelectorAll('.summarycheckCellText').forEach((cell) => {
    const resultEl = cell.querySelector('span[class*="resulttext"]');
    if (!resultEl) return;
    const label = (cell.childNodes[0] ? cell.childNodes[0].textContent : '').replace(/\s*-\s*$/, '').trim();
    const result = resultEl.textContent.trim();
    if (label && result) problems[label] = result;
  });

  const accidents = parseInt(snapshotRowValue('Number of Accidents'), 10);
  if (accidents > 0) problems['Number of Accidents'] = `${accidents} reported`;

  const negative = [];
  document.querySelectorAll('table').forEach((table) => {
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => normalizeLabel(th.textContent));
    const col = headers.indexOf('negative factors');
    if (col === -1) return;
    table.querySelectorAll('tbody tr').forEach((row) => {
      const cell = row.querySelectorAll('td')[col];
      const text = cell ? cell.textContent.trim() : '';
      if (text) negative.push(text);
    });
  });
  if (negative.length) problems['Score Negative Factors'] = negative.join(', ');
  return problems;
}

// Возвращает null, если страница не похожа на Snapshot Report.
function scrapeAutoCheckSnapshot() {
  const vinEl = document.querySelector('h2.vin span');
  const vin = vinEl ? vinEl.textContent.trim() : '';
  if (!vin || vin.length < 11 || !document.querySelector('.summarycheckCellText')) return null;

  const mileage = parseInt(snapshotPairValue('Last Reported Mileage').replace(/[^\d]/g, ''), 10);
  const recordCount = parseInt(snapshotRowValue('No. of Historical Events').replace(/[^\d]/g, ''), 10);
  // "Other comparable <b>2019</b> vehicles in the <b>Van - Mini</b> ..." — класс машины.
  const scoreBolds = Array.from(document.querySelectorAll('.score-details b')).map((b) => b.textContent.trim());

  return {
    vin,
    carClass: scoreBolds[1] || '',
    vehicleAge: '',
    lastState: '',
    titleNumber: '',
    ownerStartDate: '',
    lastEventDate: snapshotPairValue('Last Reported Event Date'),
    odometer: Number.isFinite(mileage) ? mileage : null,
    odometerDate: '',
    recordCount: Number.isFinite(recordCount) ? recordCount : null,
    problems: snapshotProblems(),
    recalls: [], // не показываются в Snapshot Report
    odometerChecks: [],
    historyEvents: [],
    reportHtml: captureReportHtml(),
  };
}

// Пробует форматы отчёта по очереди — какой подойдёт, тот и парсим.
function scrapeAutoCheck() {
  return scrapeAutoCheckFull() || scrapeAutoCheckSummary() || scrapeAutoCheckSnapshot();
}

// Запросы к дашборду идут через фоновый воркер: со страницы CarMax браузер
// блокирует fetch на localhost (Local Network Access), у воркера этого нет.
function dashboardFetch(path, method, body) {
  return chrome.runtime.sendMessage({ type: 'DASHBOARD_FETCH', path, method, body })
    .then((r) => r || { ok: false, status: 0, error: 'no-response' })
    .catch((e) => ({ ok: false, status: 0, error: String(e) }));
}

async function sendToDashboard(carId, dashboardUrl, apiKey, data) {
  try {
    const resp = await dashboardFetch(`/api/cars/${carId}/autocheck`, 'POST', data);
    if (!resp.ok) throw new Error(resp.error || 'HTTP ' + resp.status);
    console.log('[autocheck] данные отчёта отправлены в dashboard:', data);
  } catch (e) {
    console.error('[autocheck] не удалось отправить в dashboard:', e);
  }
}

// carId из ?carId= в адресе (см. withCarId() в app/[locale]/cars/[id]/page.tsx)
// доходит сюда, только если ссылка "Отчёт AutoCheck" ведёт СРАЗУ на страницу
// autocheck.com. На практике CarMax отдаёт свою собственную страницу
// /autocheck/{VIN} на carmaxauctions.com (SPA, без HTTP-редиректа на
// autocheck.com — проверено curl'ом), а дальнейший переход на настоящий
// отчёт делает её собственный JS — карта carId с исходной ссылки туда не
// долетает. Поэтому если ?carId= нет, ищем машину на дашборде по VIN,
// который только что сами же распознали со страницы отчёта — это надёжнее,
// чем полагаться на то, что query-параметр переживёт чужую SPA-навигацию.
async function resolveCarId(urlCarId, dashboardUrl, apiKey, vin) {
  if (urlCarId) return urlCarId;
  if (!vin) return null;
  try {
    const resp = await dashboardFetch(`/api/cars?vin=${encodeURIComponent(vin)}`);
    if (!resp.ok) return null;
    const car = resp.json;
    return car && car.id ? car.id : null;
  } catch (e) {
    console.error('[autocheck] не удалось найти машину по VIN на дашборде:', e);
    return null;
  }
}

// Сигнал фоновому воркеру расширения, что скрипт закончил работу на этой
// странице — если вкладку открыл сам воркер (автозапуск после кнопки
// "+ В Dashboard", см. background.js), он по этому сигналу сразу её закроет,
// не дожидаясь своего запасного таймаута. Если вкладку открыл сам
// пользователь вручную — воркер это игнорирует (см. autoCheckTabTimers
// в background.js), так что никакой активно открытой вкладке это не мешает.
function notifyDone() {
  try {
    chrome.runtime.sendMessage({ type: 'AUTOCHECK_DONE' });
  } catch {
    // service worker мог быть неактивен/выгружен — не критично, воркер
    // всё равно закроет вкладку по своему запасному таймауту.
  }
}

(async () => {
  try {
    const { dashboardUrl, apiKey } = await chrome.storage.local.get(['dashboardUrl', 'apiKey']);
    if (!dashboardUrl) {
      console.warn('[autocheck] в настройках расширения не указан адрес dashboard.');
      return;
    }
    if (!apiKey) {
      console.warn('[autocheck] в настройках расширения не указан API-ключ.');
      return;
    }

    // Отчёт может дорисовываться асинхронно — поллим появление VIN вместо
    // одного фиксированного sleep.
    const start = Date.now();
    let data = null;
    while (Date.now() - start < 8000) {
      data = scrapeAutoCheck();
      if (data) break;
      await sleep(400);
    }

    if (!data) {
      console.warn('[autocheck] не нашёл данные отчёта на странице за 8 секунд.');
      return;
    }

    console.log('[autocheck] распознанные данные:', data);

    const params = new URLSearchParams(window.location.search);
    const carId = await resolveCarId(params.get('carId'), dashboardUrl, apiKey, data.vin);
    if (!carId) {
      console.warn(`[autocheck] не смог определить машину дашборда: нет ?carId= в адресе и в дашборде не нашлась машина с VIN ${data.vin}. Сначала сохрани эту машину в дашборд.`);
      return;
    }

    await sendToDashboard(carId, dashboardUrl, apiKey, data);
  } finally {
    notifyDone();
  }
})();
