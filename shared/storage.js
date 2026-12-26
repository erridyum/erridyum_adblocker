/* ============================================================
   Работа с состоянием расширения + синхронизация DNR.

   Схема storage:
     enabled: boolean
     whitelist: string[]
     language: string  (код языка из shared/locales, см. shared/i18n.js)
     userBlockRules: { [hostname]: Array<{ selector, label, text, createdAt }> }
                       (правила пикера, см. shared/user-rules.js
                       и content/lib/picker.js)

   Диапазоны id (статический DNR + динамический DNR — Chrome
   использует единое пространство id для статических и
   динамических правил):

     manual.json:       1..100
     ads.json:          10000..
     exceptions.json:   100000..
     динамические:      200..9999  (этот файл)

   Диапазон 101..199 оставлен в запасе на случай расширения
   manual.json (например, до 150 правил).

   ВАЖНО: если статический и динамический id пересекутся,
   Chrome выдаст "Rule with id N does not have a unique ID"
   и откажется применять правило.
   ============================================================ */

import { extractHostname } from "./utils.js";

/** Ключ chrome.storage.local для флага включения блокировки. */
const KEY_ENABLED = "enabled";

/** Ключ chrome.storage.local для списка доменов-исключений. */
const KEY_WHITELIST = "whitelist";

/** Имя статического ruleset с блокирующими правилами (rules/ads.json). */
const RULESET_ADS = "ads_ruleset";

/** Имя статического ruleset с allow-исключениями (rules/exceptions.json). */
const RULESET_EXCEPTIONS = "exceptions_ruleset";

/** Имя статического ruleset с ручными правилами (rules/manual.json). */
const RULESET_MANUAL = "manual_ruleset";

/** Все статические rulesets, которые включаются и выключаются вместе. */
const ALL_RULESETS = [RULESET_ADS, RULESET_EXCEPTIONS, RULESET_MANUAL];

/**
 * Первый id динамических whitelist-правил: 1..199 заняты или в запасе.
 */
const DYN_RULE_ID_BASE = 200;

/** Последний id динамических whitelist-правил. */
const DYN_RULE_ID_MAX = 9999;

/**
 * Нормализует домен к виду, в котором он хранится в whitelist.
 *
 * Обрезает пробелы и приводит строку к нижнему регистру. Возвращает
 * null, если значение не является строкой или после нормализации пустое.
 * Нужно потому, что isWhitelisted сравнивает домены через includes(),
 * и "Example.com " с пробелом или в другом регистре не совпал бы.
 *
 * @param {unknown} domain - значение из popup, storage или импорта
 * @returns {string|null} нормализованный домен или null
 */
function normalizeDomain(domain) {
    if (typeof domain !== "string") return null;
    const trimmed = domain.trim().toLowerCase();
    if (!trimmed) return null;
    return trimmed;
}

// ------------------------------------------------------------
// Storage: enabled
// ------------------------------------------------------------
/**
 * Читает флаг включения блокировки из chrome.storage.local.
 *
 * Если ключ не задан, блокировка считается включённой.
 *
 * @returns {Promise<boolean>} true, если блокировка включена
 */
export async function getEnabled() {
    const data = await chrome.storage.local.get(KEY_ENABLED);
    return data[KEY_ENABLED] !== false;
}

/**
 * Сохраняет флаг включения блокировки в chrome.storage.local.
 *
 * Запись в storage вызывает chrome.storage.onChanged, по которому
 * service_worker.js пересобирает DNR.
 *
 * @param {boolean} value - новое состояние (приводится к boolean)
 * @returns {Promise<void>} завершается после записи в storage
 */
export async function setEnabled(value) {
    await chrome.storage.local.set({ [KEY_ENABLED]: !!value });
}

// ------------------------------------------------------------
// Storage: whitelist
// ------------------------------------------------------------
/**
 * Читает список доменов-исключений из chrome.storage.local.
 *
 * Если в storage лежит не массив (или ничего нет), возвращает пустой массив.
 *
 * @returns {Promise<string[]>} домены в whitelist
 */
export async function getWhitelist() {
    const data = await chrome.storage.local.get(KEY_WHITELIST);
    return Array.isArray(data[KEY_WHITELIST]) ? data[KEY_WHITELIST] : [];
}

