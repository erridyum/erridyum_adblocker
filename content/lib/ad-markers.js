/* ============================================================

ЗАЩИТА ОТ ЛОЖНЫХ СРАБАТЫВАНИЙ:

Не скрываем структурные элементы: html, body, main,
header, footer, nav, #root, #app, #react-root, #__next,
а также shadow-хосты (внутри может быть плеер).

Не скрываем элементы внутри плееров (video,
class*=player, #movie_player и т.п.) и элементы,
которые содержат плеер — в том числе внутри shadow DOM.

findRotatedContainer не поднимается к контейнерам
с более чем MAX_CONTAINER_CHILDREN детьми.

findRotatedContainer и findAdContainer возвращают null,
если не нашли подходящий контейнер.

ВАЖНО про shadow DOM:
querySelector("video") и CSS :has(video) не видят содержимое
shadow root. VK Video держит плеер в shadow DOM, поэтому
проверки containsPlayerDeep/isInsidePlayer обходят открытые
shadow-корни через composedParent и кэш playerShadowHosts.
Если в shadow-хосте появился <video>, все предки, скрытые
нами ранее, разскрываются (unhideAncestorsOfPlayer).
=========================================================== */

const AD_TEXT_MARKERS = [
    "реклама",
    "реклам",
    "промо",
    "спонсор",
    "рекламный",
    "партнёрскийматериал",
    "advertisement",
    "sponsored",
    "объявлениескрыто",
    "рекламноеобъявление",
];

// Максимальная длина textContent кандидата (для обычного матчера).
const MAX_CANDIDATE_TEXT_LENGTH = 200;

// Минимальная длина textContent кандидата.
const MIN_CANDIDATE_TEXT_LENGTH = 4;

// Границы длины текста разбитого лейбла.
const ROTATED_LABEL_MIN_LENGTH = 5;
const ROTATED_LABEL_MAX_LENGTH = 20;
const ROTATED_CHUNK_MAX_LENGTH = 6;
const MAX_CONTAINER_CHILDREN = 20;

// Зоны, в которых ничего не скрываем: поля ввода, редактируемые
// области, поиск, списки автодополнения и формы. Пользователь
// набирает слово «реклама» — это не рекламный блок.
const NO_HIDE_SELECTOR = [
    "input",
    "textarea",
    "[contenteditable='']",
    "[contenteditable='true']",
    "[contenteditable='plaintext-only']",
    "[role='textbox']",
    "[role='combobox']",
    "[role='search']",
    "[role='listbox']",
    "[role='option']",
    "form",
].join(",");

// Текстовые блоки статьи: скрывать их по слову «реклама» нельзя.
const TEXT_BLOCK_TAGS = new Set([
    "P",
    "ARTICLE",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "LI",
    "BLOCKQUOTE",
    "PRE",
    "CODE",
    "TD",
    "TH",
]);

// Хосты, где text-based hiding отключён.
// market.yandex.*: лейбл «Реклама» стоит почти в каждой карточке
// товара, findRotatedContainer поднимается до обёртки изображения
// и скрывает его. Реклама Маркета режется DNR и domain-селекторами
// по data-apiary-widget-name.
// vkvideo.ru: лейбл «Реклама» встречается в рекомендациях, и
// скрывается правая колонка с другими видео. Преролл режется DNR,
// авто-скипом и manual CSS.
const TEXT_HIDING_DISABLED_HOSTS = [
    /(^|\.)market\.yandex\./,
    /(^|\.)vkvideo\.ru$/,
];

function isTextHidingDisabled() {
    const host = window.location.hostname;
    return TEXT_HIDING_DISABLED_HOSTS.some((re) => re.test(host));
}

