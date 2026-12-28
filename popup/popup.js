import { MSG } from "../shared/messages.js";
import { readUserRulesMap } from "../shared/user-rules.js";
import {
    LANGUAGE_CODES,
    LANGUAGE_META,
    applyI18n,
    getCurrentLanguage,
    getLanguage,
    setCurrentLanguage,
    setLanguage,
    t
} from "../shared/i18n.js";

/** Адрес для обратной связи. */
const FEEDBACK_EMAIL = "erridyum@mail.ru";

/** Публичный репозиторий проекта: открывается из попапа. */
const GITHUB_URL = "https://github.com/erridyum/erridyum_adblocker";

/** Новое issue в публичном репозитории. */
const ISSUES_URL = "https://github.com/erridyum/erridyum_adblocker/issues/new";

/** Страница отзывов расширения в Chrome Web Store. */
const REVIEW_URL = "https://chromewebstore.google.com/detail/erridyum-adblocker/lifalalbdjhnbpidiebnmjdcmpoalojm/reviews";

/** Хэш-роут главного экрана popup. */
const ROUTE_MAIN = "#/";

/** Хэш-роут экрана настроек popup. */
const ROUTE_SETTINGS = "#/settings";

/**
 * Алиас для document.getElementById.
 *
 * @param {string} id - идентификатор элемента в разметке popup
 * @returns {HTMLElement|null} найденный элемент или null
 */
const getElementById = (id) => document.getElementById(id);

/**
 * Типизированный getElementById для полей ввода.
 *
 * @param {string} id - идентификатор элемента в разметке popup
 * @returns {HTMLInputElement} поле ввода с этим id
 */
const getInput = (id) => /** @type {HTMLInputElement} */ (getElementById(id));

/**
 * Типизированный getElementById для кнопок.
 *
 * @param {string} id - идентификатор элемента в разметке popup
 * @returns {HTMLButtonElement} кнопка с этим id
 */
const getButton = (id) => /** @type {HTMLButtonElement} */ (getElementById(id));

/**
 * Типизированный getElementById для картинок.
 *
 * @param {string} id - идентификатор элемента в разметке popup
 * @returns {HTMLImageElement} картинка с этим id
 */
const getImage = (id) => /** @type {HTMLImageElement} */ (getElementById(id));

/** Домен активной вкладки; null, если адрес не определён. */
let currentDomain = null;

/** URL активной вкладки на момент открытия popup. */
let currentUrl = null;

/** Версия расширения из manifest.json. */
let currentVersion = null;

/** Белый список доменов, полученный от service worker. */
let currentWhitelist = [];

/** Число своих правил для текущего домена. */
let currentUserRuleCount = 0;

// Состояние searchable-select.

/** Текст поиска в searchable-select языка. */
let languageQuery = "";

/** Индекс активного пункта в отфильтрованном списке языков. */
let activeLanguageIndex = -1;

/** Языки, прошедшие фильтр по поисковой строке. */
let filteredLanguages = LANGUAGE_META;

// ------------------------------------------------------------
// Загрузка состояния
// ------------------------------------------------------------

/**
 * Загружает состояние из service worker: домен, флаг включения и
 * белый список, затем обновляет интерфейс. Побочно записывает
 * currentDomain, currentUrl, currentWhitelist и число своих правил.
 *
 * @returns {Promise<void>}
 */
async function loadState() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        const url = tab?.url || null;

        const state = await chrome.runtime.sendMessage({
            type: MSG.POPUP_GET_STATE,
            url
        });

        if (!state) return;

        currentDomain = state.currentDomain;
        currentUrl = url;
        currentWhitelist = Array.isArray(state.whitelist) ? state.whitelist : [];

        getInput("enabled-toggle").checked = state.enabled;
        updateToggleLabel(state.enabled);

        renderWhitelist(currentWhitelist);
        updateAddButton(currentWhitelist);
        updatePickerButton();
        await loadUserRulesCount();
    } catch (e) {
        console.error("loadState failed:", e);
    }
}

/**
 * Читает версию из manifest.json и выводит её в подпись попапа.
 *
 * @returns {void}
 */
function loadVersion() {
    const manifest = chrome.runtime.getManifest();
    currentVersion = manifest.version;
    getElementById("version-label").textContent = `v${currentVersion}`;
}

// ------------------------------------------------------------
// Белый список
// ------------------------------------------------------------

