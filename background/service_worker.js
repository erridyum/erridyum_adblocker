/* ============================================================
   Service worker — точка входа фонового скрипта расширения.

   Что делает:
   1. Инициализирует DNR (rulesets + whitelist-правила).
   2. Слушает изменения storage (enabled, whitelist).
   3. Регистрирует слушателя навигации (для вставки CSS) и сбрасывает
      сессию пикера при переходе main_frame.
   4. Регистрирует обработчик сообщений от popup и content script.

   Что НЕ делает (вынесено в background/lib/):
   - вставка CSS            → background/lib/cosmetic-injector.js
   - загрузка карты          → background/lib/cosmetic-map.js
   - обработка сообщений     → background/lib/message-handler.js
   - патч рекламы YouTube    → background/lib/youtube-ads.js

   ВАЖНО про syncDnrState:
   - вызываем один раз при старте
   - и при изменениях storage (chrome.storage.onChanged)
   - НЕ вызываем из message-handler — это приведёт к race condition

   ВАЖНО про onCommitted:
   - chrome.webNavigation.onCommitted.addListener не поддерживает
     hostNotEquals в UrlFilter. Фильтр только на schemes.
   - Исключение chrome.google.com и chromewebstore.google.com
     делается вручную внутри handleCommitted (см. cosmetic-injector.js).
   ============================================================ */

import { syncDnrState } from "../shared/storage.js";
import { handleCommitted } from "./lib/cosmetic-injector.js";
import { registerMessageHandler } from "./lib/message-handler.js";
import { registerYoutubeAdBlock } from "./lib/youtube-ads.js";
import { stopPickerSession } from "./lib/picker-session.js";

console.log("[erridyum_adblocker] service worker started");

// ------------------------------------------------------------
// 1. Инициализация DNR при старте
// ------------------------------------------------------------
syncDnrState().catch((e) => {
    console.error("[erridyum_adblocker] syncDnrState failed:", e);
});

// ------------------------------------------------------------
// 2. Реакция на изменения storage
// ------------------------------------------------------------
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.enabled || changes.whitelist) {
        syncDnrState().catch((e) => {
            console.error("[erridyum_adblocker] syncDnrState (onChanged) failed:", e);
        });
    }
});

// ------------------------------------------------------------
// 3. Вставка CSS при навигации
//
// Фильтр url принимает массив объектов UrlFilter.
// Поддерживаются: schemes, hostContains, hostEquals, hostPrefix,
// hostSuffix, pathContains/Equals/Prefix/Suffix, queryContains/...
// urlContains/Equals/Matches, originAndPathMatches, urlPrefix/Suffix.
//
// hostNotEquals НЕ поддерживается — исключение хостов делаем
// вручную в handleCommitted (см. cosmetic-injector.js).
// ------------------------------------------------------------
chrome.webNavigation.onCommitted.addListener(
    handleCommitted,
    {
        url: [{ schemes: ["http", "https"] }]
    }
);

// Переход main_frame сбрасывает активную сессию пикера: на новой
// странице пикер не должен оживать сам по себе. Подфреймы сессию
// не сбрасывают — загрузившийся iframe подхватывает активный выбор.
chrome.webNavigation.onCommitted.addListener(
    (details) => {
        if (details.frameId !== 0) return;
        stopPickerSession(details.tabId).catch((e) => {
            console.error("[erridyum_adblocker] stopPickerSession failed:", e);
        });
    },
    {
        url: [{ schemes: ["http", "https"] }]
    }
);

// ------------------------------------------------------------
// 4. Обработчик сообщений
// ------------------------------------------------------------
registerMessageHandler();

// ------------------------------------------------------------
// 5. Патч рекламы YouTube (MAIN-мир, document_start)
//
// Динамически регистрирует content/youtube-page.js: из ответа плеера
// вырезаются рекламные поля. Авто-скип YouTube отключён.
// ------------------------------------------------------------
registerYoutubeAdBlock();