/**
 * Добавляет домен в whitelist, если его там ещё нет.
 *
 * Нормализует домен, читает список и при отсутствии домена перезаписывает
 * его в chrome.storage.local. Изменение storage запускает syncDnrState
 * через chrome.storage.onChanged в service_worker.js.
 *
 * @param {string} domain - домен, который нужно добавить
 * @returns {Promise<string[]>} обновлённый список whitelist
 */
export async function addToWhitelist(domain) {
    const clean = normalizeDomain(domain);
    if (!clean) return await getWhitelist();

    const list = await getWhitelist();
    if (!list.includes(clean)) {
        list.push(clean);
        await chrome.storage.local.set({ [KEY_WHITELIST]: list });
    }
    return list;
}

/**
 * Удаляет домен из whitelist.
 *
 * Нормализует домен, фильтрует список и перезаписывает его в
 * chrome.storage.local (даже если домена в списке не было).
 *
 * @param {string} domain - домен, который нужно убрать
 * @returns {Promise<string[]>} обновлённый список whitelist
 */
export async function removeFromWhitelist(domain) {
    const clean = normalizeDomain(domain);
    let list = await getWhitelist();
    if (clean) {
        list = list.filter((d) => d !== clean);
    }
    await chrome.storage.local.set({ [KEY_WHITELIST]: list });
    return list;
}

/**
 * Проверяет, находится ли URL в whitelist.
 *
 * Учитывает поддомены: для www.example.com проверяет
 * www.example.com, example.com, com.
 *
 * TLD (com, ru, ...) матчится намеренно — это позволяет отключить
 * блокировку на всех сайтах зоны, если пользователь так решит.
 * Через popup добавить TLD нельзя (он всегда присылает полный hostname),
 * только вручную через storage или импорт.
 *
 * @param {string} url - URL страницы или готовый домен
 * @returns {Promise<boolean>} true, если URL или его родительский домен есть в whitelist
 */
export async function isWhitelisted(url) {
    const hostname = extractHostname(url);
    if (!hostname) return false;
    const list = await getWhitelist();
    const parts = hostname.split(".");
    for (let i = 0; i < parts.length; i++) {
        const candidate = parts.slice(i).join(".");
        if (list.includes(candidate)) return true;
    }
    return false;
}

// ------------------------------------------------------------
// DNR: rulesets on/off
// ------------------------------------------------------------
/**
 * Включает или выключает все статические DNR-rulesets расширения.
 *
 * Получает текущий набор через chrome.declarativeNetRequest.getEnabledRulesets,
 * вычисляет разницу с ALL_RULESETS и применяет её через
 * updateEnabledRulesets. Чужие rulesets не трогает.
 *
 * @param {boolean} enabled - true включает все rulesets, false выключает
 * @returns {Promise<void>} завершается после updateEnabledRulesets
 */
async function setRulesetsEnabled(enabled) {
    const all = await chrome.declarativeNetRequest.getEnabledRulesets();
    const enabledSet = new Set(all);
    const targetSet = new Set(enabled ? ALL_RULESETS : []);

    const toEnable = [...targetSet].filter((id) => !enabledSet.has(id));
    const toDisable = [...enabledSet].filter((id) => !targetSet.has(id));

    if (toEnable.length === 0 && toDisable.length === 0) return;

    await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: toEnable,
        disableRulesetIds: toDisable
    });

    console.log(`[DNR] rulesets enabled: ${[...targetSet].join(", ") || "none"}`);
}

/**
 * Пересобирает динамические DNR-правила whitelist.
 *
 * Читает текущие правила через chrome.declarativeNetRequest.getDynamicRules,
 * удаляет только правила в диапазоне DYN_RULE_ID_BASE..DYN_RULE_ID_MAX и,
 * если enabled, добавляет по правилу allowAllRequests на каждый домен
 * whitelist (urlFilter "||domain^" для main_frame и sub_frame).
 *
 * Удаление и добавление — два отдельных вызова updateDynamicRules: Chrome
 * не гарантирует порядок операций внутри одного вызова и не принимает
 * добавление правила с уже существующим id. Между вызовами whitelist-правил
 * нет — это известное ограничение.
 *
 * @param {boolean} enabled - false удаляет whitelist-правила, true пересобирает
 * @returns {Promise<void>} завершается после updateDynamicRules
 */