// Признаки контейнера рекламы.
const AD_CONTAINER_SELECTORS = [
    // AdFox: верхний баннер на выдаче Яндекса. Корень важнее
    // внутреннего баннера: скрываем блок вместе с его отступами.
    '[class*="AdfoxBanner_root"]',
    '[class*="AdfoxBanner_banner"]',
    '[id^="adfox-serp"]',
    '[id^="adfox-"]',
    '[id^="adfox_"]',
    '[id^="trg-b-"]',
    '[id^="b"][data-rendertype="native"]',
    '[id^="yandex_ad_R-"]',
    '[data-testid$="-ad"]',
    '[data-testid*="-ad-"]',
    '[data-new-adtune="true"]',
    '[data-cv3dnq1w-click="imageGallery"]',
    '[data-cv3dnq1w-click="title"]',
    // Карточка рекламы mail.ru (правый столбец). Классы со хешами
    // styled-components, но стабильны в пределах сборки mail.ru.
    // .sc-11jeste — сама карточка; .sc-1ymix5g — её внутренняя панель
    // «Объявление скрыто», поэтому карточка должна идти в списке раньше:
    // findAdContainer берёт ближайший предок по первому совпавшему селектору.
    '.sc-11jeste',
    '.sc-1v5ykgi',
    '.sc-1ymix5g',
];
const STRUCTURAL_SELECTORS = [
    "html",
    "body",
    "main",
    "header",
    "footer",
    "nav",
    "#root",
    "#app",
    "#react-root",
    "#__next",
];

// Плееры, которые нельзя скрывать ни при каких условиях.
// Проверяются в обе стороны:
//   - isInsidePlayer(el)  — элемент внутри плеера;
//   - containsPlayerDeep(el) — элемент (контейнер) содержит плеер.
//
// Вторая проверка критична: лейбл «Реклама» может стоять внутри
// плеера, а findRotatedContainer поднимается по родителям и может
// выйти ЗА пределы плеера. Тогда isInsidePlayer(parent) уже false,
// и скрывается внешний layout вместе с <video>. Именно так на
// RuTube скрывалась вся страница, а на VK Video пропадает плеер
// (звук при этом продолжает играть).
const PLAYER_SELECTORS = [
    "video",
    "[class='video-player']",
    "[class='player-wrapper']",
    "[class*='player-container']",
    "[class*='PlayerContainer']",
    "[class*='video-player']",
    "[class*='VideoPlayer']",
    "[class*='videoplayer']",
    "#movie_player",
    ".html5-video-player",
    "[data-testid='video-player']",
    "[data-testid*='video-player']",
];

// Shadow-хосты, внутри которых найден плеер.
// Кэш нужен, чтобы не сканировать все shadow root на каждый узел.
const playerShadowHosts = new Set();

// Элементы, которые скрыли именно мы. Нужны, чтобы вернуть
// display обратно, если внутрь позже смонтируется плеер.
const hiddenByUs = new Set();

function collapseText(str) {
    return (str || "").toLowerCase().replace(/\s+/g, "");
}

function matchMarker(collapsed) {
    for (const marker of AD_TEXT_MARKERS) {
        if (collapsed.includes(marker)) return marker;
    }
    return null;
}

function isRotatedAdLabel(el) {
    const collapsed = collapseText(el.textContent);
    if (collapsed.length < ROTATED_LABEL_MIN_LENGTH) return false;
    if (collapsed.length > ROTATED_LABEL_MAX_LENGTH) return false;

    // Лейбл режут не только на элементы, но и на текстовые узлы:
    // <div>амалк</div>Рекла<div>ма</div>. Считаем childNodes, а не
    // children. Все непустые куски должны быть короткими: обычный
    // текст статьи разбит на длинные узлы и сюда не попадёт.
    const nodes = [];
    for (const node of el.childNodes) {
        const text = collapseText(node.textContent);
        if (text.length > 0) nodes.push(text);
    }
    if (nodes.length < 3) return false;
    for (const text of nodes) {
        if (text.length > ROTATED_CHUNK_MAX_LENGTH) return false;
    }

    // «реклама» может быть разрезана и перемешана: «амалкреклама»,
    // «амалкреклаерма». Достаточно корня «рекл».
    return collapsed.includes("рекл") || /р.к.м.*а/.test(collapsed);
}

function matchesAny(el, selectors) {
    if (!el || !el.matches) return false;
    for (const sel of selectors) {
        try {
            if (el.matches(sel)) return true;
        } catch (e) {}
    }
    return false;
}

const MAX_SHADOW_DEPTH = 6;

/**
 * Собирает все shadow-хосты в поддереве, включая вложенные
 * shadow root. VKUI строит вложенные компоненты: video лежит
 * не в первом shadow root, а на 2-3 уровня глубже.
 */
