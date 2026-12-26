import { applyI18n, getLanguage, setCurrentLanguage, t } from "../shared/i18n.js";
import {
    readUserRulesMap,
    writeUserRulesMap
} from "../shared/user-rules.js";

/**
 * Карта правил: домен → список скрытых элементов.
 * @type {import("../shared/user-rules.js").UserRulesMap}
 */
let rulesMap = {};

/** Код языка, применённый на странице правил. */
let currentLanguage = "en";

/** Текущая поисковая строка. */
let query = "";

/** Контейнер, в который рендерятся группы правил. */
const root = /** @type {HTMLElement} */ (document.getElementById("rules-root"));

/** Заглушка для пустого списка правил. */
const empty = /** @type {HTMLElement} */ (document.getElementById("rules-empty"));

/** Счётчик общего числа правил. */
const totalCount = /** @type {HTMLElement} */ (document.getElementById("total-count"));

/** Кнопка очистки всех правил. */
const clearAll = /** @type {HTMLButtonElement} */ (document.getElementById("clear-all"));

/** Поле поиска по правилам. */
const search = /** @type {HTMLInputElement} */ (document.getElementById("rules-search"));

/**
 * Форматирует дату создания правила под текущий язык страницы.
 * Для старых правил без даты возвращает прочерк.
 *
 * @param {number|null} createdAt - метка времени создания или null
 * @returns {string} дата в локали страницы или «—»
 */
function formatDate(createdAt) {
    if (createdAt === null) return "—";

    try {
        return new Intl.DateTimeFormat(currentLanguage, {
            year: "numeric",
            month: "short",
            day: "numeric"
        }).format(new Date(createdAt));
    } catch (e) {
        return new Date(createdAt).toLocaleDateString();
    }
}

/**
 * Проверяет, подходит ли правило под поисковый запрос: ищет по
 * домену, селектору, подписи и тексту элемента.
 *
 * @param {string} domain - домен группы
 * @param {import("../shared/user-rules.js").UserRule} rule - проверяемое правило
 * @param {string} normalizedQuery - запрос в нижнем регистре
 * @returns {boolean} true, если правило нужно показывать
 */
function matchesRule(domain, rule, normalizedQuery) {
    if (!normalizedQuery) return true;
    return `${domain} ${rule.selector} ${rule.label} ${rule.text}`
        .toLowerCase()
        .includes(normalizedQuery);
}

/**
 * Создаёт секцию группы: заголовок с доменом, счётчик правил,
 * кнопку сброса группы и строки правил.
 *
 * @param {string} domain - домен группы
 * @param {import("../shared/user-rules.js").UserRule[]} rules - правила домена
 * @returns {HTMLElement} готовая секция для вставки в список
 */
function renderGroup(domain, rules) {
    const section = document.createElement("section");
    section.className = "rules-group";

    const header = document.createElement("div");
    header.className = "group-header";

    const title = document.createElement("h2");
    title.className = "group-domain";
    title.textContent = domain;
    title.title = domain;

    const count = document.createElement("span");
    count.className = "group-count";
    count.textContent = String(rules.length);

    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "btn-reset-domain";
    reset.textContent = t("resetRules");
    reset.title = `${t("resetRules")} ${domain}`;
    reset.addEventListener("click", () => {
        void resetDomain(domain);
    });

    header.appendChild(title);
    header.appendChild(count);
    header.appendChild(reset);
    section.appendChild(header);

    for (const rule of rules) {
        section.appendChild(renderRule(domain, rule));
    }

    return section;
}

/**
 * Создаёт строку правила: подпись, селектор, дату и кнопку удаления.
 *
 * @param {string} domain - домен, которому принадлежит правило
 * @param {import("../shared/user-rules.js").UserRule} rule - отображаемое правило
 * @returns {HTMLElement} готовая строка правила
 */
function renderRule(domain, rule) {
    const row = document.createElement("div");
    row.className = "rule-row";

    const info = document.createElement("div");
    info.className = "rule-info";

    if (rule.label && rule.label !== rule.selector) {
        const label = document.createElement("div");
        label.className = "rule-label";
        label.textContent = rule.label;
        label.title = rule.label;
        info.appendChild(label);
    }

    const selector = document.createElement("code");
    selector.className = "rule-selector";
    selector.textContent = rule.selector;
    selector.title = rule.selector;
    info.appendChild(selector);

    const date = document.createElement("time");
    date.className = "rule-date";
    date.textContent = formatDate(rule.createdAt);
    if (rule.createdAt !== null) {
        date.dateTime = new Date(rule.createdAt).toISOString();
    }

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn-delete";
    remove.textContent = "×";
    remove.title = t("remove");
    remove.setAttribute("aria-label", t("remove"));
    remove.addEventListener("click", () => {
        void deleteRule(domain, rule.selector);
    });

    row.appendChild(info);
    row.appendChild(date);
    row.appendChild(remove);
    return row;
}

