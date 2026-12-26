/* ============================================================
   Пикер: блокировка выбранного пользователем элемента.

   Пользователь запускает режим из popup, наводит курсор на
   элемент и кликает. Селектор сохраняется в chrome.storage.local
   по домену и применяется через <style id="erridyum-user-rules">.

   Экспортирует в глобальный контекст:
   - startPicker()         — включить режим выбора;
   - stopPicker()          — выключить режим выбора;
   - applyUserRules()      — перечитать правила и обновить <style>;
   - initUserRules()       — подписки и первичное применение.

   Зависимости (из других content-файлов):
   - isStructuralElement(el) — структурный элемент, скрывать нельзя;
   - containsPlayerDeep(el)  — внутри элемента есть плеер.

   ⚠️ Content scripts не поддерживают ESM. Все функции просто
   определяются в глобальном контексте, чтобы были доступны
   другим файлам из manifest.json.
   ============================================================ */

/* exported startPicker, stopPicker, applyUserRules, initUserRules */

/** Ключ chrome.storage.local, под которым лежат правила по доменам. */
const USER_RULES_KEY = "userBlockRules";
/** id элемента <style>, через который применяются пользовательские правила. */
const USER_RULES_STYLE_ID = "erridyum-user-rules";
/** Максимум сохранённых правил на один домен. */
const USER_RULES_LIMIT = 200;
/** Максимум сегментов :nth-of-type в генерируемом селекторе. */
const USER_RULES_MAX_DEPTH = 5;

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
 * ⚠️ Тип дублирует shared/messages.js → MSG.POPUP_START_PICKER.
 * Content scripts не поддерживают ESM, поэтому строка задана литералом.
 * При изменении типа — обновить здесь И в shared/messages.js.
 */
const MSG_START_PICKER = "popup→cs:startPicker";

/**
 * Хеши CSS-модулей: длинные числа, чистый hex и классы sc-/css-/jsx-.
 */
const CSS_MODULE_HASH_RE = /\d{3,}|^[a-f0-9]{6,}$|^(sc|css|jsx)-/i;

/**
 * id целиком из длинного hex — почти всегда автогенерация, а не имя.
 * Проверка не по подстроке: иначе осмысленные id вроде feedback
 * (f, e, e, d, b, a, c — семь hex-символов подряд) отбрасывались бы.
 */
const LONG_HEX_RE = /^[a-f0-9]{6,}$/i;

/** Теги, которые нельзя блокировать: они задают каркас страницы. */
const BLOCKED_TAGS = new Set([
    "html",
    "body",
    "main",
    "header",
    "footer",
    "nav"
]);

/**
 * Оверлей подсветки; создаётся лениво в ensureOverlay.
 *
 * @type {HTMLElement|null}
 */
let pickerOverlay = null;

/**
 * Подпись с селектором внутри оверлея.
 *
 * @type {HTMLElement|null}
 */
let pickerLabel = null;

/**
 * Элемент под курсором в режиме выбора.
 *
 * @type {Element|null}
 */
let pickerTarget = null;

/**
 * Элемент, для которого закэширован previewSelector.
 *
 * @type {Element|null}
 */
let previewTarget = null;

/**
 * Закэшированный селектор подсветки для previewTarget.
 *
 * @type {string|null}
 */
let previewSelector = null;

/** Включён ли режим выбора. */
let pickerActive = false;
/** Ждём ли DOMContentLoaded, чтобы запустить пикер. */
let pickerWaitingForBody = false;
/** Курсор documentElement до включения пикера. */
let pickerPreviousCursor = "";
/** Последняя известная координата курсора по X. */
let lastMouseX = 0;
/** Последняя известная координата курсора по Y. */
let lastMouseY = 0;

/** Инициализированы ли подписки на пользовательские правила. */
let userRulesInitialized = false;
/** Последний hostname, для которого применены правила. */
let lastKnownHostname = location.hostname;

// ------------------------------------------------------------
// Оверлей и подсветка
// ------------------------------------------------------------