function collectShadowHosts(root, depth, out) {
    if (!root || depth > MAX_SHADOW_DEPTH || !root.querySelectorAll) return out;

    for (const el of root.querySelectorAll("*")) {
        if (!el.shadowRoot) continue;
        if (!out.includes(el)) out.push(el);
        collectShadowHosts(el.shadowRoot, depth + 1, out);
    }
    return out;
}

/**
 * Есть ли <video> в root или в любом вложенном открытом shadow root.
 */
function shadowHasPlayer(root, depth = 0) {
    if (!root || depth > MAX_SHADOW_DEPTH) return false;

    const roots = [root, ...collectShadowHosts(root, depth, []).map((h) => h.shadowRoot)];

    for (const r of roots) {
        try {
            if (r.querySelector && r.querySelector("video")) return true;
        } catch (e) {
            continue;
        }
        for (const sel of PLAYER_SELECTORS) {
            if (sel === "video") continue;
            try {
                if (r.querySelector(sel)) return true;
            } catch (e) {}
        }
    }
    return false;
}

/**
 * В поддереве есть shadow host. Такие узлы — компоненты и layout
 * (VKUI), а не рекламные карточки. Скрывать их нельзя: внутри
 * может быть плеер, которого не видно из светлого DOM.
 */
function containsShadowHost(el) {
    if (!el || !el.querySelectorAll) return false;
    for (const node of el.querySelectorAll("*")) {
        if (node.shadowRoot) return true;
    }
    return false;
}

/**
 * Родитель в composed-дереве: обычный parentElement, а на границе
 * shadow root — его host. Без этого подъём от узла внутри плеера
 * упирается в ShadowRoot и не доходит до обёртки страницы.
 */
function composedParent(el) {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode ? el.getRootNode() : null;
    return root && root.host ? root.host : null;
}

/**
 * Сканирует поддерево и запоминает shadow-хосты, внутри которых
 * есть плеер. Вызывается при старте и на каждый добавленный узел.
 */
function scanForPlayerShadowHosts(root) {
    if (!root || root.nodeType !== 1) return;

    const hosts = root.shadowRoot
        ? [root, ...collectShadowHosts(root, 0, [])]
        : collectShadowHosts(root, 0, []);

    for (const host of hosts) {
        if (playerShadowHosts.has(host)) continue;
        if (!shadowHasPlayer(host.shadowRoot)) continue;

        playerShadowHosts.add(host);
        unhideAncestorsOfPlayer(host);
    }
}

/**
 * Разскрывает предков shadow-хоста с плеером, если мы скрыли их
 * раньше, чем плеер успел смонтироваться.
 */
function unhideAncestorsOfPlayer(host) {
    let node = host;
    while (node) {
        if (hiddenByUs.has(node)) {
            node.style.removeProperty("display");
            hiddenByUs.delete(node);
            console.log("[erst_dev_adblocker] unhid player ancestor");
        }
        node = composedParent(node);
    }
}

function isStructuralElement(el) {
    if (!el) return true;

    // Shadow-хост может быть плеером (VK Video). Скрывать его нельзя.
    if (el.shadowRoot) return true;

    for (const sel of STRUCTURAL_SELECTORS) {
        try {
            if (el.matches(sel)) return true;
        } catch (e) {}
    }
    return false;
}

/**
 * Элемент находится внутри плеера. Сначала обычный closest,
 * затем подъём по границам shadow root — для узлов, которые
 * лежат внутри shadow-хоста с плеером.
 */
function isInsidePlayer(el) {
    for (const sel of PLAYER_SELECTORS) {
        try {
            if (el.closest(sel)) return true;
        } catch (e) {}
    }

    let root = el.getRootNode ? el.getRootNode() : null;
    while (root && root.host) {
        const host = root.host;
        if (matchesAny(host, PLAYER_SELECTORS)) return true;
        if (playerShadowHosts.has(host)) return true;
        for (const sel of PLAYER_SELECTORS) {
            try {
                if (host.closest(sel)) return true;
            } catch (e) {}
        }
        root = host.getRootNode ? host.getRootNode() : null;
    }
    return false;
}

