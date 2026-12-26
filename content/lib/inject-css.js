/* ============================================================
   Запрос domain-specific селекторов у service worker
   и вставка их в <style> на странице.

   Что делает:
   - отправляет SW сообщение cs→sw:getDomainSelectors
     с текущим URL
   - получает массив CSS-селекторов
   - вставляет <style id="erridyum-domain-cosmetic"> в <head>
   - отправляет SW сообщение cs→sw:getDomainExclude
   - получает массив исключений (#@#)
   - вставляет <style id="erridyum-domain-exclude"> с display: revert
     (перекрывает скрытие из первого стиля и из общего cosmetic.css)

   Экспортирует в глобальный контекст:
   - fetchSelectors(url)     — запрос селекторов у SW
   - refreshSelectors(url)   — fetch + apply + сохранить в state

   Зависимости (из других content-файлов):
   - state              — глобальный объект состояния
                        (см. domain-cosmetic.js)

   ⚠️ Content scripts не поддерживают ESM. Все функции
   просто определяются в глобальном контексте, чтобы были
   доступны другим файлам из manifest.json.
   ============================================================ */

/** id <style> с domain-specific селекторами. */
const STYLE_ID = "erridyum-domain-cosmetic";

/** id <style> с исключениями #@# (display: revert). */
const EXCLUDE_STYLE_ID = "erridyum-domain-exclude";

// ⚠️ Типы сообщений дублируют shared/messages.js → MSG.CS_GET_DOMAIN_SELECTORS
// и MSG.CS_GET_DOMAIN_EXCLUDE. Content scripts не поддерживают ESM,
// поэтому import невозможен. При изменении типа — обновить здесь И в shared/messages.js.
const MSG_GET_SELECTORS = "cs→sw:getDomainSelectors";
const MSG_GET_EXCLUDE = "cs→sw:getDomainExclude";

/**
 * Запрашивает селекторы у service worker.
 *
 * @param {string} url - текущий URL страницы
 * @returns {Promise<string[]|null>} массив селекторов или null при ошибке
 */
async function fetchSelectors(url) {
    try {
        const response = await chrome.runtime.sendMessage({
            type: MSG_GET_SELECTORS,
            url
        });
        if (!response || !Array.isArray(response.selectors)) return null;
        return response.selectors;
    } catch (e) {
        console.error("[erridyum_adblocker] fetchSelectors failed:", e);
        return null;
    }
}

/**
 * Запрашивает исключения (#@#) у service worker.
 *
 * @param {string} url - текущий URL страницы
 * @returns {Promise<string[]|null>} массив селекторов-исключений или null при ошибке
 */
async function fetchExclude(url) {
    try {
        const response = await chrome.runtime.sendMessage({
            type: MSG_GET_EXCLUDE,
            url
        });
        if (!response || !Array.isArray(response.exclude)) return null;
        return response.exclude;
    } catch (e) {
        console.error("[erridyum_adblocker] fetchExclude failed:", e);
        return null;
    }
}

/**
 * Вставляет или обновляет <style> с правилами.
 * Предыдущий <style> с тем же id удаляется.
 *
 * @param {string} id - id элемента style
 * @param {string[]} selectors - селекторы
 * @param {string} declaration - объявление внутри правила
 */
function applyStyleSheet(id, selectors, declaration) {
    const existing = document.getElementById(id);
    if (existing) existing.remove();

    if (!selectors || selectors.length === 0) return;

    const style = document.createElement("style");
    style.id = id;
    style.textContent = selectors
        .map((sel) => `${sel} { ${declaration} }`)
        .join("\n");

    const target = document.head || document.documentElement;
    if (target) target.appendChild(style);
}

/** Таймер повторного запроса селекторов после ошибки service worker. */
let refreshRetryTimer = null;

/**
 * Планирует повторный refreshSelectors через секунду.
 * Повтор не дублируется, пока таймер уже запущен.
 *
 * @returns {void}
 */
function scheduleRefreshRetry() {
    if (refreshRetryTimer) return;
    refreshRetryTimer = setTimeout(() => {
        refreshRetryTimer = null;
        void refreshSelectors(window.location.href);
    }, 1000);
}

/**
 * Обновляет селекторы и исключения для нового URL, если он изменился.
 *
 * URL помечается обработанным только после успешного ответа service
 * worker. Если запрос упал, state.currentUrl не меняется и через
 * секунду выполняется повторная попытка: иначе страница осталась бы
 * без селекторов до следующей навигации.
 *
 * @param {string} url - адрес страницы
 * @returns {Promise<void>}
 */
async function refreshSelectors(url) {
    if (url === state.currentUrl) return;

    const [selectors, exclude] = await Promise.all([
        fetchSelectors(url),
        fetchExclude(url)
    ]);

    if (selectors === null || exclude === null) {
        console.warn("[erridyum_adblocker] selector request failed, retry in 1s:", url);
        scheduleRefreshRetry();
        return;
    }

    // URL изменился (SPA-переход): снимаем скрытия, которые больше
    // не подтверждаются текстом. ad-markers.js подключён в манифесте
    // позже, поэтому проверяем наличие функции.
    if (typeof revalidateHidden === "function") {
        revalidateHidden();
    }

    state.currentUrl = url;
    state.currentSelectors = selectors;
    applyStyleSheet(STYLE_ID, selectors, "display: none !important;");
    applyStyleSheet(EXCLUDE_STYLE_ID, exclude, "display: revert !important;");

    if (selectors.length > 0) {
        console.log(`[erridyum_adblocker] refreshed for ${url}: ${selectors.length} selectors, ${exclude.length} excluded`);
    }
}