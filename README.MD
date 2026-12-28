<p align="center">
  <img src="store-assets/banner.png" alt="erridyum AdBlocker — блокировщик рекламы для Chromium" width="440">
</p>

# erridyum AdBlocker

Блокировщик рекламы для браузеров на Chromium (Chrome, Edge, Opera, Brave, Яндекс.Браузер, Vivaldi) на Manifest V3.

**Установить: [Chrome Web Store](https://chromewebstore.google.com/detail/erridyum-adblocker/lifalalbdjhnbpidiebnmjdcmpoalojm)** · [Политика конфиденциальности](https://erridyum.github.io/erridyum_adblocker_privacy/) · [Changelog](CHANGELOG.md) · [Issues](https://github.com/erridyum/erridyum_adblocker/issues) · [Лицензии фильтров](THIRD-PARTY-NOTICES.md) · [Ограничения](#известные-ограничения)

## Коротко

- **Сеть.** 27 000 блокирующих правил DNR и 1 034 исключения — режется сам запрос, а не только видимый баннер.
- **Косметика.** 14 116 общих CSS-селекторов и 29 512 селекторов для 12 510 доменов.
- **Видео.** Авто-скип рекламы на VK Video и RuTube; на YouTube рекламные вставки вырезаются из ответа плеера до показа, включая переходы по сайту.
- **Пикер.** Кнопка «Заблокировать элемент» в попапе, в том числе внутри iframe; правила по домену хранятся локально и управляются на отдельной странице.
- **Языки.** 44 языка интерфейса, выбор языка в настройках попапа.
- **Приватность.** Данные не собираются, телеметрии нет, списки упакованы в архив.

Исходный код открыт: [github.com/erridyum/erridyum_adblocker](https://github.com/erridyum/erridyum_adblocker).

## Что это

Расширение блокирует рекламные и трекерные запросы на уровне сети (DNR), скрывает баннеры через CSS, пропускает рекламу в видео и позволяет скрывать выбранные пользователем элементы через пикер (включая элементы внутри iframe). Работает на всех сайтах, с возможностью отключения на отдельных сайтах через белый список.

## Требования

- Node.js 18+ (для сборки и конвертера).
- Chrome 105+ (для работы).
- Chromium-браузер для тестирования: Chrome, Edge, Opera, Brave, Яндекс.Браузер, Vivaldi.

## Быстрый старт

```bash
# Установить зависимости
npm install

# Сконвертировать списки правил (первый раз или после обновления EasyList)
npm run convert

# Сгенерировать иконки (один раз, из исходников в корне)
npm run icons

# Сгенерировать _locales для всех языков
npm run locales

# Собрать ZIP для публикации
npm run build
```

После этого в корне появится `erridyum_adblocker-<version>.zip`, а в `dist/` — распакованная сборка.

## Порядок команд

`convert` → `icons` → `locales` → `build`. Первые три готовят артефакты (правила, иконки, локали), четвёртая упаковывает всё в ZIP. Если пропустить `convert` — в сборку попадут старые правила. Если пропустить `icons` — Chrome не установит расширение. Если пропустить `locales` — в `_locales` останутся старые описания. `build` падает, если `rules/*.json` пустые, `content/cosmetic.css` подозрительно мал или версии в `manifest.json`, `package.json`, `package-lock.json` расходятся.

## Скрипты

- `npm run lint` — ESLint по исходникам: `dist/`, `rules/`, `lists/` и `node_modules/` игнорируются. Ловит опечатки в общих именах content-скриптов и мёртвые переменные; форматирование не проверяет.
- `npm run typecheck` — проверка типов через `tsc --noEmit` по JSDoc-аннотациям. Два профиля: `jsconfig.json` для рантайма (background, content, popup, shared) и `tsconfig.tools.json` для `tools/` и генератора описаний. Ничего не собирает и не пишет.
- `npm run check` — `lint` и `typecheck` подряд, для проверки перед коммитом.
- `npm run convert` — конвертирует EasyList и RU AdList в формат DNR (`rules/ads.json`, `rules/exceptions.json`), генерирует `content/cosmetic.css`, `rules/cosmetic-map.json` и `rules/cosmetic-exclude.json`.
- `npm run icons` — нарезает иконки из `assets/icon-source.png` и `assets/icon-source-small.png` в `icons/` (16/32/48/128 + `store-icon-128`). Если малого исходника нет или он совпадает с полным, 16/32/48 режутся из полного и скрипт предупреждает.
- `npm run locales` — генерирует `_locales/<code>/messages.json` для 45 локалей из `shared/locales/descriptions.js`; осиротевшие каталоги удаляет.
- `npm run descriptions` — генерирует 44 текста `store-descriptions/<code>.txt` для полей Description в CWS.
- `npm run build` — собирает ZIP для Chrome Web Store через `jszip`. Кладёт ZIP в корень, распакованную сборку — в `dist/`. `icons/icon64.png` и `icons/store-icon-128.png` в ZIP не попадают: рантайм их не использует.
- `npm run screenshots` — ресайзит PNG из `store-assets/raw/` до 1280×800 и кладёт в `store-assets/`. Папку `store-assets/raw/` создаёт при первом запуске. Для Chrome Web Store.

## Установка в браузер (режим разработчика)

1. Открыть `chrome://extensions`.
2. Включить «Режим разработчика» (переключатель справа вверху).
3. Нажать «Загрузить распакованное расширение».
4. Выбрать папку `dist/` (после `npm run build`) или корень проекта (если `dist/` нет).

## Структура проекта

```
manifest.json            — манифест MV3
eslint.config.js         — ESLint (npm run lint)
jsconfig.json            — проверка типов рантайма (npm run typecheck)
tsconfig.tools.json      — проверка типов tools/ и генератора описаний
types/                   — d.ts: дополнения типов для content scripts
_locales/                — name/description для 45 локалей (44 языка; pt_BR/pt_PT)
assets/                  — исходники иконок и social-preview (не в ZIP)
icons/                   — иконки (генерируются)
store-assets/            — баннер и скриншоты для CWS (не в ZIP)
store-descriptions/     — 44 текста Description для CWS (не в ZIP)
THIRD-PARTY-NOTICES.md  — лицензии фильтров и флагов (в ZIP)

background/              — service worker
  service_worker.js      — оркестратор
  lib/                   — модули SW: cosmetic-injector, cosmetic-map, message-handler, picker-session, youtube-ads

content/                 — content scripts (не ESM, порядок в manifest.json)
  domain-cosmetic.js     — точка входа
  youtube-page.js        — MAIN-world патч рекламы YouTube (регистрируется динамически)
  cosmetic.css           — генерируется
  cosmetic-manual.css    — ручные правила
  lib/                   — state, inject-css, spa, element-guards, ad-markers, observer, auto-skip, picker

popup/                   — popup (ESM)
  popup.html, popup.css, popup.js
  flags/                 — SVG-флаги языков (flag-icons, MIT)

pages/                   — страница «Мои правила» (ESM)
  rules.html, rules.css, rules.js

shared/                  — общий код
  messages.js            — типы сообщений
  storage.js             — chrome.storage + DNR-синхронизация
  user-rules.js          — схема правил и миграция старого формата
  i18n.js                — локализация popup (44 языка)
  locales/               — каталог: east.js, central.js, west.js, index.js, descriptions.js
  utils.js               — extractHostname

rules/                   — DNR-правила и карты косметики
  ads.json               — блокирующие (генерируется)
  exceptions.json        — allow (генерируется)
  manual.json            — ручные правила (не перезаписывается)
  cosmetic-map.json      — domain-specific селекторы (генерируется)
  cosmetic-exclude.json  — исключения #@# (генерируется)

lists/                   — исходники EasyList и RU AdList (не в ZIP)
tools/                   — Node.js: конвертер, сборка, иконки, скриншоты (не в ZIP)
```

## Как это работает

- **DNR (Declarative Net Request).** Три ruleset'а: `ads_ruleset`, `exceptions_ruleset`, `manual_ruleset`. Все три выключены в манифесте и включаются программно при старте service worker. Блокирующие правила — 27 000, allow — 1 034.
- **Косметика.** Общий CSS (14 116 селекторов) вставляется через `chrome.scripting.insertCSS` при навигации. Domain-specific селекторы (29 512 для 12 510 доменов) отдаются content script через сообщение по текущему домену.
- **Исключения косметики (`#@#`).** Отдельный файл `rules/cosmetic-exclude.json` (706 доменов, 872 селектора). Content script вставляет второй `<style>` с `display: revert !important`, который перекрывает скрытие по правилам EasyList.
- **Whitelist.** Список доменов, где блокировка не работает. Реализован через динамические правила `allowAllRequests` с priority 100. Управляется из popup.
- **Локализация popup.** 44 языка: 24 языка ЕС, страны бывшего СССР (кроме украинского) и другие национальные языки Европы. Язык выбирается через searchable select с флагами в настройках попапа (`#/settings`) и хранится в `chrome.storage.local`; `name` и `description` в Chrome выбираются по языку браузера через `_locales/`.
- **Авто-скип видео и реклама YouTube.** На YouTube рекламные вставки вырезаются из ответа плеера MAIN-world скриптом (`content/youtube-page.js`, регистрируется на `document_start`): `ytInitialPlayerResponse`, `Response.text`/`body`/`json` и XHR для `/youtubei/v1/player` и `/youtubei/v1/get_watch`, включая вложенный `playerResponse` в SPA-переходах. Глобальный `JSON.parse` не перехватывается, data:-ловушки не трогаются. Авто-скип на YouTube отключён — невыловленная реклама играет как обычно. VK Video — клик по кнопке «Пропустить», RuTube — клик + mute + ускорение рекламного `<video>`.
- **Пикер.** Кнопка «Заблокировать элемент» включает режим выбора: клик сохраняет устойчивый селектор в `chrome.storage.local` по hostname и сразу скрывает элемент. Правила группируются по домену на странице «Мои правила» — поиск, удаление, сброс домена и очистка всех; лимит — 200 правил на домен.
- **Text-based hiding.** Скрытие рекламных блоков по текстовым маркерам («реклама», «реклам», «промо», «спонсор»), по структуре (разбитый лейбл Mail.ru) и по стабильным атрибутам рекламных площадок Dzen (`data-new-adtune`, `data-cv3dnq1w-click`). Не скрывает контейнеры с плеером и shadow host'ы.

## Лимиты Chrome

- 30 000 статических DNR-правил суммарно. У нас 28 040: 27 000 блокирующих, 1 034 allow и 6 ручных из `manual.json` (93.5%).
- 5 000 динамических DNR-правил. Используется под whitelist (диапазон id 200..9999).
- id статических и динамических правил должны быть уникальны в общем пространстве. Диапазоны: `manual.json` — 1..100 (запас до 199), dynamic — 200..9999, `ads.json` — 10000+, `exceptions.json` — 100000+. Проверяется в `limiter.js` → `assertIdRanges()`.

## Известные ограничения

- Не поддерживаются uBlock-специфичные селекторы `:has-text(...)` (287 правил в EasyList): универсальный движок не планируется, при необходимости делаем точечные правила под конкретный сайт.
- Не поддерживается extended-синтаксис AdGuard/uBlock/ABP (`:style()`, `:remove()`, `:upward()`, `:matches-path()`, `:matches-css()`, `:matches-attr()`, `:contains()`, `:xpath()`, `:-abp-properties()`, `+js()`). Эти правила отбрасываются на этапе конвертации.
- Не поддерживаются модификаторы `$redirect`, `$redirect-rule`, `$rewrite`, `$denyallow`, `$csp`, `$removeparam`, `$replace`, `$header`, `$method`, `$to`, `$from`, `$important`, `$badfilter`, `$match-case`, `$inline-script`, `$inline-font`, `$generichide`, `$elemhide`, `$genericblock`. Правила с ними отбрасываются целиком.
- Regexp-правила `/regexp/$mods` и regexp-исключения `@@/regexp/$mods` — 1025 штук отсеиваются.
- Правила вида `||example.com/path` (без `^`, без `$`) теряются.
- Основные content scripts (text-hiding, observer, авто-скип, domain-косметика) не выполняются в iframe (`all_frames` не указан): косметика там работает через `insertCSS` с `frameIds`. В iframe работает отдельный frame-слой пикера и пользовательских правил (`content/lib/element-guards.js` + `content/lib/picker.js`, `all_frames: true`). Исключение — MAIN-патч YouTube: он регистрируется с `allFrames: true`.
- Закрытый shadow root (`mode: "closed"`) content script не видит: элементы внутри не обнаруживаются.
- Расширение не работает на `file://`, `ftp://` и внутренних страницах браузера.

## Приватность

Расширение не собирает и не передаёт персональные данные. Все настройки хранятся локально в `chrome.storage.local`. Списки блокировки скачиваются один раз при сборке и упаковываются в архив — расширение не обращается к ним в интернете при работе.

Подробности: [PRIVACY.md](PRIVACY.md).

## Лицензия

Код — MIT, см. [LICENSE](LICENSE). Сгенерированные файлы (`rules/*.json`, `content/cosmetic.css`, карты косметики) производны от EasyList (CC BY-SA / GPL) и AdGuard Russian (GPLv3): их распространение регулируется лицензиями источников, см. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).