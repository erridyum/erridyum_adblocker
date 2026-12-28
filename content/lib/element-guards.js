/* ============================================================
   Общие guard-функции: что нельзя скрывать и выбирать.

   Загружается в основной документ перед ad-markers.js и в
   frame-слой пикера (all_frames): в iframe нужны те же проверки
   структурных элементов и плееров, но без text-hiding.

   В top frame файл попадает дважды — из обоих entries
   manifest.json. Установка идемпотентна: повторный запуск ничего
   не делает. Сами функции экспортируются в глобальный контекст
   через globalThis и доступны другим content-скриптам как
   обычные глобальные имена.

   playerShadowHosts заполняет scanForPlayerShadowHosts в
   ad-markers.js (только основной документ). В iframe множество
   пустое: проверяются прямые video/player-селекторы и shadow root
   самого элемента.
   ============================================================ */

(() => {
    if (window.__erridyumElementGuardsInstalled) return;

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
     *
     * @param {ParentNode|null} root - корень обхода
     * @param {number} depth - текущая глубина рекурсии
     * @param {Element[]} out - накопитель shadow-хостов
     * @returns {Element[]}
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
     *
     * @param {ParentNode|null} root - корень проверки
     * @param {number} [depth] - текущая глубина рекурсии
     * @returns {boolean}
     */
    function shadowHasPlayer(root, depth = 0) {
        if (!root || depth > MAX_SHADOW_DEPTH) return false;

        const roots = [root, ...collectShadowHosts(root, depth, []).map((h) => h.shadowRoot)];

        for (const r of roots) {
            try {
                if (r && r.querySelector && r.querySelector("video")) return true;
            } catch (e) {
                continue;
            }
            for (const sel of PLAYER_SELECTORS) {
                if (sel === "video") continue;
                try {
                    if (r && r.querySelector && r.querySelector(sel)) return true;
                } catch (e) {}
            }
        }
        return false;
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
     *
     * @param {Element} el - проверяемый элемент
     * @returns {boolean}
     */
    function isInsidePlayer(el) {
        for (const sel of PLAYER_SELECTORS) {
            try {
                if (el.closest(sel)) return true;
            } catch (e) {}
        }

        /** @type {ShadowRoot|null} */
        let root = /** @type {ShadowRoot|null} */ (
            el.getRootNode ? el.getRootNode() : null
        );
        while (root && root.host) {
            const host = root.host;
            if (playerShadowHosts.has(host)) return true;
            // closest() проверяет и сам host: ищем плеер среди его предков.
            for (const sel of PLAYER_SELECTORS) {
                try {
                    if (host.closest(sel)) return true;
                } catch (e) {}
            }
            root = /** @type {ShadowRoot|null} */ (
                host.getRootNode ? host.getRootNode() : null
            );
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
     *
     * @param {Element} el - проверяемый элемент
     * @returns {boolean}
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

    Object.assign(globalThis, {
        isStructuralElement,
        isInsidePlayer,
        containsPlayerDeep,
        collectShadowHosts,
        shadowHasPlayer,
        playerShadowHosts
    });

    window.__erridyumElementGuardsInstalled = true;
})();