/**
 * Обновляет подпись под переключателем блокировки.
 *
 * @param {boolean} enabled - текущее состояние блокировки
 * @returns {void}
 */
function updateToggleLabel(enabled) {
    getElementById("toggle-label").textContent = t(enabled ? "toggleOn" : "toggleOff");
}

/**
 * Перерисовывает белый список в попапе: на каждый домен создаёт
 * пункт списка с кнопкой удаления (шлёт POPUP_WHITELIST_REMOVE).
 * Показывает заглушку, если список пуст.
 *
 * @param {string[]} list - домены белого списка
 * @returns {void}
 */
function renderWhitelist(list) {
    const ul = getElementById("whitelist");
    const empty = getElementById("whitelist-empty");
    ul.innerHTML = "";

    if (!list || list.length === 0) {
        empty.style.display = "block";
        return;
    }
    empty.style.display = "none";

    for (const domain of list) {
        const li = document.createElement("li");

        const span = document.createElement("span");
        span.textContent = domain;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "×";
        btn.title = t("remove");
        btn.setAttribute("aria-label", t("remove"));
        btn.addEventListener("click", () => removeDomain(domain));

        li.appendChild(span);
        li.appendChild(btn);
        ul.appendChild(li);
    }
}

/**
 * Настраивает кнопку добавления текущего домена: отключает её,
 * если домен неизвестен или уже в списке, и подбирает текст.
 *
 * @param {string[]} whitelist - домены белого списка
 * @returns {void}
 */
function updateAddButton(whitelist) {
    const btn = getButton("add-current");

    if (!currentDomain) {
        btn.disabled = true;
        btn.textContent = t("noActiveTab");
        return;
    }

    if (whitelist.includes(currentDomain)) {
        btn.disabled = true;
        btn.textContent = t("alreadyInList", { domain: currentDomain });
    } else {
        btn.disabled = false;
        btn.textContent = t("addDomain", { domain: currentDomain });
    }
}

// ------------------------------------------------------------
// Мои правила (пикер)
// ------------------------------------------------------------

/**
 * Включает кнопку пикера только при известном домене.
 *
 * @returns {void}
 */
function updatePickerButton() {
    getButton("block-element").disabled = !currentDomain;
}

/**
 * Считает свои правила для текущего домена и обновляет счётчик.
 * Читает карту правил из chrome.storage.local.
 *
 * @returns {Promise<void>}
 */
async function loadUserRulesCount() {
    if (!currentDomain) {
        currentUserRuleCount = 0;
        updateRulesCount();
        return;
    }

    try {
        const map = await readUserRulesMap();
        currentUserRuleCount = Array.isArray(map[currentDomain])
            ? map[currentDomain].length
            : 0;
    } catch (e) {
        console.error("loadUserRulesCount failed:", e);
        currentUserRuleCount = 0;
    }

    updateRulesCount();
}

/**
 * Выводит число своих правил в счётчик попапа.
 *
 * @returns {void}
 */
function updateRulesCount() {
    getElementById("rules-count").textContent = String(currentUserRuleCount);
}

/**
 * Открывает страницу «Мои правила» в новой вкладке.
 *
 * @returns {void}
 */
function openRulesPage() {
    void chrome.tabs.create({
        url: chrome.runtime.getURL("pages/rules.html")
    });
}

/**
 * Показывает в попапе короткое сообщение об ошибке пикера:
 * только первую фразу, чтобы текст влез в блок.
 *
 * @param {unknown} error - ошибка или строка с текстом
 * @returns {void}
 */
function showPickerError(error) {
    const box = getElementById("picker-error");
    const message = error instanceof Error ? error.message : String(error);
    const short = message.split(".")[0].trim();

    box.textContent = short ? `⚠ ${short}` : "⚠";
    box.hidden = false;
}

/**
 * Скрывает и очищает блок ошибки пикера.
 *
 * @returns {void}
 */
function hidePickerError() {
    const box = getElementById("picker-error");
    box.hidden = true;
    box.textContent = "";
}

/**
 * Просит service worker запустить пикер во всех фреймах активной
 * вкладки и закрывает попап, чтобы он не перекрывал страницу
 * с выбором элемента.
 *
 * @returns {Promise<void>}
 */
