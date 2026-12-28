/* ============================================================
   Обработчик сообщений от popup и content script.

   Что делает:
   - принимает сообщения с типом из shared/messages.js
   - выполняет соответствующее действие
   - отвечает отправителю

   Сообщения:
   - cs→sw:getDomainSelectors  ← content script просит селекторы
   - cs→sw:getDomainExclude    ← content script просит исключения (#@#)
   - cs→sw:getPickerState      ← фрейм спрашивает активную сессию пикера
   - cs→sw:pickerStopped       ← фрейм закончил выбор элемента
   - cs→sw:pickerHover         ← курсор перешёл в другой фрейм
   - popup→sw:startPicker      ← popup просит запустить пикер во всех фреймах
   - popup→sw:getState          ← popup просит состояние
   - popup→sw:setEnabled        ← popup переключает вкл/выкл
   - popup→sw:whitelistAdd      ← popup добавляет сайт в белый список
   - popup→sw:whitelistRemove   ← popup удаляет сайт

   ВАЖНО:
   - НЕ вызываем syncDnrState() здесь — его дёрнет
     chrome.storage.onChanged (см. service_worker.js).
     Иначе будет race condition и ошибка "Rule with id N
     does not have a unique ID".
   ============================================================ */

import { MSG, isValidMessageType } from "../../shared/messages.js";
import {
    getEnabled, setEnabled,
    getWhitelist, addToWhitelist, removeFromWhitelist,
    isWhitelisted
} from "../../shared/storage.js";
import { extractHostname } from "../../shared/utils.js";
import {
    loadCosmeticMap,
    loadCosmeticExclude,
    findSelectorsForDomain
} from "./cosmetic-map.js";
import {
    getPickerSession,
    startPickerSession,
    stopPickerSession
} from "./picker-session.js";

/**
 * Сообщение от popup или content script.
 *
 * @typedef {Object} RuntimeMessage
 * @property {string} type — тип из shared/messages.js
 * @property {string} [url] - адрес страницы
 * @property {boolean} [value] - новое состояние для setEnabled
 * @property {string} [domain] - домен для белого списка
 * @property {number} [tabId] - id вкладки для запуска пикера
 * @property {string} [sessionId] - id сессии пикера
 * @property {string} [frameToken] - токен фрейма для hover-сообщений
 */

/**
 * Сообщение, в котором URL страницы обязателен.
 *
 * @typedef {Object} UrlMessage
 * @property {string} type — тип из shared/messages.js
 * @property {string} url — адрес страницы
 */

/**
 * Функция ответа отправителю сообщения.
 *
 * @typedef {(response?: unknown) => void} SendResponse
 */

/**
 * Регистрирует обработчик onMessage.
 * Вызывается один раз при старте service worker.
 *
 * @returns {void}
 */
export function registerMessageHandler() {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        if (!msg || !isValidMessageType(msg.type)) {
            console.warn("[erridyum_adblocker] unknown message:", msg);
            return;
        }

        (async () => {
            try {
                switch (msg.type) {
                    case MSG.CS_GET_DOMAIN_SELECTORS:
                        await handleGetDomainSelectors(msg, sendResponse);
                        return;

                    case MSG.CS_GET_DOMAIN_EXCLUDE:
                        await handleGetDomainExclude(msg, sendResponse);
                        return;

                    case MSG.CS_GET_PICKER_STATE:
                        await handleGetPickerState(sender, sendResponse);
                        return;

                    case MSG.CS_PICKER_STOPPED:
                        await handlePickerStopped(msg, sender, sendResponse);
                        return;

                    case MSG.CS_PICKER_HOVER:
                        await handlePickerHover(msg, sender, sendResponse);
                        return;

                    case MSG.POPUP_START_PICKER:
                        await handleStartPicker(msg, sendResponse);
                        return;

                    case MSG.POPUP_GET_STATE:
                        await handleGetState(msg, sendResponse);
                        return;

                    case MSG.POPUP_SET_ENABLED:
                        await handleSetEnabled(msg, sendResponse);
                        return;

                    case MSG.POPUP_WHITELIST_ADD:
                        await handleWhitelistAdd(msg, sendResponse);
                        return;

                    case MSG.POPUP_WHITELIST_REMOVE:
                        await handleWhitelistRemove(msg, sendResponse);
                        return;

                    default:
                        sendResponse(null);
                }
            } catch (e) {
                console.error("[erridyum_adblocker] message handler failed:", e);
                sendResponse(null);
            }
        })();

        return true;
    });
}

// ------------------------------------------------------------
// Обработчики конкретных сообщений
// ------------------------------------------------------------

