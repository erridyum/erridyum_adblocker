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
 * @param {unknown} value
 * @returns {UserRule|null}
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
 * @param {unknown} value
 * @returns {UserRulesMap}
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
 * @returns {Promise<UserRulesMap>}
 */
export async function readUserRulesMap() {
    const data = await chrome.storage.local.get(USER_RULES_KEY);
    return normalizeRulesMap(data[USER_RULES_KEY]);
}

/**
 * @param {UserRulesMap} map
 * @returns {Promise<void>}
 */
export async function writeUserRulesMap(map) {
    await chrome.storage.local.set({ [USER_RULES_KEY]: map });
}

/**
 * @param {UserRulesMap} map
 * @param {string} domain
 * @returns {UserRule[]}
 */
export function getRulesForDomain(map, domain) {
    return Array.isArray(map[domain]) ? map[domain] : [];
}