async function startElementPicker() {
    hidePickerError();

    if (!currentDomain) return;

    try {
        const [tab] = await chrome.tabs.query({
            active: true,
            currentWindow: true
        });

        if (!tab || typeof tab.id !== "number") {
            showPickerError(t("noActiveTab"));
            return;
        }

        const response = await chrome.runtime.sendMessage({
            type: MSG.POPUP_START_PICKER,
            tabId: tab.id
        });

        if (!response || !response.ok) {
            showPickerError(response && response.error
                ? response.error
                : "picker failed");
            return;
        }

        // Попап закрываем сразу: иначе он перекрывает страницу, на
        // которой нужно выбрать элемент.
        window.close();
    } catch (e) {
        console.error("startElementPicker failed:", e);
        showPickerError(e);
    }
}

// ------------------------------------------------------------
// Кнопка перезагрузки страницы
// ------------------------------------------------------------

/**
 * Показывает кнопку перезагрузки страницы: она нужна после
 * смены настроек, чтобы применить их к вкладке.
 *
 * @returns {void}
 */
function showReloadButton() {
    getElementById("reload-page").style.display = "block";
}

/**
 * Перезагружает активную вкладку и закрывает попап.
 *
 * @returns {Promise<void>}
 */
async function reloadActiveTab() {
    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.id) {
            await chrome.tabs.reload(tab.id);
            window.close();
        }
    } catch (e) {
        console.error("reloadActiveTab failed:", e);
    }
}

// ------------------------------------------------------------
// Действия пользователя
// ------------------------------------------------------------

/**
 * Переключает блокировку через service worker. При ошибке
 * откатывает чекбокс в исходное состояние.
 *
 * @returns {Promise<void>}
 */
async function toggleEnabled() {
    const toggle = getInput("enabled-toggle");
    const checked = toggle.checked;

    try {
        const res = await chrome.runtime.sendMessage({
            type: MSG.POPUP_SET_ENABLED,
            value: checked
        });

        if (!res || !res.ok) {
            throw new Error("setEnabled returned not ok");
        }

        updateToggleLabel(checked);
        showReloadButton();
    } catch (e) {
        console.error("toggleEnabled failed:", e);
        // Откатываем UI в исходное состояние
        toggle.checked = !checked;
    }
}

/**
 * Добавляет домен активной вкладки в белый список и перерисовывает
 * список и кнопки; показывает кнопку перезагрузки.
 *
 * @returns {Promise<void>}
 */
async function addCurrent() {
    if (!currentDomain) return;

    try {
        const res = await chrome.runtime.sendMessage({
            type: MSG.POPUP_WHITELIST_ADD,
            domain: currentDomain
        });

        if (res?.ok) {
            currentWhitelist = Array.isArray(res.whitelist) ? res.whitelist : currentWhitelist;
            renderWhitelist(currentWhitelist);
            updateAddButton(currentWhitelist);
            showReloadButton();
        }
    } catch (e) {
        console.error("addCurrent failed:", e);
    }
}

/**
 * Удаляет домен из белого списка и перерисовывает список и кнопки;
 * показывает кнопку перезагрузки.
 *
 * @param {string} domain - домен для удаления
 * @returns {Promise<void>}
 */
async function removeDomain(domain) {
    try {
        const res = await chrome.runtime.sendMessage({
            type: MSG.POPUP_WHITELIST_REMOVE,
            domain
        });

        if (res?.ok) {
            currentWhitelist = Array.isArray(res.whitelist) ? res.whitelist : currentWhitelist;
            renderWhitelist(currentWhitelist);
            updateAddButton(currentWhitelist);
            showReloadButton();
        }
    } catch (e) {
        console.error("removeDomain failed:", e);
    }
}

// ------------------------------------------------------------
// Язык интерфейса: searchable select с флагами
// ------------------------------------------------------------

/**
 * Приводит строку к виду для поиска: нижний регистр и удаление
 * диакритики (é → e), чтобы поиск не зависел от раскладки.
 *
 * @param {string} value - исходная строка
 * @returns {string} нормализованная строка
 */
