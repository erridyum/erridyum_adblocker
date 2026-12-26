/* ============================================================
   Пользовательские правила пикера.

   Схема storage:
     userBlockRules: {
       [hostname]: [
         {
           selector: string,   // CSS-селектор скрытого элемента
           label: string,      // человекочитаемая подпись
           text: string,       // текст элемента (для поиска)
           createdAt: number|null
         }
       ]
     }

   Старые версии хранили массив строк. Normalize() принимает оба
   формата, поэтому миграция не требует отдельного прохода: старые
   строки превращаются в объекты с label = selector и createdAt = null.
   ============================================================ */

/** Ключ chrome.storage.local, под которым хранится карта пользовательских правил. */
export const USER_RULES_KEY = "userBlockRules";

/**
 * @typedef {Object} UserRule
 * @property {string} selector
 * @property {string} label
 * @property {string} text
 * @property {number|null} createdAt
 */

/**
 * @typedef {Record<string, UserRule[]>} UserRulesMap
 */

/**
 * Приводит одну запись к объекту UserRule.
 *
 * @param {unknown} value - одна запись из storage (строка или объект)
 * @returns {UserRule|null} нормализованное правило или null
 */
export function normalizeUserRule(value) {
    if (typeof value === "string") {
        const selector = value.trim();
        if (!selector) return null;
        return {
            selector,
            label: selector,
            text: "",
            createdAt: null
        };
    }

    if (!value || typeof value !== "object") return null;

    const raw = /** @type {{
        selector?: unknown,
        label?: unknown,
        text?: unknown,
        createdAt?: unknown
    }} */ (value);

    const selector = typeof raw.selector === "string"
        ? raw.selector.trim()
        : "";
    if (!selector) return null;

    const label = typeof raw.label === "string" && raw.label.trim()
        ? raw.label.trim()
        : selector;

    const text = typeof raw.text === "string" ? raw.text.trim() : "";

    const createdAt = typeof raw.createdAt === "number" &&
        Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : null;

    return { selector, label, text, createdAt };
}

/**
 * Нормализует всю карту правил и убирает дубли селекторов.
 *
 * @param {unknown} value - содержимое userBlockRules из storage
 * @returns {UserRulesMap} карта { домен: правила } без дублей
 */
export function normalizeRulesMap(value) {
    /** @type {UserRulesMap} */
    const map = {};

    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return map;
    }

    for (const [domain, rules] of Object.entries(value)) {
        if (!domain || !Array.isArray(rules)) continue;

        /** @type {UserRule[]} */
        const normalized = [];
        const seen = new Set();

        for (const rule of rules) {
            const item = normalizeUserRule(rule);
            if (!item || seen.has(item.selector)) continue;
            seen.add(item.selector);
            normalized.push(item);
        }

        if (normalized.length > 0) {
            map[domain] = normalized;
        }
    }

    return map;
}

/**
 * Читает карту пользовательских правил из chrome.storage.local.
 *
 * Старый формат (массив строк) и мусор приводятся к актуальному виду
 * через normalizeRulesMap.
 *
 * @returns {Promise<UserRulesMap>} карта { домен: правила }
 */
export async function readUserRulesMap() {
    const data = await chrome.storage.local.get(USER_RULES_KEY);
    return normalizeRulesMap(data[USER_RULES_KEY]);
}

/**
 * Сохраняет карту пользовательских правил в chrome.storage.local.
 *
 * @param {UserRulesMap} map - карта { домен: правила } для записи
 * @returns {Promise<void>} завершается после записи в storage
 */
export async function writeUserRulesMap(map) {
    await chrome.storage.local.set({ [USER_RULES_KEY]: map });
}

/**
 * Возвращает правила для одного домена из карты.
 *
 * @param {UserRulesMap} map - карта { домен: правила }
 * @param {string} domain - домен, для которого нужны правила
 * @returns {UserRule[]} массив правил (пустой, если для домена ничего нет)
 */
export function getRulesForDomain(map, domain) {
    return Array.isArray(map[domain]) ? map[domain] : [];
}
