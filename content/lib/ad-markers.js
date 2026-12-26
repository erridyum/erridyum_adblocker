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

/* exported hideAdInElement, revalidateHidden, scanForPlayerShadowHosts, containsPlayerDeep, startAdMarkerHiding */

/** Текстовые маркеры рекламы; сравниваются с текстом без пробелов. */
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

/** Максимальная длина textContent кандидата (для обычного матчера). */
const MAX_CANDIDATE_TEXT_LENGTH = 200;

/** Минимальная длина textContent кандидата. */
const MIN_CANDIDATE_TEXT_LENGTH = 4;

/** Минимальная длина текста разбитого лейбла. */
const ROTATED_LABEL_MIN_LENGTH = 5;
/** Максимальная длина текста разбитого лейбла. */
const ROTATED_LABEL_MAX_LENGTH = 20;
/** Максимальная длина одного куска разбитого лейбла. */
const ROTATED_CHUNK_MAX_LENGTH = 6;
/** Предел числа детей контейнера, к которому поднимается findRotatedContainer. */
const MAX_CONTAINER_CHILDREN = 20;

/**
 * Зоны, в которых ничего не скрываем: поля ввода, редактируемые
 * области, поиск, списки автодополнения и формы. Пользователь
 * набирает слово «реклама» — это не рекламный блок.
 */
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

/** Текстовые блоки статьи: скрывать их по слову «реклама» нельзя. */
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

/**
 * Хосты, где text-based hiding отключён.
 * market.yandex.*: лейбл «Реклама» стоит почти в каждой карточке
 * товара, findRotatedContainer поднимается до обёртки изображения
 * и скрывает его. Реклама Маркета режется DNR и domain-селекторами
 * по data-apiary-widget-name.
 * vkvideo.ru: лейбл «Реклама» встречается в рекомендациях, и
 * скрывается правая колонка с другими видео. Преролл режется DNR,
 * авто-скипом и manual CSS.
 */
const TEXT_HIDING_DISABLED_HOSTS = [
    /(^|\.)market\.yandex\./,
    /(^|\.)vkvideo\.ru$/,
];

/**
 * Проверяет, отключено ли скрытие по текстовым маркерам на текущем
 * хосте (см. TEXT_HIDING_DISABLED_HOSTS).
 *
 * @returns {boolean} true, если текстовый матчер на этом хосте не работает
 */
function isTextHidingDisabled() {
    const host = window.location.hostname;
    return TEXT_HIDING_DISABLED_HOSTS.some((re) => re.test(host));
}

/** Признаки контейнера рекламы. */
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
];
/** Структурные теги и корневые контейнеры приложений. */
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

/**
 * Плееры, которые нельзя скрывать ни при каких условиях.
 * Проверяются в обе стороны:
 *   - isInsidePlayer(el)  — элемент внутри плеера;
 *   - containsPlayerDeep(el) — элемент (контейнер) содержит плеер.
 *
 * Вторая проверка критична: лейбл «Реклама» может стоять внутри
 * плеера, а findRotatedContainer поднимается по родителям и может
 * выйти ЗА пределы плеера. Тогда isInsidePlayer(parent) уже false,
 * и скрывается внешний layout вместе с <video>. Именно так на
 * RuTube скрывалась вся страница, а на VK Video пропадает плеер
 * (звук при этом продолжает играть).
 */
const PLAYER_SELECTORS = [
    "video",
    "[class='player-wrapper']",
    "[class*='player-container']",
    "[class*='PlayerContainer']",
    "[class*='video-player']",
    "[class*='VideoPlayer']",
    "[class*='videoplayer']",
    "#movie_player",
    ".html5-video-player",
    "[data-testid*='video-player']",
];

/**
 * Shadow-хосты, внутри которых найден плеер.
 * Кэш нужен, чтобы не сканировать все shadow root на каждый узел.
 */
const playerShadowHosts = new Set();

/**
 * Элементы, которые скрыли именно мы. Нужны, чтобы вернуть
 * display обратно, если внутрь позже смонтируется плеер.
 */
const hiddenByUs = new Set();

/**
 * Приводит текст к виду для сравнения: нижний регистр без пробелов.
 *
 * @param {string} str - исходный textContent (может быть null)
 * @returns {string} склеенный текст в нижнем регистре
 */