function normalizeForSearch(value) {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Проверяет, подходит ли язык под поисковую строку: ищет по
 * названию, английскому названию и коду.
 *
 * @param {{ code: string, label: string, english: string, flag: string }} meta - метаданные языка
 * @param {string} query - нормализованная поисковая строка
 * @returns {boolean} true, если язык нужно показывать
 */
function matchesLanguage(meta, query) {
    if (!query) return true;
    const haystack = normalizeForSearch(
        `${meta.label} ${meta.english} ${meta.code}`
    );
    return haystack.includes(query);
}

/**
 * Находит метаданные языка по коду; при промахе возвращает
 * первый язык списка.
 *
 * @param {string} code - код языка из LANGUAGE_CODES
 * @returns {{ code: string, label: string, english: string, flag: string }} метаданные языка
 */
function languageMeta(code) {
    return LANGUAGE_META.find((meta) => meta.code === code) || LANGUAGE_META[0];
}

/**
 * Обновляет кнопку выбора языка: флаг и название.
 *
 * @param {string} language - код выбранного языка
 * @returns {void}
 */
function renderLanguageTrigger(language) {
    const meta = languageMeta(language);
    const flag = getImage("language-trigger-flag");
    flag.src = `flags/${meta.flag}.svg`;
    flag.alt = "";
    getElementById("language-trigger-label").textContent = meta.label;
}

/**
 * Перерисовывает список языков с учётом поисковой строки и
 * подсвечивает активный пункт. Побочно обновляет filteredLanguages
 * и activeLanguageIndex; для пустого результата рисует заглушку.
 *
 * @returns {void}
 */
function renderLanguageOptions() {
    const list = getElementById("language-options");
    list.innerHTML = "";

    filteredLanguages = languageQuery
        ? LANGUAGE_META.filter((meta) => matchesLanguage(meta, languageQuery))
        : LANGUAGE_META;

    if (filteredLanguages.length === 0) {
        activeLanguageIndex = -1;

        const empty = document.createElement("li");
        empty.className = "lang-empty";
        empty.textContent = t("languageEmpty");
        list.appendChild(empty);

        updateActiveOption();
        return;
    }

    if (activeLanguageIndex < 0 || activeLanguageIndex >= filteredLanguages.length) {
        activeLanguageIndex = 0;
    }

    const selected = getCurrentLanguage();

    filteredLanguages.forEach((meta, index) => {
        const item = document.createElement("li");
        item.className = "lang-option";
        item.id = `lang-option-${meta.code}`;
        item.dataset.code = meta.code;
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(meta.code === selected));
        if (index === activeLanguageIndex) item.classList.add("active");

        const flag = document.createElement("img");
        flag.className = "lang-flag";
        flag.src = `flags/${meta.flag}.svg`;
        flag.alt = "";
        flag.width = 20;
        flag.height = 15;

        const label = document.createElement("span");
        label.className = "lang-option-label";
        label.textContent = meta.label;

        const code = document.createElement("span");
        code.className = "lang-option-code";
        code.textContent = meta.code;

        item.appendChild(flag);
        item.appendChild(label);
        item.appendChild(code);
        item.addEventListener("click", () => {
            void selectLanguage(meta.code);
        });

        list.appendChild(item);
    });

    updateActiveOption();
}

/**
 * Подсвечивает активный пункт списка языков, выставляет
 * aria-activedescendant у поля поиска и прокручивает пункт в вид.
 *
 * @returns {void}
 */
function updateActiveOption() {
    const list = getElementById("language-options");
    const items = list.querySelectorAll(".lang-option");
    for (let index = 0; index < items.length; index++) {
        items[index].classList.toggle("active", index === activeLanguageIndex);
    }

    const search = getElementById("language-search");
    const active = items[activeLanguageIndex];

    if (active) {
        search.setAttribute("aria-activedescendant", active.id);
        active.scrollIntoView({ block: "nearest" });
    } else {
        search.removeAttribute("aria-activedescendant");
    }
}

/**
 * Открывает панель выбора языка: сбрасывает поиск, ставит активным
 * текущий язык, рендерит список и передаёт фокус полю поиска.
 *
 * @returns {void}
 */
function openLanguagePanel() {
    const panel = getElementById("language-panel");
    if (!panel.hidden) return;

    languageQuery = "";
    getInput("language-search").value = "";
    activeLanguageIndex = Math.max(
        0,
        LANGUAGE_META.findIndex((meta) => meta.code === getCurrentLanguage())
    );

    panel.hidden = false;
    getElementById("language-trigger").setAttribute("aria-expanded", "true");

    renderLanguageOptions();
    getElementById("language-search").focus();
}

/**
 * Закрывает панель выбора языка и сбрасывает состояние поиска.
 *
 * @returns {void}
 */
function closeLanguagePanel() {
    const panel = getElementById("language-panel");
    if (panel.hidden) return;

    panel.hidden = true;
    getElementById("language-trigger").setAttribute("aria-expanded", "false");
    languageQuery = "";
    activeLanguageIndex = -1;
}