/**
 * Создаёт оверлей при первом использовании.
 *
 * @returns {HTMLElement|null}
 */
function ensureOverlay() {
    if (pickerOverlay) return pickerOverlay;

    const parent = document.body || document.documentElement;
    if (!parent) return null;

    const overlay = document.createElement("div");
    overlay.id = "erridyum-picker-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.position = "fixed";
    overlay.style.top = "0";
    overlay.style.left = "0";
    overlay.style.width = "0";
    overlay.style.height = "0";
    overlay.style.display = "none";
    overlay.style.boxSizing = "border-box";
    overlay.style.pointerEvents = "none";
    overlay.style.zIndex = "2147483646";
    overlay.style.outline = "2px solid #4ade80";
    overlay.style.outlineOffset = "-2px";
    overlay.style.borderRadius = "2px";
    overlay.style.background = "rgba(74, 222, 128, 0.08)";

    const label = document.createElement("div");
    label.style.position = "absolute";
    label.style.left = "0";
    label.style.bottom = "100%";
    label.style.marginBottom = "6px";
    label.style.maxWidth = "min(90vw, 640px)";
    label.style.padding = "3px 6px";
    label.style.overflow = "hidden";
    label.style.textOverflow = "ellipsis";
    label.style.whiteSpace = "nowrap";
    label.style.borderRadius = "4px";
    label.style.background = "#111";
    label.style.color = "#4ade80";
    label.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    label.style.fontSize = "12px";
    label.style.lineHeight = "1.4";
    label.style.boxShadow = "0 2px 8px rgba(0, 0, 0, 0.4)";

    overlay.appendChild(label);
    parent.appendChild(overlay);

    pickerOverlay = overlay;
    pickerLabel = label;
    return overlay;
}

/**
 * Прячет оверлей и сбрасывает подсвеченную цель.
 */
function hidePickerOverlay() {
    if (pickerOverlay) pickerOverlay.style.display = "none";
    pickerTarget = null;
    previewTarget = null;
    previewSelector = null;
}

/**
 * Рисует рамку и подпись вокруг элемента.
 *
 * @param {Element} el
 * @param {string|null} selector
 * @param {boolean} allowed
 */
function paintPicker(el, selector, allowed) {
    const overlay = ensureOverlay();
    if (!overlay || !pickerLabel) return;

    const rect = el.getBoundingClientRect();
    const color = allowed ? "#4ade80" : "#ef4444";

    overlay.style.display = "block";
    overlay.style.top = `${rect.top}px`;
    overlay.style.left = `${rect.left}px`;
    overlay.style.width = `${Math.max(rect.width, 0)}px`;
    overlay.style.height = `${Math.max(rect.height, 0)}px`;
    overlay.style.outlineColor = color;
    overlay.style.background = allowed
        ? "rgba(74, 222, 128, 0.08)"
        : "rgba(239, 68, 68, 0.10)";

    pickerLabel.style.color = color;
    pickerLabel.textContent = allowed && selector ? selector : "нельзя";

    // У верхнего края экрана подпись уходит под элемент, иначе обрезается.
    if (rect.top < 40) {
        pickerLabel.style.top = "100%";
        pickerLabel.style.bottom = "auto";
        pickerLabel.style.marginTop = "6px";
        pickerLabel.style.marginBottom = "0";
    } else {
        pickerLabel.style.top = "auto";
        pickerLabel.style.bottom = "100%";
        pickerLabel.style.marginTop = "0";
        pickerLabel.style.marginBottom = "6px";
    }
}

/**
 * Показывает отказ: красная рамка и подпись «нельзя».
 *
 * @param {Element|null} el
 */
function denyPicker(el) {
    if (!pickerActive || !el) return;
    paintPicker(el, null, false);
}

// ------------------------------------------------------------
// Проверки: что нельзя выбирать
// ------------------------------------------------------------