function collapseText(str) {
    return (str || "").toLowerCase().replace(/\s+/g, "");
}

/**
 * Латинские гомоглифы вместо кириллицы. Mail.ru пишет «Реклама» как
 * «aPeĸлaмa»: латинские a, P, e, ĸ (U+0138) и кириллица вперемешку.
 * Для проверки лейбла переводим похожие латинские буквы в кириллицу.
 * Сравнение идёт только с «реклама», поэтому транслит «peklama»
 * тоже распознаётся, а обычный английский текст под шаблон не попадает.
 */
const HOMOGLYPH_MAP = {
    a: "а",
    c: "с",
    e: "е",
    k: "к",
    m: "м",
    o: "о",
    p: "р",
    x: "х",
    y: "у",
    "ĸ": "к"
};

/**
 * Заменяет латинские гомоглифы на кириллические, чтобы «aPeĸлaмa»
 * совпало с «реклама» (см. HOMOGLYPH_MAP).
 *
 * @param {string} collapsed - текст после collapseText
 * @returns {string} текст, в котором похожие латинские буквы заменены кириллицей
 */
function normalizeHomoglyphs(collapsed) {
    return collapsed.replace(/[acekmopxyĸ]/g, (ch) => HOMOGLYPH_MAP[ch] || ch);
}

/**
 * Иногда лейбл не только разрезают, но и перемешивают буквы:
 * «aPeaлĸePĸлaмa» → «ареалкерклама». Подстроки «рекл» там нет, зато
 * весь короткий текст состоит из букв слова «реклама», и все шесть
 * разных букв в нём есть. Длина от 7 отсекает обычные слова вроде
 * «марка», «рамка», «камера», «маклер».
 */
const LABEL_LETTERS = new Set("реклама");
/** Обязательные буквы перемешанного лейбла. */
const LABEL_REQUIRED_LETTERS = ["р", "е", "к", "л", "а", "м"];

/**
 * Проверяет, что короткий текст целиком состоит из букв слова «реклама»
 * и содержит все шесть разных букв — признак перемешанного лейбла.
 *
 * @param {string} normalized - текст после normalizeHomoglyphs
 * @returns {boolean} true, если это перемешанный лейбл «реклама»
 */
function isMixedAdLabel(normalized) {
    if (normalized.length < 7) return false;

    const seen = new Set();
    for (const ch of normalized) {
        if (!LABEL_LETTERS.has(ch)) return false;
        seen.add(ch);
    }

    return LABEL_REQUIRED_LETTERS.every((ch) => seen.has(ch));
}

/**
 * Ищет в тексте первый известный рекламный маркер.
 *
 * @param {string} collapsed - текст после collapseText
 * @returns {string|null} найденный маркер или null, если маркеров нет
 */
function matchMarker(collapsed) {
    for (const marker of AD_TEXT_MARKERS) {
        if (collapsed.includes(marker)) return marker;
    }
    return null;
}

/**
 * Распознаёт разбитый лейбл «реклама»: текст разрезан на короткие
 * элементы и текстовые узлы, перемешан или набран гомоглифами.
 *
 * @param {Element} el - кандидат с коротким текстом
 * @returns {boolean} true, если текст похож на разрезанный рекламный лейбл
 */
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
    // «амалкреклаерма». Достаточно корня «рекл». Латинские гомоглифы
    // снимаем до проверки: «aPeĸлaмa» → «ареклама».
    const normalized = normalizeHomoglyphs(collapsed);
    return normalized.includes("рекл") ||
        /р.к.м.*а/.test(normalized) ||
        isMixedAdLabel(normalized);
}

/**
 * Проверяет, матчится ли элемент хотя бы под один из селекторов.
 * Невалидные селекторы пропускаются.
 *
 * @param {Element} el - проверяемый элемент
 * @param {string[]} selectors - список CSS-селекторов
 * @returns {boolean} true при первом совпадении
 */
function matchesAny(el, selectors) {
    if (!el || !el.matches) return false;
    for (const sel of selectors) {
        try {
            if (el.matches(sel)) return true;
        } catch (e) {}
    }
    return false;
}