/**
 * Сдвигает активный пункт списка языков с переходом через границы.
 *
 * @param {number} delta - на сколько пунктов сдвинуть: 1 вниз, -1 вверх
 * @returns {void}
 */
function moveActiveOption(delta) {
    if (filteredLanguages.length === 0) return;
    activeLanguageIndex += delta;
    if (activeLanguageIndex < 0) activeLanguageIndex = filteredLanguages.length - 1;
    if (activeLanguageIndex >= filteredLanguages.length) activeLanguageIndex = 0;
    updateActiveOption();
}

/**
 * Обрабатывает ввод в поиске языков: нормализует строку и
 * перерисовывает список.
 *
 * @param event - событие input поля поиска
 * @returns {void}
 */
function onLanguageSearchInput(event) {
    languageQuery = normalizeForSearch(event.target.value.trim());
    activeLanguageIndex = 0;
    renderLanguageOptions();
}

/**
 * Клавиатурная навигация по списку языков: стрелки двигают активный
 * пункт, Enter выбирает язык, Escape закрывает панель.
 *
 * @param {KeyboardEvent} event - событие keydown поля поиска
 * @returns {void}
 */
function onLanguageSearchKeyDown(event) {
    if (event.key === "ArrowDown") {
        event.preventDefault();
        moveActiveOption(1);
    } else if (event.key === "ArrowUp") {
        event.preventDefault();
        moveActiveOption(-1);
    } else if (event.key === "Enter") {
        event.preventDefault();
        const meta = filteredLanguages[activeLanguageIndex];
        if (meta) void selectLanguage(meta.code);
    } else if (event.key === "Escape") {
        event.preventDefault();
        closeLanguagePanel();
        getElementById("language-trigger").focus();
    }
}

/**
 * Сохраняет выбранный язык в storage, применяет его и закрывает
 * панель. Неподдерживаемый код игнорируется.
 *
 * @param {string} language - код языка из LANGUAGE_CODES
 * @returns {Promise<void>}
 */
async function selectLanguage(language) {
    if (!LANGUAGE_CODES.includes(language)) return;

    try {
        await setLanguage(language);
        closeLanguagePanel();
        applyLanguage(language);
        getElementById("language-trigger").focus();
    } catch (e) {
        console.error("changeLanguage failed:", e);
        renderLanguageTrigger(getCurrentLanguage());
    }
}

/**
 * Применяет язык ко всем статическим и динамическим текстам.
 * Повторный рендер белого списка нужен из-за title/aria-label
 * у кнопок удаления.
 *
 * @param {string} language - код применяемого языка
 * @returns {void}
 */
function applyLanguage(language) {
    setCurrentLanguage(language);
    applyI18n();
    updateToggleLabel(getInput("enabled-toggle").checked);
    renderWhitelist(currentWhitelist);
    updateAddButton(currentWhitelist);
    updateRulesCount();
    updatePickerButton();
    renderLanguageTrigger(language);

    if (!getElementById("language-panel").hidden) {
        renderLanguageOptions();
    }
}

/**
 * Навешивает обработчики searchable-select: открытие и закрытие
 * панели, поиск, клавиатуру и клик мимо панели.
 *
 * @returns {void}
 */
function setupLanguageSelect() {
    const trigger = getElementById("language-trigger");

    trigger.addEventListener("click", () => {
        if (getElementById("language-panel").hidden) openLanguagePanel();
        else closeLanguagePanel();
    });

    trigger.addEventListener("keydown", (event) => {
        if (event.key === "ArrowDown") {
            event.preventDefault();
            openLanguagePanel();
        }
    });

    getElementById("language-search").addEventListener("input", onLanguageSearchInput);
    getElementById("language-search").addEventListener("keydown", onLanguageSearchKeyDown);

    document.addEventListener("click", (event) => {
        if (getElementById("language-panel").hidden) return;
        if (!getElementById("language-select").contains(/** @type {Node} */ (event.target))) {
            closeLanguagePanel();
        }
    });
}

// ------------------------------------------------------------
// Роутинг popup (#/ и #/settings)
// ------------------------------------------------------------

/**
 * Текущий хэш-роут popup; всё, что не настройки, считается
 * главным экраном.
 *
 * @returns {string} ROUTE_SETTINGS или ROUTE_MAIN
 */
function getRoute() {
    return window.location.hash === ROUTE_SETTINGS ? ROUTE_SETTINGS : ROUTE_MAIN;
}