async function syncWhitelistRules(enabled) {
    const existing = await chrome.declarativeNetRequest.getDynamicRules();

    // Удаляем только НАШИ динамические правила — те, что в диапазоне
    // DYN_RULE_ID_BASE..DYN_RULE_ID_MAX. Правила с другими id
    // (если появятся в будущем) не трогаем.
    const existingIds = existing
        .filter((r) => r.id >= DYN_RULE_ID_BASE && r.id <= DYN_RULE_ID_MAX)
        .map((r) => r.id);

    // Диагностика: если в getDynamicRules есть правила вне нашего
    // диапазона — предупреждаем. Это не должно происходить в норме,
    // но если произойдёт, полезно знать.
    const foreignIds = existing
        .filter((r) => r.id < DYN_RULE_ID_BASE || r.id > DYN_RULE_ID_MAX)
        .map((r) => r.id);
    if (foreignIds.length > 0) {
        console.warn(`[DNR] found ${foreignIds.length} dynamic rules outside whitelist range:`, foreignIds);
    }

    if (!enabled) {
        if (existingIds.length > 0) {
            await chrome.declarativeNetRequest.updateDynamicRules({
                removeRuleIds: existingIds
            });
            console.log(`[DNR] removed ${existingIds.length} old whitelist rules`);
        }
        console.log("[DNR] whitelist rules: 0 (disabled)");
        return;
    }

    const whitelist = await getWhitelist();
    const newRules = [];
    let id = DYN_RULE_ID_BASE;
    for (const domain of whitelist) {
        if (id > DYN_RULE_ID_MAX) {
            console.warn(`[DNR] whitelist too large, skipping: ${domain}`);
            continue;
        }
        newRules.push({
            id: id++,
            priority: 100,
            action: { type: "allowAllRequests" },
            condition: {
                urlFilter: `||${domain}^`,
                resourceTypes: ["main_frame", "sub_frame"]
            }
        });
    }

    if (existingIds.length > 0) {
        await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: existingIds
        });
        console.log(`[DNR] removed ${existingIds.length} old whitelist rules`);
    }

    if (newRules.length > 0) {
        await chrome.declarativeNetRequest.updateDynamicRules({
            addRules: newRules
        });
    }

    console.log(`[DNR] whitelist rules: ${newRules.length}`);
}

// ------------------------------------------------------------
// Мьютекс: защита от параллельных вызовов syncDnrState.
// ------------------------------------------------------------
/** Промис текущей синхронизации DNR (мьютекс от параллельных вызовов). */
let syncInFlight = null;

/** Флаг «во время текущей синхронизации пришло ещё одно изменение». */
let syncQueued = false;

/**
 * Применяет текущее состояние расширения к DNR.
 *
 * Читает enabled из storage и включает или выключает статические rulesets
 * и динамические whitelist-правила. Вызывается только из syncDnrState.
 *
 * @returns {Promise<void>} завершается после применения состояния
 */
async function applyDnrState() {
    const enabled = await getEnabled();

    if (!enabled) {
        await setRulesetsEnabled(false);
        await syncWhitelistRules(false);
        console.log("[DNR] disabled");
        return;
    }

    await setRulesetsEnabled(true);
    await syncWhitelistRules(true);
    console.log("[DNR] enabled");
}

/**
 * Синхронизирует DNR с состоянием в chrome.storage.local.
 *
 * Мьютекс: если синхронизация уже идёт, ставит флаг syncQueued и
 * возвращает текущий промис, а после его завершения запускает ещё один
 * прогон — иначе изменение потеряется. Вызывается при старте service
 * worker и из chrome.storage.onChanged.
 *
 * @returns {Promise<void>} завершается, когда применено последнее состояние
 */
export async function syncDnrState() {
    if (syncInFlight) {
        // Изменение пришло во время синхронизации: после текущего
        // прогона нужен ещё один, иначе состояние потеряется.
        syncQueued = true;
        return syncInFlight;
    }

    syncInFlight = (async () => {
        try {
            do {
                syncQueued = false;
                await applyDnrState();
            } while (syncQueued);
        } finally {
            syncInFlight = null;
            syncQueued = false;
        }
    })();

    return syncInFlight;
}