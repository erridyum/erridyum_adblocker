/* ============================================================
   Глобальный state content script.

   ⚠️ Загружается ПЕРВЫМ (см. порядок в manifest.json).
   Все остальные content-файлы используют этот объект.

   Поля:
   - currentSelectors — актуальные domain-specific селекторы
   - currentUrl       — URL, для которого актуальны селекторы
   ============================================================ */

/* exported state */

/**
 * Общий объект content-скриптов: селекторы и URL, для которого они получены.
 * Обновляется в inject-css.js при загрузке и при смене URL в SPA.
 *
 * @type {{ currentSelectors: string[], currentUrl: string }}
 */
const state = {
    currentSelectors: [],
    currentUrl: "",
};