/**
 * Проверяет, можно ли заблокировать элемент: это не оверлей пикера,
 * не структурный тег, без shadow root и без плеера внутри.
 *
 * @param {Element} el - элемент под курсором
 * @returns {boolean} true, если элемент можно выбрать
 */
function isPickerSelectable(el) {
    if (!(el instanceof Element)) return false;

    if (pickerOverlay &&
        (el === pickerOverlay || pickerOverlay.contains(el))) {
        return false;
    }

    if (BLOCKED_TAGS.has(el.tagName.toLowerCase())) return false;
    if (el.shadowRoot) return false;

    if (typeof isStructuralElement === "function" &&
        isStructuralElement(el)) {
        return false;
    }

    if (typeof containsPlayerDeep === "function" &&
        containsPlayerDeep(el)) {
        return false;
    }

    return true;
}

// ------------------------------------------------------------
// Генерация селектора
// ------------------------------------------------------------

/**
 * Проверяет, что селектор валиден, уникален и указывает на нужный
 * элемент. Одной уникальности мало: относительный путь без body
 * может совпасть с другим похожим блоком на странице.
 *
 * @param {string} selector
 * @param {Element} [element]
 * @returns {boolean}
 */
function isUniqueSelector(selector, element) {
    try {
        const matches = document.querySelectorAll(selector);
        if (matches.length !== 1) return false;
        return !element || matches[0] === element;
    } catch (e) {
        return false;
    }
}

/**
 * Классы, похожие на осмысленные имена, а не на хеши CSS-модулей.
 *
 * @param {Element} el
 * @returns {string[]}
 */
function getStableClasses(el) {
    /** @type {string[]} */
    const classes = [];

    for (let i = 0; i < el.classList.length; i++) {
        const className = el.classList.item(i);
        if (!className) continue;
        if (CSS_MODULE_HASH_RE.test(className)) continue;
        classes.push(className);
    }

    return classes;
}

/**
 * Сегмент пути с номером среди однотипных соседей.
 *
 * @param {Element} el
 * @returns {string}
 */
function nthOfTypeSegment(el) {
    // localName, а не toLowerCase(): у SVG имена тегов
    // регистрозависимы (linearGradient, foreignObject).
    const tag = el.localName;
    const parent = el.parentElement;
    if (!parent) return tag;

    let index = 0;
    for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i];
        if (child.tagName !== el.tagName) continue;
        index++;
        if (child === el) break;
    }

    return `${tag}:nth-of-type(${index})`;
}

/**
 * Путь с :nth-of-type. Если до body больше пяти уровней, сначала
 * пробуем хвост из пяти сегментов, затем полный путь от body —
 * он гарантированно уникален.
 *
 * @param {Element} el
 * @returns {string|null}
 */
function buildNthOfTypeSelector(el) {
    /** @type {Element[]} */
    const chain = [];
    let node = el;

    while (node && node !== document.body) {
        if (!node.parentElement) return null;
        chain.unshift(node);
        node = node.parentElement;
    }

    if (!node || chain.length === 0) return null;

    const segments = chain.map(nthOfTypeSegment);

    if (segments.length <= USER_RULES_MAX_DEPTH) {
        const selector = `body > ${segments.join(" > ")}`;
        return isUniqueSelector(selector, el) ? selector : null;
    }

    const tailSelector = segments.slice(-USER_RULES_MAX_DEPTH).join(" > ");
    if (isUniqueSelector(tailSelector, el)) return tailSelector;

    const fullSelector = `body > ${segments.join(" > ")}`;
    return isUniqueSelector(fullSelector, el) ? fullSelector : null;
}

/**
 * Строит устойчивый селектор: id → до двух классов → путь
 * с :nth-of-type. Хеши и автогенерируемые имена отбрасываются.
 *
 * @param {Element} el
 * @returns {string|null}
 */