/**
 * Содержит ли элемент плеер внутри себя — в светлом DOM или
 * в открытом shadow root.
 *
 * Нужна потому, что isInsidePlayer проверяет только предков.
 * Если скрыть контейнер-обёртку плеера, isInsidePlayer(target)
 * вернёт false, а видео исчезнет: display:none не останавливает
 * воспроизведение, поэтому звук остаётся.
 */
function containsPlayerDeep(el) {
    if (!el) return false;

    if (el.nodeType === 1 && matchesAny(el, PLAYER_SELECTORS)) return true;

    try {
        if (el.querySelector && el.querySelector("video")) return true;
    } catch (e) {
        return false;
    }

    if (el.shadowRoot && shadowHasPlayer(el.shadowRoot)) return true;

    for (const host of playerShadowHosts) {
        try {
            if (el.contains && el.contains(host)) return true;
        } catch (e) {}
    }

    return false;
}

function findAdContainer(el) {
    for (const sel of AD_CONTAINER_SELECTORS) {
        const container = el.closest(sel);
        if (container) {
            if (isStructuralElement(container)) return null;
            if (isInsidePlayer(container)) return null;
            if (containsPlayerDeep(container)) return null;
            return container;
        }
    }
    let cur = el;
    for (let i = 0; i < 8 && cur; i++) {
        if (cur.style && cur.style.width === "160px") {
            if (isStructuralElement(cur)) return null;
            if (isInsidePlayer(cur)) return null;
            if (containsPlayerDeep(cur)) return null;
            return cur;
        }
        cur = cur.parentElement;
    }
    if (isStructuralElement(el)) return null;
    if (isInsidePlayer(el)) return null;
    if (containsPlayerDeep(el)) return null;
    return el;
}

function findRotatedContainer(el) {
    let cur = el;
    for (let i = 0; i < 6 && cur; i++) {
        const parent = cur.parentElement;
        if (!parent) return null;
        if (parent.children.length > MAX_CONTAINER_CHILDREN) return null;
        if (isStructuralElement(parent)) return null;
        if (parent.shadowRoot) return null;
        if (containsShadowHost(parent)) return null;
        if (isNoHideZone(parent)) return null;
        if (isTextBlockElement(parent)) return null;
        if (parent.querySelector(NO_HIDE_SELECTOR)) return null;
        if (isInsidePlayer(parent)) return null;
        // Не поднимаемся через границу плеера: если родитель уже
        // содержит <video> (в том числе в shadow DOM), скрывать его
        // нельзя. Возвращаем null, чтобы не уйти ещё выше —
        // к layout всей страницы.
        if (containsPlayerDeep(parent)) return null;
        let meaningfulChildren = 0;
        for (const child of parent.children) {
            const t = collapseText(child.textContent);
            if (t.length > 20) meaningfulChildren++;
        }
        if (meaningfulChildren >= 2) return parent;
        cur = parent;
    }
    return null;
}

/**
 * Элемент занимает почти весь экран. Такие узлы — layout-обёртки
 * (VKUI SplitLayout и т.п.), а не рекламный блок. Скрывать их
 * нельзя: вместе с ними исчезает плеер, а звук продолжает играть.
 */
function isPageLevelElement(el) {
    if (!el || !el.getBoundingClientRect) return false;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

    const vw = window.innerWidth || 0;
    const vh = window.innerHeight || 0;
    if (!vw || !vh) return false;

    return rect.height >= vh * 0.8 && rect.width >= vw * 0.4;
}

/**
 * Контейнер с большим числом ссылок или картинок — это навигация,
 * список рекомендаций или сетка товаров, а не рекламный блок.
 * Скрытие такого контейнера ломает страницу: на VK Video так
 * пропадала правая колонка с другими видео.
 */
const MAX_LINKS_IN_HIDDEN_TARGET = 8;
const MAX_IMAGES_IN_HIDDEN_TARGET = 4;

function isContentContainer(el) {
    if (!el || !el.querySelectorAll) return false;
    try {
        if (el.querySelectorAll("a[href]").length >= MAX_LINKS_IN_HIDDEN_TARGET) return true;
        if (el.querySelectorAll("img").length >= MAX_IMAGES_IN_HIDDEN_TARGET) return true;
    } catch (e) {
        return false;
    }
    return false;
}

