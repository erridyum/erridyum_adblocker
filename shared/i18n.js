/* ============================================================
   Локализация popup и страницы правил.

   Chrome подставляет строки манифеста (name/description) по языку
   интерфейса браузера и не умеет переключать язык на лету. Поэтому
   для popup — собственные словари: выбранный язык хранится в
   chrome.storage.local (ключ language) и применяется к DOM.

   Что экспортирует:
   - LANGUAGE_META, LANGUAGE_CODES — список языков и их метаданные
   - detectLanguage()          — язык браузера, если поддерживается
   - getLanguage()             — сохранённый язык или язык браузера
   - setLanguage(code)         — сохранить выбор
   - setCurrentLanguage(code)  — применить язык в памяти
   - getCurrentLanguage()
   - t(key, substitutions)     — строка по ключу с {placeholder}
   - applyI18n(root)           — заполнить data-i18n* в DOM

   Разметка:
   - data-i18n="key"                    → textContent
   - data-i18n-title="key"              → title
   - data-i18n-aria-label="key"         → aria-label
   - data-i18n-placeholder="key"        → placeholder
   ============================================================ */

import {
    DICTIONARIES,
    LANGUAGE_CODES,
    LANGUAGE_META
} from "./locales/index.js";

export { LANGUAGE_CODES, LANGUAGE_META };

/** Ключ выбранного языка в chrome.storage.local. */
const STORAGE_KEY = "language";

/** Язык, если язык браузера не поддерживается. */
const DEFAULT_LANGUAGE = "en";

/** Язык, применённый в текущем контексте (popup или страница правил). */
let currentLanguage = DEFAULT_LANGUAGE;

/**
 * Проверяет, что код языка есть в словарях.
 *
 * @param {unknown} value - код из storage или chrome.i18n
 * @returns {boolean}
 */
function isSupportedLanguage(value) {
    return typeof value === "string" && Object.hasOwn(DICTIONARIES, value);
}

/**
 * Язык интерфейса браузера с fallback на английский.
 * chrome.i18n.getUILanguage() возвращает, например, "hy-AM";
 * для словарей нужен базовый код "hy".
 */
export function detectLanguage() {
    try {
        const uiLanguage = chrome.i18n.getUILanguage().toLowerCase();
        const base = uiLanguage.split("-")[0];
        if (isSupportedLanguage(base)) return base;
    } catch (e) {
        // chrome.i18n недоступен — работаем с fallback.
    }
    return DEFAULT_LANGUAGE;
}

/**
 * Сохранённый язык или null, если пользователь ещё не выбирал.
 *
 * @returns {Promise<string|null>}
 */
async function getStoredLanguage() {
    try {
        const data = await chrome.storage.local.get(STORAGE_KEY);
        return isSupportedLanguage(data[STORAGE_KEY])
            ? /** @type {string} */ (data[STORAGE_KEY])
            : null;
    } catch (e) {
        return null;
    }
}

/**
 * Действующий язык: сохранённый выбор или язык браузера.
 *
 * @returns {Promise<string>}
 */
export async function getLanguage() {
    return (await getStoredLanguage()) || detectLanguage();
}

/**
 * Сохраняет выбранный язык. Неподдерживаемый код игнорируется.
 *
 * @param {string} language - код из словаря
 * @returns {Promise<void>}
 */
export async function setLanguage(language) {
    if (!isSupportedLanguage(language)) return;
    await chrome.storage.local.set({ [STORAGE_KEY]: language });
}

/**
 * Применяет язык в памяти, не записывая его в storage.
 *
 * @param {string} language - код из словаря
 * @returns {string} язык, который реально применён
 */
export function setCurrentLanguage(language) {
    currentLanguage = isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE;
    return currentLanguage;
}

/**
 * Язык, применённый сейчас в этом контексте.
 *
 * @returns {string}
 */
export function getCurrentLanguage() {
    return currentLanguage;
}

/**
 * Строка по ключу. Если ключа нет в текущем словаре — берём
 * английский, затем возвращаем сам ключ (видно в тестах).
 * Подстановки: t("addDomain", { domain: "example.com" }).
 *
 * @param {string} key - ключ словаря
 * @param {Record<string, string|number>} [substitutions] - значения для {placeholder}, необязателен
 * @returns {string}
 */
export function t(key, substitutions = null) {
    const dictionary = DICTIONARIES[currentLanguage] || DICTIONARIES[DEFAULT_LANGUAGE];
    let message = dictionary[key];
    if (message === undefined) message = DICTIONARIES[DEFAULT_LANGUAGE][key];
    if (message === undefined) return key;

    if (substitutions) {
        for (const [name, value] of Object.entries(substitutions)) {
            message = message.split(`{${name}}`).join(String(value));
        }
    }
    return message;
}

/**
 * Заполняет статические тексты интерфейса и выставляет lang у <html>.
 * Динамические строки (лейбл тога, кнопка добавления) обновляют
 * popup.js и rules.js через t() и повторный рендер.
 *
 * @param {Document|HTMLElement} [root] - где искать data-i18n*, по умолчанию document
 * @returns {void}
 */
export function applyI18n(root = document) {
    if (!root || !root.querySelectorAll) return;

    /** @param {string} selector @returns {NodeListOf<HTMLElement>} */
    const elements = (selector) =>
        /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(selector));

    for (const el of elements("[data-i18n]")) {
        el.textContent = t(el.dataset.i18n);
    }

    for (const el of elements("[data-i18n-title]")) {
        el.title = t(el.dataset.i18nTitle);
    }

    for (const el of elements("[data-i18n-aria-label]")) {
        el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
    }

    for (const el of /** @type {NodeListOf<HTMLInputElement>} */ (
        root.querySelectorAll("[data-i18n-placeholder]")
    )) {
        el.placeholder = t(el.dataset.i18nPlaceholder);
    }

    document.documentElement.lang = currentLanguage;
}