function buildSelector(el) {
    const id = el.id;
    if (id && !LONG_HEX_RE.test(id)) {
        const idSelector = `#${CSS.escape(id)}`;
        if (isUniqueSelector(idSelector, el)) return idSelector;
    }

    const tag = el.localName;
    const classes = getStableClasses(el);

    for (const className of classes) {
        const selector = `${tag}.${CSS.escape(className)}`;
        if (isUniqueSelector(selector, el)) return selector;
    }

    for (let i = 0; i < classes.length; i++) {
        for (let j = i + 1; j < classes.length; j++) {
            const selector =
                `${tag}.${CSS.escape(classes[i])}.${CSS.escape(classes[j])}`;
            if (isUniqueSelector(selector, el)) return selector;
        }
    }

    return buildNthOfTypeSelector(el);
}

/**
 * Возвращает селектор для подсветки, кэшируя его по элементу:
 * buildSelector ходит по DOM, а mousemove срабатывает часто.
 *
 * @param {Element} el
 * @returns {string|null}
 */
function getPreviewSelector(el) {
    if (el !== previewTarget) {
        previewTarget = el;
        previewSelector = buildSelector(el);
    }
    return previewSelector;
}

// ------------------------------------------------------------
// Режим выбора
// ------------------------------------------------------------

/**
 * Обновляет подсветку по текущей позиции курсора.
 */
function updatePickerFromPoint() {
    const el = document.elementFromPoint(lastMouseX, lastMouseY);
    if (!el) {
        hidePickerOverlay();
        return;
    }

    if (pickerOverlay &&
        (el === pickerOverlay || pickerOverlay.contains(el))) {
        return;
    }

    if (!pickerActive) return;

    pickerTarget = el;

    if (!isPickerSelectable(el)) {
        paintPicker(el, null, false);
        return;
    }

    const selector = getPreviewSelector(el);
    paintPicker(el, selector, selector !== null);
}

/**
 * Запоминает позицию курсора и обновляет подсветку.
 *
 * @param {MouseEvent} event - событие mousemove
 * @returns {void}
 */
function onPickerMouseMove(event) {
    if (!pickerActive) return;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    updatePickerFromPoint();
}

/**
 * Пересчитывает подсветку после прокрутки страницы.
 *
 * @returns {void}
 */
function onPickerScroll() {
    if (!pickerActive) return;
    updatePickerFromPoint();
}

/**
 * Клик в режиме выбора: не даём странице обработать событие,
 * сохраняем правило и сразу скрываем элемент.
 *
 * @param {MouseEvent} event
 */
function onPickerClick(event) {
    if (!pickerActive) return;

    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    const target = event.target instanceof Element
        ? event.target
        : pickerTarget;

    if (!target || (pickerOverlay &&
        (target === pickerOverlay || pickerOverlay.contains(target)))) {
        return;
    }

    if (!isPickerSelectable(target)) {
        denyPicker(target);
        return;
    }

    const selector = buildSelector(target);
    if (!selector) {
        denyPicker(target);
        return;
    }

    void saveAndHide(target, selector);
}

/**
 * Выходит из режима выбора по Escape.
 *
 * @param {KeyboardEvent} event - событие keydown
 * @returns {void}
 */
function onPickerKeyDown(event) {
    if (!pickerActive || event.key !== "Escape") return;

    event.preventDefault();
    event.stopPropagation();
    stopPicker();
}

/**
 * Включает режим выбора. Повторный вызов из popup игнорируется.
 */
function startPicker() {
    if (pickerActive) return;

    if (!document.body) {
        if (!pickerWaitingForBody) {
            pickerWaitingForBody = true;
            document.addEventListener("DOMContentLoaded", () => {
                pickerWaitingForBody = false;
                startPicker();
            }, { once: true });
        }
        return;
    }

    pickerActive = true;
    pickerTarget = null;
    previewTarget = null;
    previewSelector = null;

    lastMouseX = 0;
    lastMouseY = 0;

    // Создаём оверлей сразу, но показываем только после первого
    // движения мыши: так он уже есть в DOM, а страницу не закрывает.
    ensureOverlay();

    pickerPreviousCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = "crosshair";

    document.addEventListener("mousemove", onPickerMouseMove, true);
    document.addEventListener("click", onPickerClick, true);
    document.addEventListener("keydown", onPickerKeyDown, true);
    document.addEventListener("scroll", onPickerScroll, { capture: true, passive: true });
}

