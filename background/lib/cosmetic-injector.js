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

/**
 * CSS-файлы, которые вставляются на каждую страницу.
 * cosmetic.css — автогенерированный конвертером,
 * cosmetic-manual.css — ручные правила.
 */
const COSMETIC_CSS = [
    "content/cosmetic.css",
    "content/cosmetic-manual.css"
];

/** Регэксп хостов mail.ru, включая поддомены. */
const MAIL_RU_HOST_RE = /(^|\.)mail\.ru$/;

/**
 * Хосты Яндекса: yandex.ru, yandex.com, yandex.com.tr, yandex.co.il и т.д.
 */
const YANDEX_HOST_RE = /(^|\.)yandex\.[a-z.]+$/;

/**
 * Косметика, привязанная к конкретным сайтам.
 *
 * Эти селекторы нельзя держать в cosmetic-manual.css: файл вставляется
 * на всех страницах, а [isfullscreen="true"] и [id^="ra_"] слишком широкие —
 * на чужом сайте могут скрыть интерфейс. Для каждого элемента проверяем
 * hostname его регэкспом test и вставляем CSS отдельным insertCSS
 * (target без frameIds — все фреймы).
 */
const SITE_CSS = [
    {
        test: MAIL_RU_HOST_RE,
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
            // а data-promo-id и колонка с инлайновой шириной стабильны.
            // Ширина колонки зависит от вёрстки (встречались 160px и
            // 240px), поэтому проверяем только наличие width, а не
            // конкретное значение. Правило применяется и к iframe:
            // site CSS вставляется в подфреймы отдельным вызовом.
            'div:has(> div > [data-promo-id="right-column-noads"]):has(> [style*="width"]) { display: none !important; }',
            // Нативные карточки Mail.ru. Классы sc-* — styled-components;
            // в 1.2.2 эти правила убирали как устаревшие, но карточки
            // снова размечены sc-mokbna («Рекламное объявление»),
            // sc-hvsfq5, sc-1v5ykgi и sc-11jeste. Text-hiding в iframe
            // не работает (там только frame-слой пикера), поэтому
            // текстовый маркер «Рекламное объявление» там не
            // срабатывает — нужен CSS уровня site CSS.
            // :has() по метке не даёт скрыть обычные блоки без рекламы.
            '[class*="sc-hvsfq5"]:has([class*="sc-mokbna"]) { display: none !important; }',
            '[class*="sc-1v5ykgi"]:has([class*="sc-mokbna"]) { display: none !important; }',
            '[class*="sc-11jeste"]:has([class*="sc-mokbna"]) { display: none !important; }',
            // Внешняя обёртка нативного слота: 100px на всю ширину,
            // абсолютное позиционирование. Без неё после скрытия
            // карточки остаётся пустая полоса. Метка та же, поэтому
            // правило не затрагивает обычные 100px-контейнеры без рекламы.
            'div[style*="height: 100px"][style*="position: absolute"][style*="width: 100%"]:has([class*="sc-mokbna"]) { display: none !important; }',
            // Промо-уведомления Mail.ru: стек mini-notify-stack с карточкой
            // DivKit и подписью «Реклама. ООО ВК…». У промо id начинается
            // с wsconf-, а картинка закрытия лежит в /static/octavius/
            // (домен рекламного сервера). Сервисные уведомления в этом
            // стеке идут без этих признаков и остаются видны.
            'div.mini-notify-stack[id^="wsconf-"] { display: none !important; }',
            'div.mini-notify-stack:has(img[src*="/static/octavius/"]) { display: none !important; }'
        ].join("\n")
    },
    {
        test: /(^|\.)rutube\.ru$/,
        css: '[id^="ra_"] { display: none !important; }'
    },
    {
        // Рекламные блоки на выдаче Яндекса. У каждой рекламной ссылки
        // путь /search/_sttc/ — счётчик кликов; у органических
        // результатов его нет. Атрибуты разметки (data-u8ogozq*) Яндекс
        // генерирует и меняет, а путь счётчика стабилен. :has по href
        // слишком широкий для cosmetic-manual.css — держим здесь.
        test: YANDEX_HOST_RE,
        css: [
            'li:has(a[href*="/search/_sttc/"]) { display: none !important; }',
            // Промо «Отключить рекламу» в правой колонке: кнопка ведёт
            // на 360.yandex.ru/premium-plans. Классы блока — хеши, а у
            // кнопки сохраняется префикс DisableAdsButton; :has по прямым
            // потомкам не поднимается к обёрткам страницы.
            'div:has(> div > a[class*="DisableAdsButton"]) { display: none !important; }',
            'div:has(> a[class*="DisableAdsButton"]) { display: none !important; }'
        ].join("\n")
    }
];

/**
 * Собирает site CSS, подходящий под URL страницы.
 *
 * Разбирает hostname через new URL, проверяет каждый элемент SITE_CSS
 * его регэкспом и склеивает подходящие CSS-блоки переводом строки.
 *
 * @param {string} url - URL страницы или фрейма
 * @returns {string} склеенный CSS или пустая строка, если правил нет
 */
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

/**
 * Хосты, на которых insertCSS падает.
 * Chrome Web Store и Google extensions gallery запрещают
 * выполнение любых скриптов и стилей на своих страницах.
 */
const FORBIDDEN_HOSTS = [
    "chrome.google.com",
    "chromewebstore.google.com"
];

/**
 * Проверяет, находится ли URL на хосте, где insertCSS запрещён.
 *
 * Некорректный URL считается разрешённым: вернуть false безопаснее,
 * чем упасть на разборе адреса.
 *
 * @param {string} url - URL страницы
 * @returns {boolean} true, если hostname входит в FORBIDDEN_HOSTS
 */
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
 * 3. Основные content scripts в iframe не работают: в manifest.json
 *    нет all_frames. В подфреймах есть только frame-слой пикера
 *    (element-guards + picker), поэтому text-hiding и observer там
 *    не запускаются, и для рекламы в iframe нужен CSS.
 *
 * @param {chrome.webNavigation.WebNavigationTransitionCallbackDetails} details - событие onCommitted с полями url, tabId и frameId
 * @returns {Promise<void>} завершается после вставки CSS
 */
export async function handleCommitted(details) {
    // Chrome Web Store / extensions gallery — пропускаем.
    if (isForbiddenHost(details.url)) return;

    // Подфреймы: site CSS нужен и там, если верхняя страница — mail.ru.
    if (details.frameId !== 0) {
        await injectSubframeSiteCss(details);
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
        console.error(`[erridyum_adblocker] insertCSS failed (tabId=${details.tabId}, url=${details.url}):`, e);
    }
}

/**
 * Проверяет, принадлежит ли URL домену mail.ru (включая поддомены).
 *
 * @param {string} url - URL страницы или фрейма
 * @returns {boolean} true, если hostname матчится MAIL_RU_HOST_RE
 */
function isMailRuUrl(url) {
    try {
        return MAIL_RU_HOST_RE.test(new URL(url).hostname);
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
 * @param {chrome.webNavigation.WebNavigationTransitionCallbackDetails} details - событие onCommitted подфрейма
 * @returns {Promise<void>} завершается после попытки вставки CSS
 */
async function injectSubframeSiteCss(details) {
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
            `[erridyum_adblocker] subframe insertCSS failed ` +
            `(tabId=${details.tabId}, frameId=${details.frameId}):`,
            e
        );
    }
}
