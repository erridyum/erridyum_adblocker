# Changelog

Все значимые изменения проекта erridyum_adblocker.

Формат основан на [Keep a Changelog](https://keepachangelog.com/ru/1.0.0/).
Версии следуют [Semantic Versioning](https://semver.org/lang/ru/).

## [1.5.0] — 2026-12-27

### Added

- **Пикер работает внутри iframe.** Пикер и применение `userBlockRules` вынесены в отдельный frame-слой (`content/lib/element-guards.js` + `content/lib/picker.js`, `all_frames: true`); основные content scripts (text-hiding, observer, авто-скип, domain-косметика) по-прежнему работают только в основном документе. Запуск идёт из popup через service worker во все фреймы, остановка после выбора или Escape — тоже через service worker; активная сессия хранится в `chrome.storage.session` (`background/lib/picker-session.js`). Фрейм, загрузившийся после выбора, сессию не подхватывает; загрузившийся во время выбора — подхватывает и останавливается вместе со всеми. Правило из iframe сохраняется под hostname этого iframe (например, `e.mail.ru`) и применяется в нём после перезагрузки. Guard-проверки плеера и структурных элементов вынесены в общий `element-guards.js` и работают в кадрах; text-hiding в кадры не попадает. Подсветка в остальных фреймах скрывается при переходе курсора в новый фрейм. Секундный таймер проверки hostname остался только в верхнем фрейме. Новые сообщения: `popup→sw:startPicker`, `sw→cs:startPicker|stopPicker|pickerHover`, `cs→sw:getPickerState|pickerStopped|pickerHover`; старое `popup→cs:startPicker` удалено. Разрешения и формат `userBlockRules` не менялись.

### Fixed

- **Mail.ru: правая рекламная колонка снова не скрывалась.** В вёрстке ширина колонки сменилась с 240px на 160px, а правила в `SITE_CSS` и `domain-cosmetic.js` были привязаны к `240px`. Теперь проверяется сам факт инлайновой ширины (`style="width: …"`), а не конкретное значение: селектор `:has(> [style*="width"])` и поиск `:scope > [style*="width"]` в content script. Правило по-прежнему host-scoped для mail.ru и работает в iframe.
- **Mail.ru: нативная карточка с подписью «Рекламное объявление» не скрывалась.** У этого слота нет `data-promo-id="right-column-noads"`, а разметка снова использует `sc-mokbna`, `sc-hvsfq5`, `sc-1v5ykgi` и `sc-11jeste`. В `SITE_CSS` возвращены host-scoped правила по этим классам (text-hiding по метке видит только основной документ, в подфреймах он не выполняется) и добавлено скрытие внешней обёртки слота с `height: 100px; position: absolute; width: 100%`, также привязанное к метке.

## [1.4.0] — 2026-12-26

### Added

- **Реклама YouTube без показа, включая переходы по сайту.** MAIN-world скрипт `content/youtube-page.js` регистрируется динамически из `background/lib/youtube-ads.js` (`chrome.scripting.registerContentScripts`, `world: "MAIN"`, `runAt: "document_start"`, все фреймы) для youtube.com и youtube-nocookie.com. Скрипт убирает `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams` из `ytInitialPlayerResponse` (setter), а также из `Response.prototype.text`/`body`/`json` и XHR `responseText`/`response` только для URL `/youtubei/v1/player` и `/youtubei/v1/get_watch`. Ответ SPA-перехода `get_watch` приходит массивом, плеер лежит в `[i].playerResponse`, поэтому чистятся и вложенные обёртки; `Response` не пересобирается, поток `body` буферизуется, `clone()` сбрасывает кэш потока. Глобальный `JSON.parse` не перехватывается: data:-ловушки YouTube, в том числе с полной формой ответа плеера, не трогаются. При `enabled: false` регистрация снимается, хосты из белого списка — в `excludeMatches`. Авто-скип YouTube отключён: если реклама не поймана, она идёт как обычно. Разрешения и `minimum_chrome_version` не менялись.

### Fixed

- **Яндекс: промо «Отключить рекламу».** Блок в правой колонке со ссылкой на `360.yandex.ru/premium-plans` скрывается host-scoped правилом по префиксу класса кнопки `DisableAdsButton`; структура `div > div > a` в `:has()` не даёт правилу подняться к обёрткам страницы.

### Changed

- **YouTube: авто-скип отключён.** Убраны ускорение 16x, оверлей «Пропуск рекламы…», observer на `ad-showing` и связанные хелперы в `content/lib/auto-skip.js`. Остались VK Video (клик по «Пропустить») и RuTube (клик + mute/ускорение). Если YouTube-патч не поймал рекламу, она играет как обычная, с паузой.

## [1.3.1] — 2026-12-10

### Fixed

- **Яндекс.Поиск: блок «Может заинтересовать».** Нативный блок РСЯ (`data-u8ogozq-name="adv_unisearch"`, `data-u8ogozq-subtype="rsya_organic"`) скрывается правилами в `content/cosmetic-manual.css`. Атрибуты разметки генерируются, поэтому в `SITE_CSS` добавлено запасное host-scoped правило `li:has(a[href*="/search/_sttc/"])` — по счётчику переходов рекламных ссылок.
- **Mail.ru: промо-уведомления.** Стек `mini-notify-stack` с карточкой DivKit и подписью «Реклама. ООО ВК…» скрывается по `id^="wsconf-"` и по картинке из `/static/octavius/`; сервисные уведомления без этих признаков остаются.
- **Разбитый лейбл «Реклама».** Латинские гомоглифы (`a`, `c`, `e`, `k`, `m`, `o`, `p`, `x`, `y`, `ĸ`) переводятся в кириллицу перед проверкой, а перемешанные буквы («aPeaлĸePĸлaмa») распознаются по набору: короткий текст из 3+ кусков, все буквы из «реклама». Для таких лейблов контейнер ищется по ближайшему предку с креативом (canvas/video/img ≥ 100×80) и текстом ≤ 600 символов, поэтому скрывается вся карточка, а не только заголовок.
- **README: шапка и структура.** Баннер снова открывается — путь `store-assets/banner.png`; в структуру добавлены `pages/`, `content/lib/picker.js` и `shared/user-rules.js`, пути иконок — `assets/icon-source*.png`.

### Changed

- **JSDoc у каждой функции.** Все 220 функций и переменные уровня модуля получили описания на русском с `@param`/`@returns`; для протокола сообщений добавлены `@typedef` `RuntimeMessage`, `UrlMessage`, `SendResponse`. Поведение не изменилось.
- **Документация.** Сверены счётчики строк и список сообщений (7 типов), обновлены раздел про `SITE_CSS` (Mail.ru, RuTube, выдача Яндекса) и таблица скриншотов CWS.
- **Описания для Chrome Web Store.** Во все 44 языка добавлены пикер, страница «Мои правила» и раскрытие локально хранимых правил скрытия элементов. Исходники — в `store-descriptions/source/`, тексты пересобраны в `store-descriptions/*.txt`.
- **Структура изображений.** Все изображения убраны из корня: исходники иконок и `social-preview.png` — в `assets/`, баннер и скриншоты Chrome Web Store — в `store-assets/`. `tools/build-icons.js` читает `assets/icon-source*.png`.

## [1.3.0] — 2026-12-04

### Added

- **Пикер: блокировка выбранного элемента.** В popup появилась секция «Мои правила»: кнопка «Заблокировать элемент» запускает режим выбора, клик по элементу сохраняет устойчивый селектор (`id` → классы без хешей CSS-модулей → путь с `:nth-of-type`) в `chrome.storage.local` по hostname и сразу скрывает его. Правила применяются отдельным `<style id="erridyum-user-rules">` с `display: none !important`, обновляются по `chrome.storage.onChanged` и перечитываются при смене hostname в SPA; лимит — 200 правил на домен. В popup — только ссылка «Мои правила» со счётчиком; список и управление вынесены на отдельную страницу. Там — группировка по домену, поиск, удаление одной строки, сброс домена и очистка всех правил; после удаления скрытие снимается сразу. Для каждого правила сохраняются `selector`, `label`, `text` и `createdAt`; старый формат (массив строк) читается как селектор и мигрирует при записи. Нельзя выбрать `html`, `body`, `main`, `header`, `footer`, `nav`, shadow-хосты, структурные элементы и контейнеры с плеером. В манифест добавлен `content/lib/picker.js`, в `eslint.config.js` — globals для guard-функций. Во все 44 словаря добавлены 7 ключей (`blockElement`, `pickerHint`, `myRules`, `resetRules`, `noRules`, `searchRules`, `clearAllRules`), теперь по 31 ключу на язык. Пункт 1 удалён из `PLAN.md`.
- **ESLint.** `eslint.config.js` (flat config, ESLint 10) и `npm run lint`. Правила: `no-undef`, `no-unused-vars`, `eqeqeq`, `no-var`, `prefer-const`. Content-скрипты — классические скрипты в общем контексте, поэтому чужие имена объявлены `globals` по файлам, а свои помечены `/* exported */`. По результатам первого прогона: `let marker` → `const` в `ad-markers.js`, точечное отключение `no-control-regex` для проверки ASCII в `tools/lib/utils.js`.
- **Проверка типов по JSDoc.** TypeScript 7 в devDependencies, `checkJs` включён: `jsconfig.json` для рантайма (background, content, popup, shared) и `tsconfig.tools.json` для `tools/` и генератора описаний, `types/content.d.ts` — дополнения типов. Команды `npm run typecheck` и `npm run check`. Первый прогон дал 24 ошибки в проекте: расставлены касты `HTMLElement` в `domain-cosmetic.js`, `auto-skip.js`, `observer.js`; типизированные геттеры `getInput`/`getButton`/`getImage` в `popup.js`; `NodeListOf<HTMLElement>` в `shared/i18n.js`. Сборка не появилась: файлы остаются `.js`, `tsc --noEmit` только проверяет.
- **Кнопка «Оставить отзыв» в popup.** Открывает страницу отзывов расширения в Chrome Web Store (`/reviews`) в новой вкладке через `chrome.tabs.create`. Новая строка `leaveReview` добавлена во все 44 словаря popup; план `PLAN.md` обновлён, пункт снят.

### Changed

- **Политика конфиденциальности.** В список локально хранимых данных добавлены пользовательские правила скрытия элементов: домен, CSS-селектор, короткая подпись/фрагмент текста выбранного элемента и дата. Обновлены тексты для Chrome Web Store.
- **План и документация.** TypeScript и Prettier убраны из плана: типы проверяются по JSDoc без сборки. `README.MD`, `CONTEXT.md`, `PROMPT.md` описывают `npm run lint`, `npm run typecheck` и `npm run check`. План вынесен из `CONTEXT.md` в `PLAN.md` и сгруппирован: функциональность, платформа, конвертер. В функциональность добавлен пикер блокировки выбранного элемента. Пункт `:has-text(...)` из плана убран: универсальный движок не планируется, только точечные правила под конкретный сайт. Также убраны бандлер (условие, а не задача), `$redirect`/`$rewrite` (32 и 7 правил, нужны заглушки) и `$denyallow` (0 правил в списках, аналог `excludedRequestDomains` в DNR есть). Пункты про regexp и `||domain/path` тоже убраны: правила существуют, но видимой рекламы пользователь не получает, а свободных слотов около 1 960 — вернуться, если появится конкретный сайт, где сработает только такое правило. Порт на Firefox снят: пока не планируется. Разделение DNR на core/extra тоже снято: пока оба набора включены, лимит 30 000 оно не обходит — нужен отдельный повод вроде «лёгкого режима».

## [1.2.2] — 2026-12-02

### Fixed

- **На mail.ru правая рекламная колонка не скрывалась.** Блок с кнопкой «Убрать рекламу» размечен классами `lnGkpq*`/`Pq9s*` — хешами CSS-модулей, поэтому прежние правила по `sc-*` его не находили. В `SITE_CSS` добавлено правило `div:has(> div > [data-promo-id="right-column-noads"]):has(> [style*="240px"])`, а `onCommitted` теперь вставляет site CSS и в подфреймы: колонка может жить в iframe, куда content script не попадает.
- **`domain-cosmetic.js`: запасной путь для main frame.** Content script ищет кнопку `[data-promo-id="right-column-noads"]`, поднимается до ближайшего контейнера с блоком шириной 240px и ставит ему инлайн `display: none !important`; `MutationObserver` повторяет скрытие после перерисовки колонки.
- **`cosmetic-injector.js`: на mail.ru пустой полноэкранный контейнер перехватывал клики.** Реклама `fullscreen-ad-wrapper` (VK Ads, motion-ads) удаляется только по событию `ad_closed`, которое шлёт сама реклама. Скрипт `ad.mail.ru/static/motion_lib.js` заблокирован, событие не приходит, и оверлей `100vw × 100vh` с `position: fixed; z-index: 1000` остаётся поверх страницы. В `SITE_CSS` для mail.ru добавлено скрытие `.fullscreen-ad-wrapper` и `[id^="ssp-b-"]`.

### Changed

- **Переименование проекта: `erst_dev` → `erridyum`.** Отображаемое имя в Chrome и CWS — `erridyum AdBlocker` (`__MSG_appName__` и `default_title`), техническое — `erridyum_adblocker` (`package.json`, `package-lock.json`, ZIP); префикс логов — `[erridyum_adblocker]`, id стилей и оверлея — `erridyum-domain-cosmetic`, `erridyum-domain-exclude`, `erridyum-yt-ad-overlay`, флаг — `__erridyumUrlWatcherInstalled`. Почта обратной связи — `erridyum@mail.ru`; репозиторий, GitHub Pages и origin — `github.com/erridyum/erridyum_adblocker`, `erridyum.github.io/erridyum_adblocker_privacy/`. Обновлены 45 `_locales`, 44 текста для CWS, `README.MD`, `PRIVACY.md`, `CONTEXT.md`, `PROMPT.md`, `CHROMEWEBSTORE.md`, проекты IDEA.
- **`social-preview.png` и `banner.png`.** Текст заменён на `erridyum`: заголовок и ссылка на превью, подпись на баннере; с превью убрана оранжевая полоса сверху.
- **`inject-css.js`: один `applyStyleSheet()` вместо `applySelectors()` и `applyExclude()`.** Две одинаковые функции заменены одной с параметром-объявлением.
- **`auto-skip.js`: `speedUpAdVideo()` вместо двух копий блока.** Ускорение, mute и запоминание состояния ролика были продублированы в `handleYoutubeAdStart` и `periodicCheck`.
- **Документация: убраны дубли и устаревшее.** `README.MD` — убран повторяющий блок «Документация», число статических правил приведено к 28 040 (27 000 + 1 034 allow + 6 ручных); `CONTEXT.md` — история версий сжата до списка со ссылкой на `CHANGELOG.md`; `PROMPT.md` — актуальное описание фреймов и счётчиков.

### Removed

- **Устаревшие правила mail.ru по классам `sc-*`.** Вёрстка перешла на CSS-модули: `div[style*="240px"]:has([class*="sc-mokbna"])`, `[class*="sc-hvsfq5"]:has([class*="sc-mokbna"])` и `[class*="sc-11jeste"]:has([class*="sc-mokbna"])` убраны из `SITE_CSS`, `.sc-11jeste` / `.sc-1v5ykgi` / `.sc-1ymix5g` — из `AD_CONTAINER_SELECTORS`.
- **Дубли CSS-правил в `cosmetic-manual.css`.** `div.fox-tail` перекрывался `div[class*="fox-tail"]`, `[class*="dzen-desktop--auto-slide-ad"]` — `[class*="auto-slide-ad"]`, `[id^="advRsyaReact_rsya-guarantee"]` — `[id^="advRsyaReact_"]`.
- **Дубли селекторов плеера в `ad-markers.js`.** `[class='video-player']` и `[data-testid='video-player']` уже покрыты `[class*='video-player']` и `[data-testid*='video-player']`.
- **`youtu.be` из `YT_HOSTS` в `auto-skip.js`.** На коротких ссылках нет ни плеера, ни `ad-showing` — проверка была пустой.

## [1.2.1] — 2026-11-25

### Fixed

- **`shared/storage.js`: `syncDnrState` терял изменения.** Второй вызов во время синхронизации возвращал текущий промис и не запускал повторный прогон: быстрое переключение тогла или добавление домена могли не примениться до следующего события. Добавлен `syncQueued` — после текущего прогона цикл повторяется.
- **`auto-skip.js`: сбрасывались mute и скорость пользователя.** После рекламы на YouTube принудительно ставились `playbackRate = 1` и `muted = false`, даже если пользователь смотрел на 1.5x с выключенным звуком. Теперь состояние запоминается перед рекламой и возвращается после.
- **`ad-markers.js`: text-hiding не отключался на `www.market.yandex.*`.** Регэксп `/^market\.yandex\./` не матчил www-поддомен; заменён на `/(^|\.)market\.yandex\./`.
- **`ad-markers.js` + `inject-css.js`: «залипшие» скрытия при SPA-переходе.** Observer умеет только скрывать, поэтому узлы, переставшие быть рекламой, оставались скрытыми. При смене URL вызывается `revalidateHidden()`.
- **`ad-markers.js`: кэш `playerShadowHosts` не чистился.** Set держал detached-элементы на долгих SPA-сессиях; мёртвые хосты удаляются раз в секунду.
- **`tools/lib/reader.js` + `tools/convert.js`: пустой прогон конвертера.** Отсутствующий или пустой список теперь ошибка, а не пустые `rules/*.json`; добавлены пороги на число входных строк и сгенерированных правил.
- **`tools/build-prod.js`: сборка пустого расширения.** Проверяются непустые `rules/*.json`, `content/cosmetic.css` и `rules/cosmetic-map.json`; при пустых или обрезанных артефактах сборка падает.
- **`tools/resize-screenshots.js`: падал на отсутствующей `store-assets/raw/`.** Каталог создаётся, выводится инструкция; выходной каталог тоже создаётся.
- **`tools/build-icons.js`: 16/32/48 резались из полной иконки.** `icon-source-small.png` совпадает с `icon-source.png`; скрипт предупреждает и использует полный исходник как fallback, если малого нет.

### Changed

- **Имя расширения: `erridyum_adblocker` → `erridyum AdBlocker`.** Отображаемое имя в Chrome и CWS теперь с пробелом и заглавными: источник — `APP_NAME` в `tools/build-locales.js`, оттуда 45 `_locales`. Обновлены `manifest.json` → `action.default_title`, `<title>` и `<h1>` попапа, 44 текста в `store-descriptions/`, шаблоны письма обратной связи на 44 языках, `PRIVACY.md`, `CHROMEWEBSTORE.md`, `PROMPT.md`. Технические имена не менялись: репозиторий, `package.json`, ZIP, префикс логов `[erridyum_adblocker]`, URL политики.
- **Короткие описания RU и EN в `_locales`: «Chromium» → «Chrome».** В описаниях появилось слово, по которому ищут в CWS; остальные 42 языка пока говорят «Chromium».
- **`PRIVACY.md` и публичная страница политики.** Дата — 25 ноября 2026; добавлен абзац о кнопке обратной связи (в письмо подставляются адрес страницы и версия, отправляет пользователь); две копии текста синхронизированы — язык интерфейса, аналитика, словари и флаги, `lists/*.txt`.
- **`README.MD`: первый экран под установку из стора.** Баннер, строка «Установить: Chrome Web Store», блок «Коротко» с цифрами, ссылки на политику, changelog, лицензии фильтров и ограничения. Репозиторий стал публичным, поэтому блок «Лицензия» больше не называет проект приватным.
- **`popup`: ссылка на GitHub.** Третья ссылка в блоке обратной связи, открывается в новой вкладке через `chrome.tabs.create`. Адрес аккаунта разработчика CWS убран из публичных `CONTEXT.md` и `CHROMEWEBSTORE.md`.
- **`store-descriptions`: ссылка на GitHub в 44 текстах.** Генератор добавляет язык-нейтральные строки `GitHub: https://github.com/erridyum/erridyum_adblocker` и `Email: erridyum@mail.ru`; переводить их не нужно.
- **`popup`: кнопка «Назад» и ссылка на Issues.** «Назад» больше не серая плашка, а текстовая ссылка в стиле `.feedback-link` (серый → зелёный при наведении). В блок обратной связи добавлена `Issues` — открывается в новой вкладке через общий `openExternal()`.
- **Лицензия MIT.** Добавлен `LICENSE`, в `package.json` `"license": "MIT"`. Сгенерированные правила остаются под лицензиями источников (EasyList, AdGuard), это записано в `THIRD-PARTY-NOTICES.md`.
- **`PRIVACY.md`: открытый код и область действия.** Раздел «Открытый код» — MIT, ссылка на репозиторий и проверяемость утверждений политики. Раздел «Область действия» — политика покрывает только официальную сборку из Chrome Web Store, сторонние форки под неё не подпадают. Публичная страница синхронизирована.
- **`social-preview.png`.** Превью 1280×640 для GitHub Social preview; в README не используется, отдельно от `banner.png` (440×280).
- **`background/lib/cosmetic-injector.js`: косметика для конкретных сайтов.** `[isfullscreen="true"]`, `[id^="trg-b-"]` и `[id^="ra_"]` убраны из `cosmetic-manual.css` (применялись на всех сайтах) и вставляются отдельным `insertCSS` только на `mail.ru` и `rutube.ru` (`SITE_CSS`).
- **`tools/build-prod.js`: из ZIP исключены `icons/icon64.png` и `icons/store-icon-128.png`** — рантайм их не использует.
- **`tools/build-prod.js`: проверка версий.** `manifest.json`, `package.json` и `package-lock.json` должны совпадать, иначе сборка падает.
- **`tools/build-locales.js`: удаляются осиротевшие каталоги `_locales/`**, которых нет в `descriptions.js`.

### Removed

- **Папка `docs/` (11 глав) удалена.** Актуальный контекст — `README.MD` и `CHANGELOG.md`.
- **Из репозитория убраны внутренние документы и сгенерированные тексты.** `PROMPT.md`, `CONTEXT.md`, `CHROMEWEBSTORE.md` и 44 файла `store-descriptions/*.txt` больше не отслеживаются и добавлены в `.gitignore`: локально они остаются, для публичного репозитория не нужны. Тексты для стора восстанавливаются через `npm run descriptions` из `store-descriptions/source/`.

### Technical

- **`THIRD-PARTY-NOTICES.md`.** Атрибуция EasyList (CC BY-SA / GPL) и AdGuard Russian (GPLv3), MIT-флаги; файл попадает в ZIP.
- **`PROMPT.md`.** Промпт для чата; ссылки на удалённую `docs/` убраны.

## [1.2.0] — 2026-11-13

### Added

- **Локализация popup на 44 языка.** 24 официальных языка ЕС, страны бывшего СССР (кроме украинского) и другие национальные языки Европы. Каталог `shared/locales/` (`east.js`, `central.js`, `west.js`, `index.js`) — 23 ключа на язык; `shared/i18n.js` — `t()` с подстановками, `applyI18n()`, определение языка браузера и хранение выбора.
- **Экран настроек popup (`#/settings`).** Кнопка ⚙ в шапке, кнопка «Назад», hash-роутинг `#/` ↔ `#/settings`.
- **Выбор языка — searchable select с флагами.** Поиск по нативному названию, английскому названию и коду без учёта диакритики («espanol» → Español); клавиши ↑/↓/Enter/Escape; 44 локальных SVG-флага из flag-icons 7.2.3 (MIT). Английский использует флаг Британии.
- **Армянские name/description** в `_locales/hy`.

### Changed

- **Язык popup** хранится в `chrome.storage.local` (`language`). По умолчанию берётся язык интерфейса браузера, иначе английский; выбранный язык применяется сразу.
- **Порядок языков:** русский первый, затем английский и армянский, остальные по английскому названию.
- **Главный экран popup** снова по контенту, без пустого места внизу; высота под выпадающий список оставлена только у `#view-settings`.

### Technical

- **CONTEXT.md / README.MD:** локализация, флаги, searchable select, hash-роутинг popup.
- **Версия:** 1.2.0 в `manifest.json`, `package.json`, `package-lock.json`.

## [1.1.5] — 2026-11-13

### Fixed

- **Яндекс.Поиск: верхний AdFox-баннер не скрывался.** Новый блок размечен CSS-modules-классами `AdfoxBanner_root__<hash>` / `AdfoxBanner_banner__<hash>` и слотом `id="adfox-serp-top-banner"`; подходящих якорей не было ни в `cosmetic-manual.css`, ни в `AD_CONTAINER_SELECTORS`. Лейбл «Реклама» стоит внутри ссылки баннера, а `findRotatedContainer` поднимался к контейнеру результатов поиска, который затем отбрасывался проверками `isPageLevelElement` / `isContentContainer`: не скрывалось ничего, включая сам баннер. Добавлены AdFox-селекторы в ручную косметику и `AD_CONTAINER_SELECTORS`; для самостоятельного лейбла сначала ищется явный рекламный контейнер (`findAdContainerStrict`), generic-подъём остался запасным вариантом.

### Technical

- **CONTEXT.md:** обновлены разделы про ручную косметику и детектор рекламы; добавлена запись о решённой проблеме.
- **Версия:** 1.1.5 в `manifest.json`, `package.json`, `package-lock.json`.

## [1.1.4] — 2026-11-03

### Fixed

- **Text-based hiding скрывал текст статьи и поле ввода.** Матчер искал подстроку «реклама» в `textContent` любого `div`/`span`/`a`, поэтому набранное в contenteditable слово или абзац статьи с этим словом скрывались. Теперь скрывается только самостоятельный лейбл (`isStandaloneLabel`): «Реклама», «Реклама 18+», «Рекламное объявление», но не «Это реклама» и не текст с этим словом. Добавлен `isNoHideZone`: не трогаем `input`, `textarea`, `contenteditable`, `[role=textbox|combobox|search|listbox|option]` и `form`. Текстовые блоки (`P`, `ARTICLE`, `H1`–`H6`, `LI`, `BLOCKQUOTE`, `PRE`, `CODE`, `TD`, `TH`) не скрываются. Для target и промежуточных контейнеров проверяется наличие таких зон. `isVisibleElement` не даёт скрывать невидимые элементы (`visibility: hidden`, `opacity: 0`, нулевой размер, за пределами экрана, `aria-hidden`): это mirror-дивы авторазмера textarea, по которым сайт пересчитывает высоту поля ввода.
- **Mail.ru: рекламные блоки в инбоксе не скрывались.** Лейбл разрезан элементами и текстовыми узлами: `<div>амалк</div>Рекла<div>ма</div>`. `isRotatedAdLabel` считал только `el.children` (Element-узлы) и требовал 3 элемента — здесь их 2 и текстовый узел между ними. Теперь считаются `childNodes`, все непустые куски должны быть ≤ 6 символов, а в тексте ищется корень «рекл» (или старый шаблон `р.к.м…а`). Для второго варианта лейбла, «амалкереклама» (мусорный префикс + целое «реклама», два узла), добавлен `isJunkPrefixedLabel`: такой текст скрывается только при наличии известного контейнера `.sc-1v5ykgi` / `.sc-1ymix5g`, иначе можно принять за рекламу обычный текст.

## [1.1.3] — 2026-10-21

### Fixed

- **Яндекс Маркет: скрывались изображения товаров.** Лейбл «Реклама» стоит внутри карточек, text-based hiding поднимался до обёртки изображения и ставил ей `display: none`. Для `market.yandex.*` text-based hiding отключён: реклама Маркета режется DNR и domain-селекторами по `data-apiary-widget-name`.
- **VK Video: скрывалась правая колонка с рекомендациями.** Лейбл «Реклама» в списке других видео заставлял `findRotatedContainer` подниматься до всей колонки. Для `vkvideo.ru` text-based hiding отключён. Добавлен общий `isContentContainer`: контейнеры с ≥ 8 ссылками или ≥ 4 картинками (навигация, рекомендации, сетки) не скрываются.

## [1.1.2] — 2026-10-20

### Fixed

- **VK Video: пропадал `<video>` при играющем звуке.** Плеер VK живёт в открытом shadow DOM, а `querySelector("video")` и CSS `:has(video)` внутрь shadow root не смотрят. Text-based hiding поднимался от лейбла «Реклама» до VKUI-обёрток (`vkuiSplitLayout`, `vkuiDiv`) и скрывал их до гидратации, когда shadow root ещё не был создан. Видео исчезало, звук продолжал играть. Добавлены рекурсивный обход открытых shadow root (`collectShadowHosts`, `shadowHasPlayer`), `containsShadowHost`, `isPageLevelElement`, `hiddenByUs` + `unhideAncestorsOfPlayer`, интервальная проверка `scanForPlayerShadowHosts`. Из `cosmetic-manual.css` убраны `[data-testid="ad-container"]:not(:has(video))` и `[class*="ads-container"]:not(:has(video))`: `:has()` слеп к shadow DOM и мог навсегда скрыть контейнер с плеером.
- **Тогл в popup не выключал text-based hiding, observer и авто-скип.** Content scripts запускались всегда, `enabled` не проверялся. `domain-cosmetic.js` теперь читает `enabled` из `chrome.storage.local` и при `false` не запускает ничего.
- **`refreshSelectors` не повторял запрос селекторов после ошибки.** URL помечался обработанным до ответа service worker, и при сбое `sendMessage` селекторы не запрашивались до следующей навигации. Теперь отметка ставится после успешного ответа, при `null` — повтор через 1 с.
- **`ad-markers.js`: лог писал `hid ad marker block: "null"`** в ветке структурного детектора. Печатается `rotated-label`.
- **Документация: неверное число allow-правил.** В README и CONTEXT было 1 094 / 28 094 / 93.6%, фактически 1 034 / 28 034 / 93.4%.
- **README: дублирующийся заголовок «Структура проекта»** и незакрытый fence — заголовок попадал внутрь код-блока.

### Technical

- **CHANGELOG:** убран второй заголовок `# Changelog` посреди файла.
- **package-lock.json:** версия приведена к 1.1.2.
- **.gitignore:** убраны правила для `package-lock.json` и `CONTEXT.md` — они уже отслеживались, ignore не действовал.
- **CONTEXT.md:** детектор рекламы, content scripts, ручная косметика VK и известные ограничения приведены к текущему поведению; добавлено ограничение по закрытому shadow root.
- **README.md:** text-based hiding не трогает плеер и shadow host'ы; добавлено ограничение по закрытому shadow root.

## [1.1.1] — 2026-10-15

### Fixed

- **RuTube: реклама глушила основной плеер.** Селектор `[id^="raichu"] video` из `RUTUBE_AD_VIDEO_SELECTORS` матчил основной `<video data-testid="video">` внутри `raichuContainerWithPlayer_...` — `muteAdVideos()` ставил его на паузу и глушил. Селектор убран. `muteAdVideos()` работает только по точечным `video[data-testid="advert-video"]` и `video.raichu-adver-tag`.
- **RuTube: кнопка «Отключить рекламу» больше не в SKIP_SELECTORS.** `[data-testid="disableAdsButton"]` — это кнопка подписки RuTube, а не «Пропустить». Клик по ней не выполнялся, но находился в списке.
- **Dzen: рекламные карточки в ленте не скрывались.** Классы Dzen обфусцированы и меняются при каждом билде. Добавлены стабильные якоря в `AD_CONTAINER_SELECTORS`: `[data-new-adtune="true"]`, `[data-cv3dnq1w-click="imageGallery"]`, `[data-cv3dnq1w-click="title"]`.
- **Mail.ru: нативная реклама с лейблом «реклам» + «а» ловилась не всегда.** В `AD_TEXT_MARKERS` добавлен маркер `реклам` (без окончания). Покрывает случай, когда `реклама` разбита на несколько `<div>`.
- **`exceptions.js`: regexp-исключения отсеиваются до парсинга.** Правило `@@/regexp/$mods` больше не проходит в DNR как literal. Раньше `lastIndexOf("$")` мог найти `$` внутри самого регэкспа (например, `/foo$/`) и ошибочно принять его за модификаторы.
- **`spa.js`: защита от повторной установки watcher'а.** Флаг `__erridyumUrlWatcherInstalled` не даёт дважды обернуть `history.pushState` / `replaceState`, если content script будет инжектирован повторно.

### Changed

- **`auto-skip.js`: разветвление по хостам.** `startAutoSkip()` больше не вешает страховочные интервалы на все сайты. YouTube — observer + интервалы, RuTube — клик + mute/ускорение, VK Video — только клик. На остальных сайтах интервалов нет.
- **`auto-skip.js`: `periodicCheck` ограничен YouTube-хостами.** Список `YT_HOSTS`, функция `isYoutubeHost()`. Раньше страховочный интервал выполнялся везде.
- **`auto-skip.js`: добавлена `isClickableButton()`.** Клик выполняется только по `button` / `a` / `input[type=button|submit]`, видимым (`getBoundingClientRect` > 0) и не `disabled`.
- **`auto-skip.js`: `attachObserverToPlayer` сбрасывает `wasAdShowing` при смене плеера.** Раньше при пересоздании плеера на YouTube первый `check()` не запускал обработку рекламы.
- **`ad-markers.js`: `AD_CONTAINER_SELECTORS` расширен.** Добавлены Dzen-якоря и Mail.ru-классы `.sc-1v5ykgi`, `.sc-1ymix5g`.

### Removed

- **`auto-skip.js`: удалён широкий селектор `[class*="skip-ad"]`.** Он матчил любой элемент с подстрокой в `class` (`skip-ads-info`, `no-skip-ad`, `dont-skip-ad`, `skip-ad-signup`) и кликал по нему каждые 500 мс на всех сайтах. Заменён на точечные селекторы для YouTube, VK Video и RuTube.
- **`auto-skip.js`: `muteAdVideos()` больше не вызывает `v.pause()`.** Оставлены только `muted = true` и `playbackRate = 16`. `pause()` мог останавливать основной плеер, если селектор случайно поймал его `<video>`.
- **`ad-markers.js`: убрана проверка `target.style.display === "none"`.** Читала только inline-стиль (не computed), выигрыша не давала. `setProperty("display", "none", "important")` идемпотентна — повторная установка того же значения не меняет inline-стиль.
- **`observer.js`: убрано условие `state.currentSelectors.length === 0 && typeof hideAdInElement === "undefined"`.** Вторая часть всегда false (`hideAdInElement` определена в `ad-markers.js`, который в manifest идёт раньше `observer.js`). Observer нужен для text-based hiding даже при пустом списке domain-селекторов, поэтому early-return убран целиком.

### Technical

- **`limiter.js`: комментарий к `MANUAL_ID_MAX`.** Уточнено, что 199 — это запас, а не фактический размер `manual.json` (там 6 правил). Если `manual.json` вырастет выше 199 — поднять `DYN_RULE_ID_BASE` в `shared/storage.js` и синхронизировать константы.
- **CONTEXT.md актуализирован.** RuTube-задача перенесена в решённые. Блок «Мелкие замечания» удалён (все пункты разобраны). Числа правил приведены к 27 000 / 1 034 / 28 034.
- **README.md актуализирован.** Блок «Как это работает» и описывает текущее поведение авто-скипа. Блок «Известные ограничения» приведён к текущему набору неподдерживаемых модификаторов и фильтров.
- **CHANGELOG.md.** Добавлена версия 1.1.1.

## [1.1.0] — 2026-10-14

### Added

- Кнопка «Перезагрузить страницу» в popup. Появляется после изменения настроек (свитчер или белый список), перезагружает активную вкладку, чтобы применить изменения без ручного F5.

### Changed

- Text-based hiding расширен: добавлены маркеры «Объявление скрыто» и «Рекламное объявление» — скрывают нативные карточки рекламы на Mail.ru.
- Структурный детектор разбитого лейбла рекламы. Mail.ru разбивает слово «реклама» на куски и вклинивает посторонние буквы внутрь слова («амалкреклаерма»). Такие лейблы распознаются по структуре (короткий текст, 3+ дочерних элемента, буквы р-к-м-а в правильном порядке) и скрываются вместе с контейнером.
- MutationObserver теперь проверяет новые элементы на текстовые маркеры рекламы сразу при добавлении в DOM. Это уменьшает время между появлением карточки и её скрытием.
- Все входы скрытия по текстовым маркерам идут через единую функцию `hideAdInElement`. Это упростило код и убрало расхождения между `hideAdMarkers` и `checkNodeForMarkers`.

### Removed

- Badge на иконке расширения (статус «ON» / «OFF» / «—»). Отключён, функционал будет возвращён позже при необходимости.

### Fixed

- `insertCSS failed: The extensions gallery cannot be scripted` на `chrome.google.com` и `chromewebstore.google.com`. Добавлена ручная проверка запрещённых хостов в `background/lib/cosmetic-injector.js`.
- `Service worker registration failed. Status code: 15` из-за `hostNotEquals` в UrlFilter у `webNavigation.onCommitted`. Исключение хостов перенесено в `handleCommitted` (ручная проверка).
- Race condition при синхронизации динамических правил whitelist. Удаление и добавление правил разнесены на два отдельных вызова `updateDynamicRules` (Chrome не гарантирует порядок операций внутри одного вызова).
- Whiteline-логотип Mail.ru отображался как битая картинка, потому что блокировался трекер-домен `mradx.net`, используемый Mail.ru как CDN для логотипа. Добавлено allow-правило в `rules/manual.json` для `||r.mradx.net/imgs/`.

### Technical

- Локализация `name` и `description` через `_locales/` (`en`, `ru`). В манифесте теперь `__MSG_appName__` и `__MSG_appDescription__`.
- `minimum_chrome_version: "105"` в манифесте — из-за использования `:has()` в CSS и `allowAllRequests` в DNR.
- `tabs` заменён на `activeTab` — доступ к `tab.url` только после клика по иконке расширения.
- Удалён `web_accessible_resources` для `rules/cosmetic-map.json`. Файл читается только из service worker, для этого WAR не нужен.
- `npm run screenshots` добавлен в `package.json` (`node tools/resize-screenshots.js`).
- В `tools/lib/cosmetic.js` добавлен фильтр extended-синтаксиса. Правила из EasyList/AdGuard/RU AdList, содержащие `:style()`, `:remove()`, `:upward()`, `:matches-path()`, `:matches-css()`, `:matches-attr()`, `:contains()`, `:xpath()`, `:-abp-properties()`, `+js()`, не являются валидным CSS и молча игнорировались браузером при `insertCSS`. Теперь они отбрасываются на этапе конвертации. По итогу отфильтровано 1 135 правил, domain-map уменьшилась с 12 832 до 12 510 доменов, число domain-specific селекторов — с 31 310 до 29 515.

## [1.0.0] — 2026-09-29

Первый публичный релиз. Опубликовано в Chrome Web Store и Opera Addons.

### Added

- Блокировка рекламных и трекерных запросов через DNR (Declarative Net Request). Набор правил сгенерирован из EasyList и RU AdList: 28 024 блокирующих правила и 501 allow-правило.
- Косметика: скрытие рекламных элементов через CSS. 14 116 общих селекторов и 31 310 domain-specific селекторов для 12 832 доменов.
- Ручные правила для отдельных сайтов: AdFox (Яндекс), РСЯ, Mail.ru, Dzen, ВКонтакте.
- Whitelist — список сайтов, на которых блокировка не работает.
- Глобальный вкл/выкл расширения через свитчер в popup.
- Авто-скип рекламы в видео (VK Video, YouTube, RuTube).
- SPA-навигация: отслеживание pushState, popstate, hashchange для корректной работы на сайтах-приложениях.
- MutationObserver для скрытия динамически добавленной рекламы.
- Text-based hiding: поиск и скрытие рекламных блоков по текстовым маркерам.
- Popup с управлением: свитчер, белый список, обратная связь (mailto).
- Приватная политика опубликована на GitHub Pages.

### Technical

- Manifest V3.
- Раздельные диапазоны id для статических, allow и динамических DNR-правил (из-за особенности Chrome: id общие между всеми наборами).
- Мьютекс в `syncDnrState` для защиты от race condition при параллельных вызовах.
- Разделение удаления и добавления динамических правил на два вызова (Chrome не гарантирует порядок операций в одном вызове).
- Конвертер EasyList → DNR на Node.js в `tools/`. Разбит на модули: reader, classifier, network, exceptions, cosmetic, limiter, writer.
- Документация в `docs/` — 11 глав, объясняющих архитектуру, код и принятые решения.