function isNoHideZone(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    try {
        return Boolean(el.closest(NO_HIDE_SELECTOR));
    } catch (e) {
        return false;
    }
}

function isTextBlockElement(el) {
    return Boolean(el && TEXT_BLOCK_TAGS.has(el.tagName));
}

/**
 * Видимый элемент. Скрытые mirror-дивы (autosize textarea, измерения,
 * aria-hidden) трогать нельзя: сайт читает их размер и пересчитывает
 * layout, из-за чего поле ввода меняет высоту.
 */
function isVisibleElement(el) {
    if (!el || !el.getBoundingClientRect) return false;
    try {
        if (el.closest('[aria-hidden="true"]')) return false;
    } catch (e) {
        return false;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (rect.right <= 0 || rect.bottom <= 0) return false;

    let cs;
    try {
        cs = getComputedStyle(el);
    } catch (e) {
        return false;
    }
    if (cs.visibility === "hidden" || cs.opacity === "0") return false;

    return true;
}

/**
 * Текст элемента — самостоятельный лейбл, а не предложение.
 * «Реклама», «Реклама 18+», «Рекламное объявление» — да.
 * «Это реклама», «реклама в нашем сервисе» — нет.
 */
function isStandaloneLabel(collapsed) {
    if (collapsed.length > ROTATED_LABEL_MAX_LENGTH) return false;

    for (const marker of AD_TEXT_MARKERS) {
        if (collapsed === marker) return true;
        if (
            collapsed.startsWith(marker) &&
            !/[a-zа-яё]/.test(collapsed.slice(marker.length))
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Лейбл с мусорным префиксом: «амалкереклама». Принимается только
 * вместе с известным рекламным контейнером: иначе за рекламу можно
 * принять обычный текст.
 */
function isJunkPrefixedLabel(collapsed) {
    if (collapsed.length <= "реклама".length) return false;
    if (collapsed.length > ROTATED_LABEL_MAX_LENGTH) return false;
    return collapsed.endsWith("реклама") || collapsed.endsWith("реклам");
}

function findAdContainerStrict(el) {
    for (const sel of AD_CONTAINER_SELECTORS) {
        const container = el.closest(sel);
        if (container) return container;
    }
    return null;
}

function hideAdInElement(el, logPrefix) {
    if (isTextHidingDisabled()) return null;
    if (!el || !el.style) return null;
    if (el.shadowRoot) return null;
    if (isStructuralElement(el)) return null;
    if (isNoHideZone(el)) return null;
    if (isTextBlockElement(el)) return null;

    // Длину проверяем до обхода дерева: querySelector("video")
    // на каждом узле страницы — дорого.
    const collapsed = collapseText(el.textContent);
    if (collapsed.length < MIN_CANDIDATE_TEXT_LENGTH) return null;
    if (collapsed.length > MAX_CANDIDATE_TEXT_LENGTH) return null;

    if (isInsidePlayer(el)) return null;
    if (containsPlayerDeep(el)) return null;

    let marker = matchMarker(collapsed);
    let target;
    if (marker && isStandaloneLabel(collapsed)) {
        // Самостоятельный лейбл: «Реклама», «Реклама 18+».
        if (!isVisibleElement(el)) return null;

        // Сначала явный рекламный контейнер: у AdFox, РСЯ, Dzen и
        // Mail.ru он размечен стабильными id/class. Generic-подъём
        // по родителям на выдаче Яндекса уходит к контейнеру
        // результатов поиска, а тот затем отбрасывается проверками
        // isPageLevelElement / isContentContainer — в итоге не
        // скрывалось ничего, включая сам баннер.
        const explicit = findAdContainerStrict(el);
        if (
            explicit &&
            explicit !== el &&
            !isPageLevelElement(explicit) &&
            !isContentContainer(explicit)
        ) {
            target = explicit;
        } else {
            const structural = findRotatedContainer(el);
            target = structural !== null ? structural : findAdContainer(el);
        }
    } else {
        if (!isVisibleElement(el)) return null;

        if (isRotatedAdLabel(el)) {
            target = findRotatedContainer(el);
            // Rotated-детектор мог не найти контейнер: у Mail.ru
            // рядом с лейблом есть .sc-1v5ykgi / .sc-1ymix5g.
            if (!target) target = findAdContainerStrict(el);
        } else if (isJunkPrefixedLabel(collapsed)) {
            target = findAdContainerStrict(el);
            if (!target) return null;
        } else {
            return null;
        }
    }
    if (!target) return null;
    if (isStructuralElement(target)) return null;
    if (target.shadowRoot) return null;
    if (containsShadowHost(target)) return null;
    if (isInsidePlayer(target)) return null;
    if (containsPlayerDeep(target)) return null;
    if (isPageLevelElement(target)) {
        console.warn("[erst_dev_adblocker] skip page-level element:", target);
        return null;
    }
    if (isContentContainer(target)) {
        console.warn("[erst_dev_adblocker] skip content container:", target);
        return null;
    }
    if (isNoHideZone(target)) return null;
    if (isTextBlockElement(target)) return null;
    if (target.querySelector(NO_HIDE_SELECTOR)) return null;

    // setProperty идемпотентна: повторная установка того же значения
    // не меняет inline-стиль.
    target.style.setProperty("display", "none", "important");
    hiddenByUs.add(target);

    console.log(logPrefix + ' "' + (marker || "rotated-label") + '"');
    return marker;
}

/**
 * Снимает скрытие с узлов, которые перестали быть рекламой.
 *
 * Скрытые по текстовым маркерам узлы переживают SPA-переход:
 * observer умеет только скрывать, а hiddenByUs чистится лишь по
 * isConnected. Если контейнер остался на странице, а лейбл из него
 * убрали, он оставался скрытым навсегда. Здесь проверяем, что текст
 * всё ещё похож на рекламный; если нет — возвращаем display.
 *
 * Вызывается при смене URL (inject-css.js refreshSelectors).
 * CSS-скрытия по селекторам живут в <style>, их это не касается.
 */
function revalidateHidden() {
    if (hiddenByUs.size === 0) return 0;

    let restored = 0;

    for (const el of hiddenByUs) {
        if (!el.isConnected) {
            hiddenByUs.delete(el);
            continue;
        }

        const collapsed = collapseText(el.textContent);
        const hasMarker = Boolean(matchMarker(collapsed));
        const stillAdLabel = isRotatedAdLabel(el) ||
            (collapsed.length <= ROTATED_LABEL_MAX_LENGTH && isJunkPrefixedLabel(collapsed));

        if (hasMarker || stillAdLabel) continue;

        el.style.removeProperty("display");
        hiddenByUs.delete(el);
        restored++;
    }

    if (restored > 0) {
        console.log(`[erst_dev_adblocker] revalidated hidden: ${restored} restored`);
    }

    return restored;
}

function hideAdMarkers() {
    if (!document.body) return;

    // Обновляем кэш shadow-хостов до обхода: если плеер уже есть,
    // его предки не будут скрыты.
    scanForPlayerShadowHosts(document.documentElement);

    const candidates = document.querySelectorAll("span, div, a");
    for (const el of candidates) {
        hideAdInElement(el, "[erst_dev_adblocker] hid ad marker block:");
    }
}

function startAdMarkerHiding() {
    const run = () => {
        try {
            hideAdMarkers();
        } catch (e) {
            console.error("[erst_dev_adblocker] hideAdMarkers failed:", e);
        }
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", run, { once: true });
    } else {
        run();
    }

    // MutationObserver не видит изменения внутри shadow root.
    // Если плеер смонтировался в уже существующий shadow-хост,
    // узел в светлом DOM не менялся и observer молчит. Пока
    // есть скрытые нами элементы — раз в секунду проверяем,
    // не появился ли в каком-нибудь shadow root <video>.
    setInterval(() => {
        // Кэш shadow-хостов иначе растёт на долгих SPA-сессиях:
        // Set хранит ссылки и не даёт detached-элементам уйти в GC.
        for (const host of playerShadowHosts) {
            if (!host.isConnected) playerShadowHosts.delete(host);
        }

        let live = 0;
        for (const el of hiddenByUs) {
            if (!el.isConnected) hiddenByUs.delete(el);
            else live++;
        }
        if (live === 0) return;
        scanForPlayerShadowHosts(document.documentElement);
    }, 1000);
}