/**
 * Выключает режим выбора и убирает оверлей.
 */
function stopPicker() {
    if (!pickerActive) return;

    pickerActive = false;

    document.removeEventListener("mousemove", onPickerMouseMove, true);
    document.removeEventListener("click", onPickerClick, true);
    document.removeEventListener("keydown", onPickerKeyDown, true);
    document.removeEventListener("scroll", onPickerScroll, true);

    if (pickerOverlay) {
        pickerOverlay.remove();
        pickerOverlay = null;
        pickerLabel = null;
    }

    if (document.documentElement.style.cursor === "crosshair") {
        document.documentElement.style.cursor = pickerPreviousCursor;
    }

    pickerTarget = null;
    previewTarget = null;
    previewSelector = null;
}

// ------------------------------------------------------------
// Хранение и применение правил
// ------------------------------------------------------------

/**
 * Приводит одну запись из storage к объекту UserRule.
 * Старый формат (просто строка) тоже поддерживается.
 *
 * @param {unknown} value
 * @returns {UserRule|null}
 */
function normalizeUserRule(value) {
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
 * Приводит значение из storage к ожидаемой схеме и убирает дубли.
 *
 * @param {unknown} value
 * @returns {UserRulesMap}
 */
function normalizeRulesMap(value) {
    /** @type {UserRulesMap} */
    const map = {};

    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return map;
    }

    for (const [host, storedRules] of Object.entries(value)) {
        if (!host || !Array.isArray(storedRules)) continue;

        /** @type {UserRule[]} */
        const rules = [];
        const seen = new Set();

        for (const storedRule of storedRules) {
            const rule = normalizeUserRule(storedRule);
            if (!rule || seen.has(rule.selector)) continue;
            seen.add(rule.selector);
            rules.push(rule);
        }

        if (rules.length > 0) map[host] = rules;
    }

    return map;
}

/**
 * Читает сохранённые правила из chrome.storage.local.
 *
 * @returns {Promise<UserRulesMap>} карта правил по доменам
 */
async function readUserRulesMap() {
    const data = await chrome.storage.local.get(USER_RULES_KEY);
    return normalizeRulesMap(data[USER_RULES_KEY]);
}

/**
 * Записывает карту правил в chrome.storage.local.
 *
 * @param {UserRulesMap} map - карта правил по доменам
 * @returns {Promise<void>}
 */
async function saveUserRulesMap(map) {
    await chrome.storage.local.set({ [USER_RULES_KEY]: map });
}

/**
 * Собирает человекочитаемую подпись для таблицы правил.
 *
 * @param {Element} el
 * @param {string} selector
 * @returns {UserRule}
 */
