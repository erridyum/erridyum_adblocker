/* ============================================================
   Реклама YouTube: регистрация MAIN-world скрипта на document_start.

   Скрипт content/youtube-page.js регистрируется динамически через
   chrome.scripting.registerContentScripts (Chrome 102+) с
   world: "MAIN", runAt: "document_start", allFrames: true. Так он
   выполняется до инлайновых скриптов страницы и успевает снять
   рекламные поля с первого ответа плеера.

   Регистрация зависит от состояния расширения:
   - enabled = false — скрипт снимается с регистрации;
   - сайт в белом списке — его хост попадает в excludeMatches.

   Регистрация сохраняется между перезапусками браузера
   (persistAcrossSessions), а при изменении настроек обновляется
   через chrome.storage.onChanged.
   ============================================================ */

import { getEnabled, isWhitelisted } from "../../shared/storage.js";

/** id динамически зарегистрированного content script. */
const SCRIPT_ID = "erridyum-youtube-page";

/** Страницы YouTube, включая встраиваемые плееры и music. */
const YOUTUBE_MATCHES = [
    "*://youtube.com/*",
    "*://*.youtube.com/*",
    "*://youtube-nocookie.com/*",
    "*://*.youtube-nocookie.com/*"
];

/** Хосты YouTube, для которых проверяется белый список. */
const YOUTUBE_HOSTS = [
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com"
];

/**
 * Регистрирует слушатели состояния расширения и синхронизирует
 * регистрацию MAIN-world скрипта. Вызывается один раз при старте
 * service worker, слушатели — синхронно на верхнем уровне.
 *
 * @returns {void}
 */
export function registerYoutubeAdBlock() {
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        if (changes.enabled || changes.whitelist) {
            void syncYoutubeAdScript();
        }
    });

    chrome.runtime.onInstalled.addListener(() => {
        void syncYoutubeAdScript();
    });

    chrome.runtime.onStartup.addListener(() => {
        void syncYoutubeAdScript();
    });

    void syncYoutubeAdScript();
}

/**
 * Приводит регистрацию скрипта в соответствие с enabled и белым списком:
 * включает, выключает или обновляет excludeMatches.
 *
 * @returns {Promise<void>}
 */
async function syncYoutubeAdScript() {
    try {
        const enabled = await getEnabled();
        const registered = await chrome.scripting.getRegisteredContentScripts({
            ids: [SCRIPT_ID]
        });

        if (!enabled) {
            if (registered.length > 0) {
                await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
            }
            return;
        }

        /** @type {chrome.scripting.RegisteredContentScript} */
        const script = {
            id: SCRIPT_ID,
            matches: YOUTUBE_MATCHES,
            excludeMatches: await whitelistedYoutubeMatches(),
            js: ["content/youtube-page.js"],
            runAt: "document_start",
            allFrames: true,
            world: "MAIN",
            persistAcrossSessions: true
        };

        if (registered.length > 0) {
            await chrome.scripting.updateContentScripts([script]);
        } else {
            await chrome.scripting.registerContentScripts([script]);
        }
    } catch (e) {
        console.error("[erridyum_adblocker] youtube ad script sync failed:", e);
    }
}

/**
 * Собирает excludeMatches для хостов YouTube, которые есть в белом списке.
 *
 * @returns {Promise<string[]>} шаблоны хостов для excludeMatches
 */
async function whitelistedYoutubeMatches() {
    const exclude = [];
    for (const host of YOUTUBE_HOSTS) {
        if (await isWhitelisted(`https://${host}/`)) {
            exclude.push(`*://${host}/*`);
        }
    }
    return exclude;
}