/**
 * Показывает нужный экран popup и скрывает второй.
 *
 * @param {string} route - роут из getRoute()
 * @returns {void}
 */
function showRoute(route) {
    const isSettings = route === ROUTE_SETTINGS;
    getElementById("view-main").hidden = isSettings;
    getElementById("view-settings").hidden = !isSettings;
}

/**
 * Подключает роутер: кнопки перехода в настройки и обратно,
 * реакцию на hashchange и первичную отрисовку экрана.
 *
 * @returns {void}
 */
function setupRouter() {
    getElementById("open-settings").addEventListener("click", () => {
        window.location.hash = ROUTE_SETTINGS;
    });
    getElementById("close-settings").addEventListener("click", () => {
        window.location.hash = ROUTE_MAIN;
    });
    window.addEventListener("hashchange", () => showRoute(getRoute()));
    showRoute(getRoute());
}

// ------------------------------------------------------------
// Обратная связь
// ------------------------------------------------------------

/**
 * Собирает mailto-ссылку для письма в поддержку.
 *
 * @param {string} subject - тема письма
 * @param {string} body - текст письма
 * @returns {string} mailto-ссылка с закодированными темой и текстом
 */
function buildMailtoLink(subject, body) {
    const encodedSubject = encodeURIComponent(subject);
    const encodedBody = encodeURIComponent(body);
    return `mailto:${FEEDBACK_EMAIL}?subject=${encodedSubject}&body=${encodedBody}`;
}

/**
 * Открывает внешнюю ссылку в новой вкладке. В попапе target="_blank"
 * закрывает его, а href="#" прыгает в hash-роут, поэтому клик
 * перехватывается и ссылка открывается через chrome.tabs.
 *
 * @param {Event} e - событие клика по ссылке
 * @param {string} url - адрес, который нужно открыть
 * @returns {void}
 */
function openExternal(e, url) {
    e.preventDefault();
    chrome.tabs.create({ url });
}

/**
 * Открывает почтовый клиент с заготовкой письма об ошибке:
 * версия расширения и адрес текущей страницы.
 *
 * @returns {void}
 */
function openBugReport() {
    const body = t("mailBody", {
        version: currentVersion || "?",
        url: currentUrl || t("mailNoPage")
    });

    const link = buildMailtoLink(t("mailSubject"), body);
    window.location.href = link;
}

/**
 * Копирует адрес поддержки в буфер обмена и на время меняет текст
 * ссылки на «Скопировано», затем возвращает исходный.
 *
 * @param e - событие клика по ссылке с адресом
 * @returns {Promise<void>}
 */
async function copyEmail(e) {
    e.preventDefault();

    const link = e.currentTarget;

    try {
        await navigator.clipboard.writeText(FEEDBACK_EMAIL);

        link.textContent = t("copied");
        link.classList.add("copied");

        setTimeout(() => {
            link.textContent = t("copyEmail");
            link.classList.remove("copied");
        }, 1500);
    } catch (err) {
        console.error("copyEmail failed:", err);
    }
}

// ------------------------------------------------------------
// Инициализация
// ------------------------------------------------------------

setupRouter();

getInput("enabled-toggle").addEventListener("change", toggleEnabled);
getButton("add-current").addEventListener("click", addCurrent);
getButton("block-element").addEventListener("click", () => {
    void startElementPicker();
});
getButton("open-rules").addEventListener("click", openRulesPage);
getElementById("reload-page").addEventListener("click", reloadActiveTab);
getElementById("feedback-bug").addEventListener("click", (e) => {
    e.preventDefault();
    openBugReport();
});
getElementById("feedback-copy").addEventListener("click", copyEmail);
getElementById("feedback-review").addEventListener("click", (e) => openExternal(e, REVIEW_URL));
getElementById("feedback-github").addEventListener("click", (e) => openExternal(e, GITHUB_URL));
getElementById("feedback-issues").addEventListener("click", (e) => openExternal(e, ISSUES_URL));

/**
 * Точка входа попапа: применяет язык, настраивает select и роутер,
 * подставляет версию и загружает состояние из service worker.
 *
 * @returns {Promise<void>}
 */
async function init() {
    const language = await getLanguage();
    setCurrentLanguage(language);
    applyI18n();
    renderLanguageTrigger(language);
    setupLanguageSelect();
    loadVersion();
    await loadState();
}

void init();