/**
 * cs→sw:getDomainSelectors — отдаёт CSS-селекторы для домена из URL.
 * Пустой список, если расширение выключено, сайт в белом списке
 * или хост не удалось разобрать.
 *
 * @param {UrlMessage} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleGetDomainSelectors(msg, sendResponse) {
    const enabled = await getEnabled();
    if (!enabled) { sendResponse({ selectors: [] }); return; }

    const whitelisted = await isWhitelisted(msg.url);
    if (whitelisted) { sendResponse({ selectors: [] }); return; }

    const map = await loadCosmeticMap();
    const hostname = extractHostname(msg.url);
    if (!hostname) { sendResponse({ selectors: [] }); return; }

    const selectors = findSelectorsForDomain(map, hostname);
    sendResponse({ selectors });
}

/**
 * cs→sw:getDomainExclude — отдаёт исключения косметики (#@#) для домена.
 * Пустой список, если расширение выключено, сайт в белом списке
 * или хост не удалось разобрать.
 *
 * @param {UrlMessage} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleGetDomainExclude(msg, sendResponse) {
    const enabled = await getEnabled();
    if (!enabled) { sendResponse({ exclude: [] }); return; }

    const whitelisted = await isWhitelisted(msg.url);
    if (whitelisted) { sendResponse({ exclude: [] }); return; }

    const map = await loadCosmeticExclude();
    const hostname = extractHostname(msg.url);
    if (!hostname) { sendResponse({ exclude: [] }); return; }

    const exclude = findSelectorsForDomain(map, hostname);
    sendResponse({ exclude });
}

/**
 * cs→sw:getPickerState — сообщает фрейму активную сессию пикера его
 * вкладки. Нужен фреймам, которые загрузились после запуска пикера:
 * после выбора в другом фрейме сессия уже очищена, и поздний запуск
 * не включает пикер.
 *
 * @param {chrome.runtime.MessageSender} sender
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleGetPickerState(sender, sendResponse) {
    const tabId = sender.tab && typeof sender.tab.id === "number"
        ? sender.tab.id
        : -1;
    const sessionId = await getPickerSession(tabId);
    sendResponse({ sessionId });
}

/**
 * cs→sw:pickerStopped — фрейм завершил сессию пикера (выбор элемента
 * или Escape). Останавливает оставшиеся фреймы и очищает сессию.
 * Повторное сообщение для уже закрытой сессии игнорируется.
 *
 * @param {RuntimeMessage} msg
 * @param {chrome.runtime.MessageSender} sender
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handlePickerStopped(msg, sender, sendResponse) {
    const tabId = sender.tab && typeof sender.tab.id === "number"
        ? sender.tab.id
        : -1;
    const sessionId = typeof msg.sessionId === "string" ? msg.sessionId : "";
    const stopped = await stopPickerSession(tabId, sessionId);
    sendResponse({ ok: true, stopped });
}

/**
 * cs→sw:pickerHover — курсор вошёл в этот фрейм. Рассылает остальным
 * фреймам команду спрятать их подсветку, чтобы рамка не замирала
 * на элементе, из которого курсор уже ушёл. Отправитель узнаёт своё
 * сообщение по frameToken и игнорирует его.
 *
 * @param {RuntimeMessage} msg
 * @param {chrome.runtime.MessageSender} sender
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handlePickerHover(msg, sender, sendResponse) {
    const tabId = sender.tab && typeof sender.tab.id === "number"
        ? sender.tab.id
        : -1;
    const sessionId = typeof msg.sessionId === "string" ? msg.sessionId : "";
    if (!sessionId) { sendResponse(null); return; }

    const current = await getPickerSession(tabId);
    if (current !== sessionId) { sendResponse(null); return; }

    try {
        await chrome.tabs.sendMessage(tabId, {
            type: MSG.SW_PICKER_HOVER,
            sessionId,
            frameToken: typeof msg.frameToken === "string" ? msg.frameToken : ""
        });
    } catch (e) {
        // Фреймов-получателей уже нет — сессия всё равно остаётся активной.
    }
    sendResponse({ ok: true });
}

/**
 * popup→sw:startPicker — запускает пикер во всех фреймах вкладки.
 * Сессия хранится в chrome.storage.session; при ошибке отправки
 * возвращается ok:false и текст ошибки для popup.
 *
 * @param {RuntimeMessage} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleStartPicker(msg, sendResponse) {
    const tabId = typeof msg.tabId === "number" ? msg.tabId : -1;
    sendResponse(await startPickerSession(tabId));
}

/**
 * popup→sw:getState — состояние расширения и домен текущей вкладки.
 * currentDomain равен null, если URL не передан.
 *
 * @param {RuntimeMessage} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleGetState(msg, sendResponse) {
    const enabled = await getEnabled();
    const whitelist = await getWhitelist();
    let currentDomain = null;
    if (msg.url) currentDomain = extractHostname(msg.url);
    sendResponse({ enabled, whitelist, currentDomain });
}

/**
 * popup→sw:setEnabled — сохраняет новое состояние блокировки.
 * DNR пересоберётся сам через chrome.storage.onChanged.
 *
 * @param {{ value: boolean }} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleSetEnabled(msg, sendResponse) {
    await setEnabled(msg.value);
    sendResponse({ ok: true });
}

/**
 * popup→sw:whitelistAdd — добавляет домен в белый список
 * и возвращает обновлённый список.
 *
 * @param {{ domain: string }} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleWhitelistAdd(msg, sendResponse) {
    const list = await addToWhitelist(msg.domain);
    sendResponse({ ok: true, whitelist: list });
}

/**
 * popup→sw:whitelistRemove — убирает домен из белого списка
 * и возвращает обновлённый список.
 *
 * @param {{ domain: string }} msg
 * @param {SendResponse} sendResponse
 * @returns {Promise<void>}
 */
async function handleWhitelistRemove(msg, sendResponse) {
    const list = await removeFromWhitelist(msg.domain);
    sendResponse({ ok: true, whitelist: list });
}