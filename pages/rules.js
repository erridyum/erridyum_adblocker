import { applyI18n, getLanguage, setCurrentLanguage, t } from "../shared/i18n.js";
import {
    readUserRulesMap,
    writeUserRulesMap
} from "../shared/user-rules.js";

/** @type {import("../shared/user-rules.js").UserRulesMap} */
let rulesMap = {};
let currentLanguage = "en";
let query = "";

const root = /** @type {HTMLElement} */ (document.getElementById("rules-root"));
const empty = /** @type {HTMLElement} */ (document.getElementById("rules-empty"));
const totalCount = /** @type {HTMLElement} */ (document.getElementById("total-count"));
const clearAll = /** @type {HTMLButtonElement} */ (document.getElementById("clear-all"));
const search = /** @type {HTMLInputElement} */ (document.getElementById("rules-search"));

/**
 * @param {number|null} createdAt
 * @returns {string}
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
 * @param {string} domain
 * @param {import("../shared/user-rules.js").UserRule} rule
 * @param {string} normalizedQuery
 * @returns {boolean}
 */
function matchesRule(domain, rule, normalizedQuery) {
    if (!normalizedQuery) return true;
    return `${domain} ${rule.selector} ${rule.label} ${rule.text}`
        .toLowerCase()
        .includes(normalizedQuery);
}

/**
 * @param {string} domain
 * @param {import("../shared/user-rules.js").UserRule[]} rules
 * @returns {HTMLElement}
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
 * @param {string} domain
 * @param {import("../shared/user-rules.js").UserRule} rule
 * @returns {HTMLElement}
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
 * @param {string} domain
 * @param {string} selector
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
 * @param {string} domain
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

async function refreshLanguage() {
    currentLanguage = await getLanguage();
    setCurrentLanguage(currentLanguage);
    applyI18n();
    document.title = `${t("myRules")} — erridyum AdBlocker`;
}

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
