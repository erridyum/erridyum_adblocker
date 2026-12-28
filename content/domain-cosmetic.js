(async () => {
    // Тогл в popup выключает DNR и вставку CSS. Content scripts
    // при этом продолжают выполняться, если их не остановить здесь:
    // text-based hiding и observer работают независимо от enabled.
    const { enabled = true } = await chrome.storage.local.get("enabled");
    if (!enabled) return;

    let mailRuSideAdsBlock = null;

    // Новая вёрстка mail.ru перерисовывает правую колонку вместе с кнопкой
    // «Убрать рекламу». Классы — хеши CSS-модулей, поэтому ищем блок по
    // семантическому атрибуту. Запускаем до refreshSelectors: если запрос
    // селекторов зависнет, скрытие колонки всё равно начнётся.
    if (/(^|\.)mail\.ru$/.test(location.hostname)) {
        hideMailRuSideAds();
        watchMailRuSideAds();
    }

    await refreshSelectors(window.location.href);
    watchUrlChanges();
    startAutoSkip();
    startAdMarkerHiding();

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", startObserver, { once: true });
    } else {
        startObserver();
    }

    /**
     * Скрывает правый рекламный блок mail.ru целиком.
     *
     * Кнопка «Убрать рекламу» лежит внутри того же контейнера, что и
     * колонка с инлайновой шириной. Ширина колонки зависит от вёрстки
     * (160px, 240px), поэтому ищем не конкретное значение, а сам факт
     * style="width: …". Поднимаемся от кнопки до ближайшего такого
     * предка и прячем его. Если его нет, отступаем на четыре уровня
     * вверх — как в текущей вёрстке.
     *
     * @returns {boolean} true, если блок найден и скрыт
     */
    function hideMailRuSideAds() {
        if (mailRuSideAdsBlock && mailRuSideAdsBlock.isConnected &&
            mailRuSideAdsBlock.style.display === "none") {
            return true;
        }
        mailRuSideAdsBlock = null;

        const button = /** @type {HTMLElement|null} */ (document.querySelector(
            '[data-promo-id="right-column-noads"]'
        ));
        if (!button) return false;

        /** @type {HTMLElement|null} */
        let block = button.parentElement;
        while (block && block !== document.body) {
            if (block.querySelector(':scope > [style*="width"]')) break;
            block = block.parentElement;
        }

        if (!block || block === document.body) {
            block = button;
            for (let i = 0; i < 4 && block; i++) {
                block = block.parentElement;
            }
        }

        if (!block || block === document.body ||
            block === document.documentElement) {
            return false;
        }

        block.style.setProperty("display", "none", "important");
        mailRuSideAdsBlock = block;
        return true;
    }

    /**
     * Следит за перерисовкой колонки и повторно скрывает её.
     * rAF-задержка не даёт наблюдателю срабатывать на каждую мутацию.
     */
    function watchMailRuSideAds() {
        let scheduled = false;

        const observer = new MutationObserver(() => {
            if (scheduled) return;
            scheduled = true;
            requestAnimationFrame(() => {
                scheduled = false;
                hideMailRuSideAds();
            });
        });

        observer.observe(document.documentElement || document, {
            childList: true,
            subtree: true
        });
    }
})();
