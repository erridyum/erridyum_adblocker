/* ============================================================
   Вставка косметического CSS на страницы.

   Что делает:
   - при навигации на новую страницу вставляет cosmetic.css
     и cosmetic-manual.css (если расширение включено и сайт
     не в белом списке)
   - пропускает chrome.google.com и chromewebstore.google.com
     (insertCSS на них падает с "The extensions gallery cannot
     be scripted")

   Кого зовёт:
   - chrome.scripting.insertCSS — вставка CSS

   Кто зовёт:
   - service_worker.js — регистрирует onCommitted
   ============================================================ */

import { getEnabled, isWhitelisted } from "../../shared/storage.js";

// Файлы CSS, которые вставляем на каждую страницу.
// cosmetic.css — автогенерированный конвертером.
// cosmetic-manual.css — ручные правила (правим руками).
const COSMETIC_CSS = [
    "content/cosmetic.css",
    "content/cosmetic-manual.css"
];

// Косметика, привязанная к конкретным сайтам.
//
// Эти селекторы нельзя держать в cosmetic-manual.css: файл вставляется
// на всех страницах, а [isfullscreen="true"] и [id^="ra_"] слишком
// широкие — на чужом сайте могут скрыть интерфейс. Проверяем hostname
// и вставляем отдельным insertCSS (target без frameIds — все фреймы).
const SITE_CSS = [
    {
        test: /(^|\.)mail\.ru$/,
        css: [
            '[isfullscreen="true"], [id^="trg-b-"] { display: none !important; }',
            // Полноэкранная реклама mail.ru (VK Ads motion-ads). Её скрипт
            // ad.mail.ru/static/motion_lib.js у нас заблокирован, поэтому
            // обёртка не удаляется: удаление живёт в обработчике ad_closed,
            // а его шлёт сама реклама. В итоге пустой div 100vw x 100vh
            // с position: fixed и z-index: 1000 остаётся поверх страницы
            // и перехватывает все клики. Прячем обёртку и её SSP-контейнер.
            '.fullscreen-ad-wrapper, [id^="ssp-b-"] { display: none !important; }',
            // Правый рекламный блок с кнопкой «Убрать рекламу». Классы
            // у него — хеши CSS-модулей и меняются от сборки к сборке,
            // а data-promo-id и колонка width: 240px стабильны. Правило
            // применяется и к iframe: site CSS вставляется в подфреймы
            // отдельным вызовом.
            'div:has(> div > [data-promo-id="right-column-noads"]):has(> [style*="240px"]) { display: none !important; }',
            // Запасные правила для старой вёрстки со sc-*.
            'div[style*="240px"]:has([class*="sc-mokbna"]) { display: none !important; }',
            '[class*="sc-hvsfq5"]:has([class*="sc-mokbna"]) { display: none !important; }',
            '[class*="sc-11jeste"]:has([class*="sc-mokbna"]) { display: none !important; }'
        ].join("\n")
    },
    {
        test: /(^|\.)rutube\.ru$/,
        css: '[id^="ra_"] { display: none !important; }'
    }
];

function siteCssFor(url) {
    let hostname;
    try {
        hostname = new URL(url).hostname;
    } catch {
        return "";
    }

    return SITE_CSS
        .filter((item) => item.test.test(hostname))
        .map((item) => item.css)
        .join("\n");
}

// Хосты, на которых insertCSS падает.
// Chrome Web Store и Google extensions gallery запрещают
// выполнение любых скриптов/стилей на своих страницах.
const FORBIDDEN_HOSTS = [
    "chrome.google.com",
    "chromewebstore.google.com"
];

function isForbiddenHost(url) {
    try {
        const hostname = new URL(url).hostname;
        return FORBIDDEN_HOSTS.includes(hostname);
    } catch {
        return false;
    }
}

/**
 * Обработчик события onCommitted.
 * Вставляем CSS, если расширение включено и сайт не в белом списке.
 *
 * Особенности работы с фреймами (важно, не путать):
 *
 * 1. onCommitted срабатывает на каждый фрейм. Для main_frame вставляем
 *    общий cosmetic.css и site CSS; для подфреймов mail.ru — только
 *    site CSS: правая рекламная колонка может жить в iframe.
 *
 * 2. insertCSS с target: { tabId } не гарантирует CSS во фрейме,
 *    который загрузится позже. Поэтому на onCommitted подфрейма
 *    вставляем site CSS отдельным вызовом с frameIds: [frameId].
 *
 * 3. Content scripts (content/*.js) в iframe НЕ работают: в manifest.json
 *    нет all_frames. Поэтому в iframe работает только CSS.
 *
 * @param {Object} details - объект события от chrome.webNavigation
 */
export async function handleCommitted(details) {
    // Chrome Web Store / extensions gallery — пропускаем.
    if (isForbiddenHost(details.url)) return;

    // Подфреймы: site CSS нужен и там, если верхняя страница — mail.ru.
    if (details.frameId !== 0) {
        await injectMailRuFrameCss(details);
        return;
    }

    try {
        const enabled = await getEnabled();
        if (!enabled) return;

        const whitelisted = await isWhitelisted(details.url);
        if (whitelisted) return;

        await chrome.scripting.insertCSS({
            target: { tabId: details.tabId },
            files: COSMETIC_CSS
        });

        const siteCss = siteCssFor(details.url);
        if (siteCss) {
            await chrome.scripting.insertCSS({
                target: { tabId: details.tabId },
                css: siteCss
            });
        }
    } catch (e) {
        console.error(`[erst_dev_adblocker] insertCSS failed (tabId=${details.tabId}, url=${details.url}):`, e);
    }
}

function isMailRuUrl(url) {
    try {
        return /(^|\.)mail\.ru$/.test(new URL(url).hostname);
    } catch {
        return false;
    }
}

/**
 * Вставляет site CSS в подфрейм, если верхняя страница — mail.ru.
 *
 * iframe может быть кросс-доменным (рекламный виджет), но правила нужны
 * именно на странице mail.ru, поэтому ориентируемся на URL main_frame.
 *
 * @param {Object} details - объект события chrome.webNavigation.onCommitted
 */
async function injectMailRuFrameCss(details) {
    try {
        const main = await chrome.webNavigation.getFrame({
            tabId: details.tabId,
            frameId: 0
        });
        if (!main || !isMailRuUrl(main.url)) return;

        const enabled = await getEnabled();
        if (!enabled) return;
        if (await isWhitelisted(main.url)) return;

        const css = siteCssFor(main.url);
        if (!css) return;

        await chrome.scripting.insertCSS({
            target: {
                tabId: details.tabId,
                frameIds: [details.frameId]
            },
            css
        });
    } catch (e) {
        console.error(
            `[erst_dev_adblocker] subframe insertCSS failed ` +
            `(tabId=${details.tabId}, frameId=${details.frameId}):`,
            e
        );
    }
}
