/* ============================================================
   Типы сообщений между частями расширения.

   Формат: "<откуда>→<куда>:<действие>"

   Используемые направления:
   - popup→sw  — от popup к service worker
   - sw→cs     — от service worker к content script всех фреймов
   - cs→sw     — от content script к service worker
   ============================================================ */

/**
 * Направления сообщений: «откуда→куда».
 */
export const DIR = {
    POPUP_TO_SW: "popup→sw",
    SW_TO_CS:    "sw→cs",
    CS_TO_SW:    "cs→sw",
};

/**
 * Типы сообщений. Формат строки: "<направление>:<действие>".
 * Строки дублируются в content/lib/inject-css.js и content/lib/picker.js:
 * content scripts не поддерживают ESM, поэтому литералы заданы там руками.
 * При изменении обновить здесь и в этих файлах.
 */
export const MSG = {
    // content script → service worker
    CS_GET_DOMAIN_SELECTORS: `${DIR.CS_TO_SW}:getDomainSelectors`,
    CS_GET_DOMAIN_EXCLUDE:   `${DIR.CS_TO_SW}:getDomainExclude`,
    CS_GET_PICKER_STATE:     `${DIR.CS_TO_SW}:getPickerState`,
    CS_PICKER_STOPPED:       `${DIR.CS_TO_SW}:pickerStopped`,
    CS_PICKER_HOVER:         `${DIR.CS_TO_SW}:pickerHover`,

    // popup → service worker
    POPUP_START_PICKER:      `${DIR.POPUP_TO_SW}:startPicker`,
    POPUP_GET_STATE:         `${DIR.POPUP_TO_SW}:getState`,
    POPUP_SET_ENABLED:       `${DIR.POPUP_TO_SW}:setEnabled`,
    POPUP_WHITELIST_ADD:     `${DIR.POPUP_TO_SW}:whitelistAdd`,
    POPUP_WHITELIST_REMOVE:  `${DIR.POPUP_TO_SW}:whitelistRemove`,

    // service worker → content script всех фреймов
    SW_START_PICKER:         `${DIR.SW_TO_CS}:startPicker`,
    SW_STOP_PICKER:          `${DIR.SW_TO_CS}:stopPicker`,
    SW_PICKER_HOVER:         `${DIR.SW_TO_CS}:pickerHover`,
};

/**
 * Все известные типы сообщений — для проверки через Set.
 *
 * @type {Set<string>}
 */
const ALL_TYPES = new Set(Object.values(MSG));

/**
 * Проверяет, что тип сообщения входит в MSG.
 *
 * @param {string} type — message.type из chrome.runtime
 * @returns {boolean}
 */
export function isValidMessageType(type) {
    return ALL_TYPES.has(type);
}