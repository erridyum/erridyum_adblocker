/* ============================================================
   Сессии пикера по вкладкам.

   Пикер запускается во всех фреймах вкладки и должен остановиться
   во всех сразу после выбора элемента или Escape. Активная сессия
   хранится в chrome.storage.session: service worker засыпает, а
   состояние в переменных держать нельзя.

   Ключ: pickerSession:<tabId> → sessionId.
   ============================================================ */

import { MSG } from "../../shared/messages.js";

/** Префикс ключа активной сессии пикера в chrome.storage.session. */
const PICKER_SESSION_KEY_PREFIX = "pickerSession:";

/**
 * Ключ storage для вкладки.
 *
 * @param {number} tabId - id вкладки
 * @returns {string}
 */
function pickerSessionKey(tabId) {
    return `${PICKER_SESSION_KEY_PREFIX}${tabId}`;
}

/**
 * Возвращает активную сессию пикера вкладки.
 *
 * @param {number} tabId - id вкладки
 * @returns {Promise<string|null>} id сессии или null
 */
export async function getPickerSession(tabId) {
    if (!Number.isInteger(tabId)) return null;

    const key = pickerSessionKey(tabId);
    const data = await chrome.storage.session.get(key);
    const value = data[key];
    return typeof value === "string" && value ? value : null;
}

/**
 * Запускает пикер во всех фреймах вкладки. Для уже активной сессии
 * повторяется тот же sessionId: фреймы, где пикер уже включён,
 * повторный запуск игнорируют.
 *
 * Если отправить сообщение некому, сессия удаляется, а ошибка
 * возвращается popup.
 *
 * @param {number} tabId - id вкладки
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
export async function startPickerSession(tabId) {
    if (!Number.isInteger(tabId)) {
        return { ok: false, error: "Invalid tab" };
    }

    const key = pickerSessionKey(tabId);
    let sessionId = await getPickerSession(tabId);
    if (!sessionId) {
        sessionId = crypto.randomUUID();
        await chrome.storage.session.set({ [key]: sessionId });
    }

    try {
        await chrome.tabs.sendMessage(tabId, {
            type: MSG.SW_START_PICKER,
            sessionId
        });
    } catch (e) {
        await chrome.storage.session.remove(key);
        return {
            ok: false,
            error: e instanceof Error ? e.message : String(e)
        };
    }

    return { ok: true };
}

/**
 * Останавливает пикер во всех фреймах вкладки и очищает сессию.
 * Если передан sessionId, останавливается только совпадающая
 * сессия: повторное или устаревшее сообщение ничего не делает.
 *
 * @param {number} tabId - id вкладки
 * @param {string} [sessionId] - id сессии, которую нужно остановить
 * @returns {Promise<boolean>} true, если сессия была остановлена
 */
export async function stopPickerSession(tabId, sessionId) {
    if (!Number.isInteger(tabId)) return false;

    const current = await getPickerSession(tabId);
    if (!current) return false;
    if (sessionId && sessionId !== current) return false;

    await chrome.storage.session.remove(pickerSessionKey(tabId));

    try {
        await chrome.tabs.sendMessage(tabId, {
            type: MSG.SW_STOP_PICKER,
            sessionId: current
        });
    } catch (e) {
        // Вкладка уже закрыта или во фреймах нет content scripts.
    }

    return true;
}
