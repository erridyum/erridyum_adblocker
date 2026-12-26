/* ============================================================
   Авто-скип рекламы в видео.

   Поддерживаемые сайты:
   - VK Video — клик по кнопке «Пропустить»
   - RuTube — клик по кнопке + mute/ускорение рекламного <video>

   YouTube пока не обрабатывается: реклама играет как обычно, без
   ускорения и оверлея «Пропуск рекламы…». Обработку YouTube вернём
   отдельным решением, когда будет надёжный способ отлавливать рекламу.

   ВАЖНО про селекторы:
   - НЕ используем широкие селекторы вида [class*="skip-ad"].
     Такой селектор матчит любой элемент с подстрокой в class
     (skip-ads-info, no-skip-ad, dont-skip-ad, skip-ad-signup)
     и кликает по нему каждые 500 мс на всех сайтах.
     Только точечные селекторы для конкретных плееров.

   ВАЖНО про хосты:
   - muteAdVideos работает только на RuTube.
   - trySkipButton вызывается только из веток RuTube/VK.
   ============================================================ */

/* exported startAutoSkip */

/** Префикс для сообщений в консоли. */
const LOG = "[erridyum_adblocker]";

/** Точечные селекторы кнопок «Пропустить» для конкретных плееров. */
const SKIP_SELECTORS = [
    '[data-testid="ad-skip-button"]'             // VK Video
];

/** Скорость, на которой проматывается рекламное видео RuTube. */
const AD_VIDEO_SPEED = 16;

/** Хосты RuTube. */
const RUTUBE_HOSTS = [
    "rutube.ru",
    "www.rutube.ru"
];

/**
 * Селекторы рекламных видео на RuTube. AdFox SDK вставляет <video>
 * поверх основного плеера. Косметика его скрывает, но звук остаётся —
 * эти селекторы нужны, чтобы замьютить и ускорить.
 */
const RUTUBE_AD_VIDEO_SELECTORS = [
    'video[data-testid="advert-video"]',
    'video.raichu-adver-tag'
];

/**
 * Проверяет, что страница открыта на одном из хостов RuTube.
 *
 * @returns {boolean} true для хостов из RUTUBE_HOSTS
 */
function isRutubeHost() {
    return RUTUBE_HOSTS.includes(window.location.hostname);
}

// ------------------------------------------------------------
// Клик по кнопке «Пропустить».
//
// Клик выполняется только по кликабельным элементам (button,
// a, input[type=button|submit]) и только если элемент видим
// (getBoundingClientRect width/height > 0) и не disabled.
// ------------------------------------------------------------

/**
 * Проверяет, что элемент — видимая кликабельная кнопка (button, a,
 * input с type=button или submit) и не disabled.
 *
 * @param el - проверяемый элемент
 * @returns {boolean} true, если по элементу можно кликнуть
 */
function isClickableButton(el) {
    if (!el) return false;
    if (el.disabled) return false;

    const tag = el.tagName;
    const isButton =
        tag === "BUTTON" ||
        tag === "A" ||
        (tag === "INPUT" && (el.type === "button" || el.type === "submit"));

    if (!isButton) return false;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    return true;
}

/**
 * Кликает по первой видимой кнопке «Пропустить» из SKIP_SELECTORS.
 *
 * @returns {boolean} true, если клик выполнен
 */
function trySkipButton() {
    for (const sel of SKIP_SELECTORS) {
        let elements;
        try {
            elements = document.querySelectorAll(sel);
        } catch (e) {
            continue;
        }
        for (const el of elements) {
            if (!isClickableButton(el)) continue;

            el.click();
            console.log(`${LOG} ad skipped: ${sel}`);
            return true;
        }
    }
    return false;
}

// ------------------------------------------------------------
// RuTube: mute + ускорение рекламных видео.
//
// Косметика скрывает <video>, но звук продолжает играть.
// Проматываем рекламу на 16x и глушим — до клика по skip-кнопке
// или до конца рекламного ролика.
// ------------------------------------------------------------

/**
 * Глушит и ускоряет рекламные видео RuTube до AD_VIDEO_SPEED. Работает
 * только на хостах RuTube.
 *
 * @returns {void}
 */
function muteAdVideos() {
    if (!isRutubeHost()) return;

    for (const sel of RUTUBE_AD_VIDEO_SELECTORS) {
        let videos;
        try {
            videos = document.querySelectorAll(sel);
        } catch (e) {
            continue;
        }
        for (const v of videos) {
            if (!v || v.tagName !== "VIDEO") continue;
            if (!v.muted) v.muted = true;
            if (v.playbackRate !== AD_VIDEO_SPEED) v.playbackRate = AD_VIDEO_SPEED;
        }
    }
}

// ------------------------------------------------------------
// Запуск
// ------------------------------------------------------------

/**
 * Точка входа: включает механизмы скипа для текущего сайта.
 * На RuTube — mute/ускорение рекламных видео и клик по кнопке,
 * на VK Video — только клик по кнопке «Пропустить».
 *
 * @returns {void}
 */
function startAutoSkip() {
    // RuTube: клик по кнопке «Пропустить» + mute/ускорение
    // рекламных видео. Без observer — плеер RuTube не даёт
    // публичного класса вида ad-showing.
    if (isRutubeHost()) {
        setInterval(() => {
            trySkipButton();
            muteAdVideos();
        }, 500);
        return;
    }

    // VK Video: точечный клик по кнопке «Пропустить». Без интервалов
    // по другим сайтам — чтобы не давать ложных кликов.
    // VK Video — это vk.com/video. Проверяем по хосту.
    if (window.location.hostname.endsWith("vk.com") ||
        window.location.hostname.endsWith("vkvideo.ru")) {
        setInterval(() => {
            trySkipButton();
        }, 500);
    }

    // На остальных сайтах не делаем ничего.
}
