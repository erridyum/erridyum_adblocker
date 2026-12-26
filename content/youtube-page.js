/* ============================================================
   Патч страницы YouTube (MAIN-мир, document_start).

   Регистрируется динамически из background/lib/youtube-ads.js через
   chrome.scripting.registerContentScripts с world: "MAIN". В манифест
   не входит: MAIN-мир нужен, чтобы перехватить разбор ответа плеера
   до того, как YouTube прочитает рекламные вставки.

   Что делает (удаляются adPlacements, playerAds, adSlots,
   adBreakHeartbeatParams):
   - Response.prototype.text/body/json — только у URL /youtubei/v1/player
     и /youtubei/v1/get_watch;
   - XMLHttpRequest: геттеры responseText и response — только у тех же URL,
     включая responseType "json";
   - ytInitialPlayerResponse — первый ответ плеера приходит инлайном.

   Ответ SPA-перехода приходит с /youtubei/v1/get_watch массивом, где
   плеер лежит в [i].playerResponse, поэтому чистим и вложенные обёртки.

   JSON.parse не перехватываем: YouTube подсовывает через
   data:application/json;base64 ловушки, в том числе с полной формой
   ответа плеера. Глобальный JSON.parse резал их и палил патч, поэтому
   чистим только сетевые ответы с известным URL и форму ответа плеера.

   Только вырезание рекламы из JSON. Авто-скип YouTube отключён:
   если патч что-то не поймал, реклама играет как обычно, с паузой
   и без оверлея «Пропуск рекламы…».
   ============================================================ */