function buildUserRule(el, selector) {
    const tag = el.localName || "element";
    const aria = el.getAttribute("aria-label");
    const alt = el.getAttribute("alt");
    const rawText = (aria || alt || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim();
    const text = rawText.slice(0, 120);

    let label;
    if (text) {
        const preview = text.slice(0, 80);
        label = `${tag} · «${preview}${text.length > preview.length ? "…" : ""}»`;
    } else if (el.id) {
        label = `${tag}#${el.id}`;
    } else {
        const stableClass = getStableClasses(el)[0];
        label = stableClass ? `${tag}.${stableClass}` : tag;
    }

    return {
        selector,
        label,
        text,
        createdAt: Date.now()
    };
}

/**
 * Проверяет, что сохранённый селектор хотя бы разбирается браузером.
 *
 * @param {string[]} selectors
 * @returns {string[]}
 */
function sanitizeSelectors(selectors) {
    /** @type {string[]} */
    const result = [];

    for (const selector of selectors) {
        if (typeof selector !== "string" || selector.trim() === "") continue;
        try {
            document.querySelector(selector);
        } catch (e) {
            console.warn("[erridyum_adblocker] invalid user selector:", selector);
            continue;
        }
        result.push(selector);
    }

    return result;
}

/**
 * Пересоздаёт <style> с правилами display: none !important.
 *
 * @param {string[]} selectors
 */
function applyRulesStyle(selectors) {
    const existing = document.getElementById(USER_RULES_STYLE_ID);
    if (existing) existing.remove();

    const valid = sanitizeSelectors(selectors);
    if (valid.length === 0) return;

    const style = document.createElement("style");
    style.id = USER_RULES_STYLE_ID;
    style.textContent = valid
        .map((selector) => `${selector} { display: none !important; }`)
        .join("\n");

    const target = document.head || document.documentElement;
    if (target) target.appendChild(style);
}

/**
 * Читает правила для текущего hostname и обновляет <style>.
 *
 * @param {unknown} [rulesMap] - готовое значение из storage.onChanged
 * @returns {Promise<void>}
 */
async function applyUserRules(rulesMap) {
    const host = location.hostname;
    if (!host) {
        applyRulesStyle([]);
        return;
    }

    const map = rulesMap === undefined
        ? await readUserRulesMap()
        : normalizeRulesMap(rulesMap);

    const rules = Array.isArray(map[host]) ? map[host] : [];
    applyRulesStyle(rules.map((rule) => rule.selector));
}

/**
 * Сохраняет селектор и сразу скрывает элемент.
 *
 * @param {Element} element
 * @param {string} selector
 */
async function saveAndHide(element, selector) {
    const host = location.hostname;
    if (!host) {
        denyPicker(element);
        return;
    }

    try {
        const map = await readUserRulesMap();
        const rules = Array.isArray(map[host]) ? map[host].slice() : [];

        if (!rules.some((rule) => rule.selector === selector)) {
            if (rules.length >= USER_RULES_LIMIT) {
                console.warn(
                    `[erridyum_adblocker] user rules limit reached: ${host}`
                );
                denyPicker(element);
                return;
            }
            rules.push(buildUserRule(element, selector));
            map[host] = rules;
            await saveUserRulesMap(map);
        }

        applyRulesStyle(rules.map((rule) => rule.selector));
        stopPicker();
    } catch (e) {
        console.error("[erridyum_adblocker] save user rule failed:", e);
        denyPicker(element);
    }
}

/**
 * Переносит <style> в head, если на document_start его ещё не было.
 */
function moveUserRulesStyleToHead() {
    const style = document.getElementById(USER_RULES_STYLE_ID);
    if (style && document.head && style.parentElement !== document.head) {
        document.head.appendChild(style);
    }
}

/**
 * Следит за сменой hostname в SPA и обновляет правила.
 */
function onLocationMaybeChanged() {
    if (location.hostname === lastKnownHostname) return;
    lastKnownHostname = location.hostname;
    void applyUserRules();
}

/**
 * Подписки и первичное применение. Вызывается один раз при загрузке
 * content script.
 */
function initUserRules() {
    if (userRulesInitialized) return;
    userRulesInitialized = true;
    lastKnownHostname = location.hostname;

    void applyUserRules();

    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== "local") return;
        if (!changes[USER_RULES_KEY]) return;
        void applyUserRules(changes[USER_RULES_KEY].newValue);
    });

    chrome.runtime.onMessage.addListener((message) => {
        if (message && message.type === MSG_START_PICKER) {
            startPicker();
        }
    });

    window.addEventListener("popstate", onLocationMaybeChanged);
    window.addEventListener("hashchange", onLocationMaybeChanged);

    // pushState/replaceState не шлют событий, поэтому проверяем
    // hostname недорогим таймером. Правило всё равно привязано
    // к домену, а не к пути.
    setInterval(onLocationMaybeChanged, 1000);

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => {
            moveUserRulesStyleToHead();
            void applyUserRules();
        }, { once: true });
    } else {
        moveUserRulesStyleToHead();
    }
}

initUserRules();