/** Предел глубины рекурсии при обходе вложенных shadow root. */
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
            console.log("[erridyum_adblocker] unhid player ancestor");
        }
        node = composedParent(node);
    }
}

/**
 * Структурный элемент страницы: html, body, main, header, footer, nav,
 * корневые контейнеры приложений и shadow-хосты. Скрывать нельзя.
 *
 * @param {Element} el - проверяемый элемент
 * @returns {boolean} true, если элемент структурный
 */
function isStructuralElement(el) {
    if (!el) return true;

    // Shadow-хост может быть плеером (VK Video). Скрывать его нельзя.
    if (el.shadowRoot) return true;

    return matchesAny(el, STRUCTURAL_SELECTORS);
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
        if (playerShadowHosts.has(host)) return true;
        // closest() проверяет и сам host: ищем плеер среди его предков.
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

/**
 * Ищет контейнер рекламы: сначала по семантическим селекторам,
 * затем по характерной ширине 160px, иначе возвращает сам элемент.
 * Структурные элементы, плееры и их обёртки отбрасываются.
 *
 * @param {HTMLElement} el - кандидат, на котором найден рекламный текст
 * @returns {Element|null} контейнер для скрытия или null
 */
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

/**
 * Креатив рекламной карточки: канвас, видео или крупная картинка.
 * Мелкие иконки и фавиконы креативом не считаются.
 */
const CREATIVE_MIN_WIDTH = 100;
/** Минимальная высота креатива в px. */
const CREATIVE_MIN_HEIGHT = 80;

/**
 * Карточку с креативом не ищем в контейнерах с длинным текстом:
 * это уже лента или колонка, а не один блок.
 */
const ROTATED_CARD_MAX_TEXT = 600;

/**
 * Проверяет, что в поддереве есть крупный креатив: канвас, видео
 * или картинка не меньше CREATIVE_MIN_WIDTH × CREATIVE_MIN_HEIGHT.
 *
 * @param {Element} el - контейнер карточки
 * @returns {boolean} true, если найден крупный медиа-элемент
 */
function hasCreativeMedia(el) {
    if (!el || !el.querySelectorAll) return false;

    let nodes;
    try {
        nodes = el.querySelectorAll("canvas, video, img");
    } catch (e) {
        return false;
    }

    for (const node of nodes) {
        if (!node.getBoundingClientRect) continue;
        const rect = node.getBoundingClientRect();
        if (rect.width >= CREATIVE_MIN_WIDTH && rect.height >= CREATIVE_MIN_HEIGHT) {
            return true;
        }
    }
    return false;
}

/**
 * Поднимается от лейбла вверх и ищет контейнер-карточку: узел с двумя
 * содержательными детьми. При countCreative предпочитает контейнер
 * с креативом, а последний подходящий запоминает как fallback.
 *
 * @param {Element} el - элемент с рекламным лейблом
 * @param {boolean} [countCreative] - искать контейнер с креативом
 * @returns {Element|null} контейнер карточки или null
 */
function findRotatedContainer(el, countCreative) {
    let cur = el;
    let fallback = null;
    const stop = () => (countCreative ? fallback : null);

    for (let i = 0; i < 6 && cur; i++) {
        const parent = cur.parentElement;
        if (!parent) break;
        if (parent.children.length > MAX_CONTAINER_CHILDREN) return stop();
        if (isStructuralElement(parent)) return stop();
        if (parent.shadowRoot) return stop();
        if (containsShadowHost(parent)) return stop();
        if (isNoHideZone(parent)) return stop();
        if (isTextBlockElement(parent)) return stop();
        if (parent.querySelector(NO_HIDE_SELECTOR)) return stop();
        if (isInsidePlayer(parent)) return stop();
        // Не поднимаемся через границу плеера: если родитель уже
        // содержит <video> (в том числе в shadow DOM), скрывать его
        // нельзя. Возвращаем null, чтобы не уйти ещё выше —
        // к layout всей страницы.
        if (containsPlayerDeep(parent)) return stop();

        // У разбитого лейбла креатив (канвас, видео, крупная картинка)
        // обычно лежит рядом с текстом, а первый родитель с двумя
        // текстовыми блоками — лишь заголовок с подписью. Если такой
        // предок нашёлся, скрываем всю карточку, а не её текстовую
        // часть. Пока в контейнере немного текста: лента и колонка
        // сюда не попадут.
        if (countCreative && hasCreativeMedia(parent) &&
            collapseText(parent.textContent).length <= ROTATED_CARD_MAX_TEXT) {
            return parent;
        }

        let meaningfulChildren = 0;
        for (const child of parent.children) {
            if (collapseText(child.textContent).length > 20) meaningfulChildren++;
        }
        if (meaningfulChildren >= 2) {
            if (!countCreative) return parent;
            if (!fallback) fallback = parent;
        }

        cur = parent;
    }

    return fallback;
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
/** Предел числа картинок в скрываемом контейнере. */
const MAX_IMAGES_IN_HIDDEN_TARGET = 4;

/**
 * Контейнер с большим числом ссылок или картинок: навигация, список
 * рекомендаций или сетка товаров. Скрывать такой блок нельзя.
 *
 * @param {Element} el - проверяемый контейнер
 * @returns {boolean} true, если это контентная сетка или лента
 */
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

/**
 * Элемент в зоне, где скрывать нельзя: поле ввода, редактируемая
 * область, поиск, форма или список автодополнения.
 *
 * @param el - проверяемый элемент
 * @returns {boolean} true, если элемент попадает под NO_HIDE_SELECTOR
 */
function isNoHideZone(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    try {
        return Boolean(el.closest(NO_HIDE_SELECTOR));
    } catch (e) {
        return false;
    }
}

/**
 * Текстовый блок статьи (P, ARTICLE, H1–H6, LI, PRE, CODE, TD, TH):
 * скрывать его по слову «реклама» нельзя.
 *
 * @param {Element} el - проверяемый элемент
 * @returns {boolean} true, если тег входит в TEXT_BLOCK_TAGS
 */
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

/**
 * Ищет рекламный контейнер только по семантическим селекторам,
 * без generic-подъёма по родителям.
 *
 * @param {Element} el - элемент, с которого начинаем поиск
 * @returns {Element|null} ближайший явный рекламный контейнер или null
 */
function findAdContainerStrict(el) {
    for (const sel of AD_CONTAINER_SELECTORS) {
        const container = el.closest(sel);
        if (container) return container;
    }
    return null;
}

/**
 * Главная проверка кандидата: решает, рекламный ли это блок, и скрывает
 * найденный контейнер через inline display:none !important.
 * Скрытый элемент запоминается в hiddenByUs.
 *
 * @param el - элемент-кандидат из обхода DOM
 * @param {string} logPrefix - префикс для console.log при скрытии
 * @returns {string|null} сработавший маркер или null, если ничего не скрыто
 */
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

    const marker = matchMarker(collapsed);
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
            target = findRotatedContainer(el, true);
            // Rotated-детектор мог не найти контейнер: тогда пробуем
            // явный рекламный контейнер по семантическим селекторам.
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
        console.warn("[erridyum_adblocker] skip page-level element:", target);
        return null;
    }
    if (isContentContainer(target)) {
        console.warn("[erridyum_adblocker] skip content container:", target);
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
        console.log(`[erridyum_adblocker] revalidated hidden: ${restored} restored`);
    }

    return restored;
}

/**
 * Обходит span/div/a на странице и скрывает блоки с рекламными
 * маркерами. Перед обходом обновляет кэш shadow-хостов с плеерами.
 *
 * @returns {void}
 */
function hideAdMarkers() {
    if (!document.body) return;

    // Обновляем кэш shadow-хостов до обхода: если плеер уже есть,
    // его предки не будут скрыты.
    scanForPlayerShadowHosts(document.documentElement);

    const candidates = document.querySelectorAll("span, div, a");
    for (const el of candidates) {
        hideAdInElement(el, "[erridyum_adblocker] hid ad marker block:");
    }
}

/**
 * Запускает скрытие маркеров после готовности DOM и страховочный
 * таймер: чистит кэши и ищет плеер в новых shadow root.
 *
 * @returns {void}
 */
function startAdMarkerHiding() {
    const run = () => {
        try {
            hideAdMarkers();
        } catch (e) {
            console.error("[erridyum_adblocker] hideAdMarkers failed:", e);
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