(function patchYoutubePage() {
    const w = /** @type {any} */ (window);
    if (w.__erridyumYtAdsPatched) return;
    w.__erridyumYtAdsPatched = true;
    const startedAt = performance.now();
    const hadInitial = Boolean(w.ytInitialPlayerResponse);

    /** Поля плеера, в которых лежат рекламные вставки. */
    const AD_KEYS = ["adPlacements", "playerAds", "adSlots", "adBreakHeartbeatParams"];

    /** Части URL, ответы которых являются ответом плеера. */
    const PLAYER_URL_PARTS = ["/youtubei/v1/player", "/youtubei/v1/get_watch"];

    /** Нативный JSON.parse: нужен для разбора текста ответа. */
    const nativeParse = JSON.parse;

    /** Нативные конструкторы для обёртки потока Response.body. */
    const NativeReadableStream = w.ReadableStream;
    const NativeTextDecoder = w.TextDecoder;
    const NativeTextEncoder = w.TextEncoder;

    /**
     * Удаляет рекламные поля у объекта плеера.
     *
     * @param {any} value - разобранный ответ или другой объект
     * @returns {any} тот же объект без рекламных полей
     */
    function stripAds(value) {
        if (!value || typeof value !== "object") return value;
        for (const key of AD_KEYS) {
            if (Object.prototype.hasOwnProperty.call(value, key)) {
                delete value[key];
            }
        }
        return value;
    }

    /**
     * Возвращает список рекламных полей, которые есть в объекте.
     *
     * @param {any} value - проверяемый объект
     * @returns {string[]} найденные поля
     */
    function adKeysOf(value) {
        if (!value || typeof value !== "object") return [];
        return AD_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(value, key));
    }

    /**
     * Похож ли объект на ответ плеера: есть responseContext и другие поля
     * плеера. Нужно, чтобы не резать чужие данные внутри сетевого ответа.
     *
     * @param {any} value - разобранный JSON
     * @returns {boolean}
     */
    function isPlayerResponse(value) {
        if (!value || typeof value !== "object") return false;
        return Object.prototype.hasOwnProperty.call(value, "responseContext") ||
            Object.prototype.hasOwnProperty.call(value, "playabilityStatus") ||
            Object.prototype.hasOwnProperty.call(value, "streamingData") ||
            Object.prototype.hasOwnProperty.call(value, "videoDetails");
    }

    /**
     * Удаляет рекламные поля из ответа плеера и его обёрток.
     * В get_watch ответ — массив, а плеер лежит в [i].playerResponse.
     * Чистим только объекты формы ответа плеера; чужие данные не трогаем.
     *
     * @param {any} value - разобранный JSON
     * @param {string} prefix - путь для лога
     * @param {number} depth - ограничение рекурсии
     * @returns {string[]} удалённые поля с путями
     */
    function prunePlayerAds(value, prefix, depth) {
        if (!value || typeof value !== "object" || depth > 3) return [];
        if (Array.isArray(value)) {
            const removed = [];
            for (const item of value) {
                removed.push(...prunePlayerAds(item, prefix + "[]", depth + 1));
            }
            return removed;
        }
        const removed = [];
        if (isPlayerResponse(value)) {
            for (const key of adKeysOf(value)) {
                delete value[key];
                removed.push(prefix + key);
            }
        }
        if (value.playerResponse && typeof value.playerResponse === "object") {
            removed.push(...prunePlayerAds(
                value.playerResponse,
                (prefix ? prefix + "." : "") + "playerResponse.",
                depth + 1
            ));
        }
        return removed;
    }

    /**
     * Проверяет, что запрос идёт к ответу плеера.
     *
     * @param {string} url - URL запроса
     * @returns {boolean}
     */
    function isPlayerUrl(url) {
        return typeof url === "string" &&
            PLAYER_URL_PARTS.some((part) => url.indexOf(part) !== -1);
    }

    /**
     * Чистит JSON-строку, если это ответ плеера с рекламными полями.
     *
     * @param {string} text - сырой текст ответа
     * @param {string} [source] - откуда пришёл текст, для лога
     * @param {string} [label] - имя хука для лога
     * @returns {string} очищенный текст или исходный
     */
    function sanitizeJsonText(text, source, label) {
        if (typeof text !== "string") return text;
        if (text.indexOf("adPlacements") === -1 &&
            text.indexOf("playerAds") === -1 &&
            text.indexOf("adSlots") === -1 &&
            text.indexOf("adBreakHeartbeatParams") === -1) {
            return text;
        }
        try {
            const parsed = nativeParse(text);
            const removed = prunePlayerAds(parsed, "", 0);
            if (removed.length === 0) return text;
            console.log("[erridyum_adblocker] yt strip " + (label || "JSON text") +
                (source ? " (" + source + ")" : "") + ":", removed.join(","));
            return JSON.stringify(parsed);
        } catch (e) {
            return text;
        }
    }

    /**
     * Оборачивает поток ответа: копит байты, чистит JSON и отдаёт результат.
     * Нужно для get_watch, который читается через Response.body.
     *
     * @param {ReadableStream<Uint8Array>} nativeBody - исходный поток
     * @param {string} source - URL ответа для лога
     * @returns {ReadableStream<Uint8Array>} очищенный поток
     */
    function createSanitizedBodyStream(nativeBody, source) {
        /** @type {ReadableStreamDefaultReader<Uint8Array> | null} */
        let reader = null;
        /** @type {Uint8Array[]} */
        const chunks = [];
        let cancelled = false;
        const decoder = new NativeTextDecoder();
        const encoder = new NativeTextEncoder();
        return new NativeReadableStream({
            async pull(controller) {
                if (!reader) reader = nativeBody.getReader();
                try {
                    while (true) {
                        const { done, value } = await reader.read();
                        if (cancelled) return;
                        if (done) break;
                        chunks.push(value);
                    }
                    let text = "";
                    for (const chunk of chunks) {
                        text += decoder.decode(chunk, { stream: true });
                    }
                    text += decoder.decode();
                    const clean = sanitizeJsonText(text, source, "response.body");
                    if (clean === text) {
                        for (const chunk of chunks) controller.enqueue(chunk);
                    } else {
                        controller.enqueue(encoder.encode(clean));
                    }
                    controller.close();
                } catch (e) {
                    controller.error(e);
                }
            },
            cancel(reason) {
                cancelled = true;
                if (reader) return reader.cancel(reason);
            }
        });
    }

    // Сам Response не пересобираем: у нового Response пустой url и
    // потерянные заголовки, из-за этого плеер падал с ошибкой
    // «An error occurred. Please try again later». Меняем только
    // разобранный JSON/текст и поток, транспорт остаётся нетронутым.
    const responseProto = w.Response && w.Response.prototype;
    if (responseProto) {
        if (typeof responseProto.text === "function") {
            const originalText = responseProto.text;
            responseProto.text = async function () {
                const text = await originalText.call(this);
                if (!isPlayerUrl(this.url)) return text;
                return sanitizeJsonText(text, this.url, "response.text");
            };
        }

        const bodyStreams = new WeakMap();
        const bodyDesc = Object.getOwnPropertyDescriptor(responseProto, "body");
        if (bodyDesc && typeof bodyDesc.get === "function") {
            Object.defineProperty(responseProto, "body", {
                configurable: true,
                enumerable: bodyDesc.enumerable,
                get() {
                    const nativeBody = bodyDesc.get.call(this);
                    if (!nativeBody || !isPlayerUrl(this.url)) return nativeBody;
                    let stream = bodyStreams.get(this);
                    if (!stream) {
                        stream = createSanitizedBodyStream(nativeBody, this.url);
                        bodyStreams.set(this, stream);
                    }
                    return stream;
                }
            });
        }

        if (typeof responseProto.json === "function") {
            const originalJson = responseProto.json;
            responseProto.json = async function () {
                const data = await originalJson.call(this);
                if (isPlayerUrl(this.url)) {
                    const removed = prunePlayerAds(data, "", 0);
                    if (removed.length > 0) {
                        console.log("[erridyum_adblocker] yt strip Response.json (" +
                            this.url + "):", removed.join(","));
                    }
                }
                return data;
            };
        }

        // clone() пересоздаёт body исходного Response (tee). Сбрасываем
        // закэшированный поток, иначе после clone старый обёрнутый поток
        // ссылается на уже переданный в tee поток и чтение падает.
        if (typeof responseProto.clone === "function") {
            const originalClone = responseProto.clone;
            responseProto.clone = function () {
                const cloned = originalClone.call(this);
                if (isPlayerUrl(this.url)) {
                    bodyStreams.delete(this);
                }
                return cloned;
            };
        }
    }

    // XHR: у браузера свои геттеры, поэтому аккуратно оборачиваем их.
    // Сами байты ответа не меняются, подмена только на чтении.
    const xhrProto = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
    if (xhrProto) {
        const xhrUrls = new WeakMap();
        const textCache = new WeakMap();

        const originalOpen = xhrProto.open;
        xhrProto.open = function (method, url) {
            xhrUrls.set(this, typeof url === "string" ? url : String(url));
            return originalOpen.apply(this, arguments);
        };

        const textDesc = Object.getOwnPropertyDescriptor(xhrProto, "responseText");
        if (textDesc && typeof textDesc.get === "function") {
            Object.defineProperty(xhrProto, "responseText", {
                configurable: true,
                enumerable: textDesc.enumerable,
                get() {
                    const text = textDesc.get.call(this);
                    if (this.readyState !== 4 || typeof text !== "string") return text;
                    if (!isPlayerUrl(xhrUrls.get(this) || "")) return text;

                    const cached = textCache.get(this);
                    if (cached && cached.raw === text) return cached.clean;

                    const clean = sanitizeJsonText(
                        text,
                        xhrUrls.get(this) || "",
                        "xhr.responseText"
                    );
                    textCache.set(this, { raw: text, clean });
                    return clean;
                }
            });
        }

        const responseDesc = Object.getOwnPropertyDescriptor(xhrProto, "response");
        if (responseDesc && typeof responseDesc.get === "function") {
            Object.defineProperty(xhrProto, "response", {
                configurable: true,
                enumerable: responseDesc.enumerable,
                get() {
                    const value = responseDesc.get.call(this);
                    if (this.readyState !== 4 || !value) return value;
                    if (!isPlayerUrl(xhrUrls.get(this) || "")) return value;
                    if (typeof value === "string") {
                        return sanitizeJsonText(
                            value,
                            xhrUrls.get(this) || "",
                            "xhr.response"
                        );
                    }
                    if (typeof value === "object" &&
                        !(value instanceof ArrayBuffer) &&
                        (typeof Blob === "undefined" || !(value instanceof Blob))) {
                        const removed = prunePlayerAds(value, "", 0);
                        if (removed.length > 0) {
                            console.log("[erridyum_adblocker] yt strip xhr.response (" +
                                (xhrUrls.get(this) || "") + "):", removed.join(","));
                        }
                        return value;
                    }
                    return value;
                }
            });
        }
    }

    // Первый ответ плеера на watch-странице приходит в инлайновом
    // скрипте: var ytInitialPlayerResponse = {...}. Сеттер снимает
    // рекламу в момент присваивания, до того как плеер её прочитает.
    let initialResponse = w.ytInitialPlayerResponse;
    if (initialResponse) {
        const keys = adKeysOf(initialResponse);
        if (keys.length > 0) {
            console.log("[erridyum_adblocker] yt strip initial (existing):", keys.join(","));
        }
        initialResponse = stripAds(initialResponse);
    }
    try {
        Object.defineProperty(w, "ytInitialPlayerResponse", {
            configurable: true,
            enumerable: true,
            get() {
                return initialResponse;
            },
            set(value) {
                const keys = adKeysOf(value);
                if (keys.length > 0) {
                    console.log("[erridyum_adblocker] yt strip initial setter:", keys.join(","));
                }
                initialResponse = stripAds(value);
            }
        });
    } catch (e) {
        // Свойство уже не переопределить — остаются хуки Response и XHR.
    }

    w.__erridyumYtAdsPatchInfo = {
        at: Math.round(startedAt),
        readyState: document.readyState,
        hadInitial
    };
    console.log("[erridyum_adblocker] yt patch installed:", w.__erridyumYtAdsPatchInfo);
})();
