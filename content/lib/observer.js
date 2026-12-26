/* ============================================================
   MutationObserver — ловит динамически добавленные элементы
   и скрывает те, что подходят под известные domain-селекторы,
   а также под текстовые маркеры рекламы.

   Зачем:
   CSS-селекторы применяются браузером автоматически к новым
   элементам. Но некоторые селекторы (например, с :has())
   могут не срабатывать при динамическом добавлении. Плюс —
   мы хотим ловить карточки рекламы по тексту, даже если
   классы обфусцированы.

   ВАЖНО про плеер:
   - узел с shadowRoot не скрываем никогда (внутри может быть плеер);
   - узел, содержащий плеер (в светлом DOM или в shadow root),
     не скрываем по domain-селектору;
   - новые узлы сначала сканируются на shadow-хосты с плеером
     (scanForPlayerShadowHosts из ad-markers.js), потом проверяются
     на маркеры.

   Зависимости:
   - state.currentSelectors (inject-css.js / domain-cosmetic.js)
   - hideAdInElement, containsPlayerDeep, scanForPlayerShadowHosts
     (ad-markers.js)
   ============================================================ */

/* exported startObserver */

/**
 * Запускает MutationObserver: применяет domain-селекторы к добавленным
 * узлам и проверяет их на текстовые маркеры рекламы.
 * Вызывается один раз при старте content script.
 *
 * @returns {void}
 */
function startObserver() {
    const observer = new MutationObserver((mutations) => {
        // combinedSelector пересчитывается один раз на батч мутаций:
        // между батчами state.currentSelectors не меняется (только через
        // refreshSelectors при смене URL). Пустой селектор отсекается
        // проверкой ниже — matches("") кинул бы исключение.
        const combinedSelector = state.currentSelectors.join(",");

        for (const mutation of mutations) {
            if (mutation.type === "characterData") {
                // Текст поменялся внутри существующего узла.
                // Mail.ru может наполнять контейнер текстом, не
                // вставляя новых элементов — addedNodes пустой,
                // но текст появляется.
                const parent = mutation.target.parentElement;
                if (parent) checkNodeForMarkers(parent);
                continue;
            }

            for (const node of mutation.addedNodes) {
                if (!(node instanceof Element)) continue;

                // 0. Новый shadow-хост с плеером — запомнить и,
                // если мы успели скрыть предка, разскрыть его.
                if (typeof scanForPlayerShadowHosts === "function") {
                    scanForPlayerShadowHosts(node);
                }

                // Shadow-хост не скрываем: внутри может быть плеер.
                if (node.shadowRoot) continue;

                // Контейнер с плеером не скрываем по domain-селектору.
                if (typeof containsPlayerDeep === "function" &&
                    containsPlayerDeep(node)) {
                    checkNodeForMarkers(node);
                    continue;
                }

                // 1. Проверка по domain-селекторам
                if (combinedSelector) {
                    try {
                        if (node.matches(combinedSelector)) {
                            /** @type {HTMLElement} */ (node)
                                .style.setProperty("display", "none", "important");
                        }
                        const matches = node.querySelectorAll(combinedSelector);
                        if (matches.length > 0) {
                            matches.forEach((el) => {
                                if (el.shadowRoot) return;
                                if (typeof containsPlayerDeep === "function" &&
                                    containsPlayerDeep(el)) return;
                                /** @type {HTMLElement} */ (el)
                                    .style.setProperty("display", "none", "important");
                            });
                        }
                    } catch (e) {
                        // Некоторые селекторы невалидны для matches().
                    }
                }

                // 2. Проверка по текстовым маркерам
                checkNodeForMarkers(node);
            }
        }
    });

    observer.observe(document.documentElement || document, {
        childList: true,
        subtree: true,
        characterData: true
    });

    console.log("[erridyum_adblocker] MutationObserver started");
}

/**
 * Прогоняет узел и его потомков через hideAdInElement:
 * добавленный блок может оказаться рекламой по текстовому маркеру.
 *
 * @param {Element} node — корень добавленного поддерева
 * @returns {void}
 */
function checkNodeForMarkers(node) {
    if (typeof hideAdInElement === "undefined") return;
    if (!node || !node.querySelectorAll) return;

    const elements = [node, ...node.querySelectorAll("div, span, a")];

    for (const el of elements) {
        hideAdInElement(el, "[erridyum_adblocker] hid new ad marker:");
    }
}