/**
 * Перерисовывает страницу целиком: считает общее число правил,
 * группирует их по доменам с учётом поиска и показывает заглушку,
 * если правил нет или ничего не найдено.
 *
 * @returns {void}
 */
function render() {
    const domains = Object.keys(rulesMap).sort((a, b) => a.localeCompare(b));
    const normalizedQuery = query.toLowerCase();

    /** @type {{ domain: string, rules: import("../shared/user-rules.js").UserRule[] }[]} */
    const groups = [];
    let total = 0;

    for (const domain of domains) {
        const domainRules = rulesMap[domain] || [];
        total += domainRules.length;

        const matched = domainRules
            .filter((rule) => matchesRule(domain, rule, normalizedQuery))
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

        if (matched.length > 0) {
            groups.push({ domain, rules: matched });
        }
    }

    totalCount.textContent = String(total);
    clearAll.hidden = total === 0;
    root.innerHTML = "";
    empty.hidden = false;

    if (total === 0) {
        empty.textContent = t("noRules");
        return;
    }

    if (groups.length === 0) {
        empty.textContent = t("languageEmpty");
        return;
    }

    empty.hidden = true;
    for (const group of groups) {
        root.appendChild(renderGroup(group.domain, group.rules));
    }
}

/**
 * Читает правила из chrome.storage.local и перерисовывает страницу.
 * При ошибке чтения работает с пустой картой.
 *
 * @returns {Promise<void>}
 */
async function loadRules() {
    try {
        rulesMap = await readUserRulesMap();
    } catch (e) {
        console.error("loadRules failed:", e);
        rulesMap = {};
    }
    render();
}

/**
 * Удаляет правило по селектору, сохраняет карту и перерисовывает
 * страницу. Домен без оставшихся правил удаляется из карты.
 *
 * @param {string} domain - домен правила
 * @param {string} selector - CSS-селектор удаляемого правила
 * @returns {Promise<void>}
 */
async function deleteRule(domain, selector) {
    try {
        const map = await readUserRulesMap();
        const rules = Array.isArray(map[domain])
            ? map[domain].filter((rule) => rule.selector !== selector)
            : [];

        if (rules.length > 0) {
            map[domain] = rules;
        } else {
            delete map[domain];
        }

        await writeUserRulesMap(map);
        rulesMap = map;
        render();
    } catch (e) {
        console.error("deleteRule failed:", e);
    }
}

/**
 * Удаляет все правила домена после подтверждения пользователя,
 * сохраняет карту и перерисовывает страницу.
 *
 * @param {string} domain - домен, правила которого удаляются
 * @returns {Promise<void>}
 */
async function resetDomain(domain) {
    if (!window.confirm(`${t("resetRules")} ${domain}?`)) return;

    try {
        const map = await readUserRulesMap();
        delete map[domain];
        await writeUserRulesMap(map);
        rulesMap = map;
        render();
    } catch (e) {
        console.error("resetDomain failed:", e);
    }
}

/**
 * Очищает все свои правила после подтверждения пользователя
 * и перерисовывает страницу.
 *
 * @returns {Promise<void>}
 */
async function clearAllRules() {
    if (!window.confirm(`${t("clearAllRules")}?`)) return;

    try {
        await writeUserRulesMap({});
        rulesMap = {};
        render();
    } catch (e) {
        console.error("clearAllRules failed:", e);
    }
}

/**
 * Читает язык из storage, применяет его к разметке и заголовку
 * вкладки.
 *
 * @returns {Promise<void>}
 */
async function refreshLanguage() {
    currentLanguage = await getLanguage();
    setCurrentLanguage(currentLanguage);
    applyI18n();
    document.title = `${t("myRules")} — erridyum AdBlocker`;
}

/**
 * Точка входа страницы: применяет язык, загружает правила,
 * подключает поиск, очистку и подписку на изменения storage.
 *
 * @returns {Promise<void>}
 */
async function init() {
    await refreshLanguage();
    await loadRules();

    search.addEventListener("input", () => {
        query = search.value.trim();
        render();
    });

    clearAll.addEventListener("click", () => {
        void clearAllRules();
    });

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;

        if (changes.userBlockRules) {
            void loadRules();
        }

        if (changes.language) {
            void (async () => {
                await refreshLanguage();
                render();
            })();
        }
    });
}

void init();
