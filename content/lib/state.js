/* ============================================================
   Глобальный state content script.

   ⚠️ Загружается ПЕРВЫМ (см. порядок в manifest.json).
   Все остальные content-файлы используют этот объект.

   Поля:
   - currentSelectors — актуальные domain-specific селекторы
   - currentUrl       — URL, для которого актуальны селекторы
   ============================================================ */

/* exported state */

const state = {
    currentSelectors: [],
    currentUrl: "",
};