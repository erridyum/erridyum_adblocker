/* ============================================================
   Сборка расширения в ZIP для публикации.

   Что делает:
   1. Проверяет, что все обязательные файлы существуют.
   2. Читает версию из manifest.json.
   3. Копирует в dist/ только те файлы, что нужны Chrome.
   4. Упаковывает dist/ в ZIP-архив в корне проекта.

   Запуск: npm run build
   Результат: dist/ (распакованная сборка) + erridyum_adblocker-<version>.zip
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import JSZip from "jszip";

/** Абсолютный путь к текущему файлу (tools/build-prod.js). */
const __filename = fileURLToPath(import.meta.url);

/** Абсолютный путь к папке tools/. */
const __dirname = path.dirname(__filename);

/** Абсолютный путь к корню проекта. */
const ROOT = path.join(__dirname, "..");

/** Абсолютный путь к папке dist/ с распакованной сборкой. */
const DIST = path.join(ROOT, "dist");

/**
 * Что включаем в сборку: папки и файлы, которые Chrome реально читает.
 * Всё остальное (lists, tools, store-descriptions, node_modules) — dev-мусор.
 * THIRD-PARTY-NOTICES.md кладём в ZIP: это атрибуция EasyList и AdGuard,
 * из которых конвертируются rules/*.json. LICENSE кладём в ZIP: MIT требует,
 * чтобы текст лицензии и копирайт ехали вместе с каждой копией кода.
 */
const INCLUDE = [
    "manifest.json",
    "icons",
    "background",
    "content",
    "popup",
    "pages",
    "shared",
    "rules",
    "_locales",
    "THIRD-PARTY-NOTICES.md",
    "LICENSE"
];

/**
 * Что обязательно должно существовать до сборки.
 * Если чего-то нет — build падает с ошибкой, а не собирает нерабочий ZIP.
 *
 * icons/* и rules/* генерируются командами npm run icons и npm run convert.
 * content/cosmetic.css генерируется npm run convert.
 */
const REQUIRED_FILES = [
    "manifest.json",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "icons/icon128.png",
    "rules/ads.json",
    "rules/exceptions.json",
    "rules/manual.json",
    "rules/cosmetic-map.json",
    "rules/cosmetic-exclude.json",
    "content/cosmetic.css",
    "content/cosmetic-manual.css",
    "LICENSE"
];

/**
 * Что не нужно в ZIP, хотя лежит в копируемых папках.
 * icon64.png нигде не указан в манифесте, store-icon-128.png нужен
 * только для загрузки в CWS и не используется рантаймом.
 */
const EXCLUDE_FROM_DIST = new Set([
    "icons/icon64.png",
    "icons/store-icon-128.png"
]);

/**
 * Минимальное число блокирующих правил в rules/ads.json: защита от сборки
 * «пустого» расширения. Свежий клон без lists/ даёт пустые rules/*.json,
 * но проверка существования файлов это пропускает.
 */
const MIN_BLOCKING_RULES = 1000;

/** Минимальное число allow-правил в rules/exceptions.json. */
const MIN_ALLOW_RULES = 100;

/** Минимальное число доменов в rules/cosmetic-map.json. */
const MIN_COSMETIC_DOMAINS = 1000;

/** Минимальный размер content/cosmetic.css в байтах. */
const MIN_COSMETIC_CSS_BYTES = 100_000;

// ------------------------------------------------------------
// Проверка обязательных файлов
// ------------------------------------------------------------

/**
 * Проверяет, что все файлы из REQUIRED_FILES существуют.
 *
 * При отсутствии хотя бы одного печатает список и завершает процесс
 * с кодом 1 через process.exit, чтобы не собирать нерабочий ZIP.
 *
 * @returns {void} ничего не возвращает; при ошибке завершает процесс
 */
function checkRequiredFiles() {
    const missing = [];
    for (const file of REQUIRED_FILES) {
        const fullPath = path.join(ROOT, file);
        if (!fs.existsSync(fullPath)) {
            missing.push(file);
        }
    }
    if (missing.length > 0) {
        console.error("[build] FATAL: missing required files:");
        for (const f of missing) {
            console.error(`  - ${f}`);
        }
        console.error("[build] Run: npm run convert && npm run icons");
        process.exit(1);
    }
    console.log(`[build] required files present: ${REQUIRED_FILES.length}`);
}

// ------------------------------------------------------------
// Проверки версии и содержимого артефактов
// ------------------------------------------------------------

/**
 * Читает и парсит JSON-файл относительно корня проекта.
 *
 * @param {string} file - путь относительно корня (например, "package.json")
 * @returns {any} распарсенное содержимое файла (структура зависит от файла)
 */
function readJson(file) {
    return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8"));
}

/**
 * Сверяет версию из manifest.json с package.json и package-lock.json.
 *
 * При расхождении печатает список проблем и завершает процесс с кодом 1.
 *
 * @param {string} manifestVersion - версия из manifest.json
 * @returns {void} ничего не возвращает; при ошибке завершает процесс
 */
function checkVersions(manifestVersion) {
    const pkg = readJson("package.json");
    const lock = readJson("package-lock.json");
    const rootLockPkg = lock.packages && lock.packages[""];

    const problems = [];

    if (pkg.version !== manifestVersion) {
        problems.push(`package.json: ${pkg.version}`);
    }
    if (lock.version && lock.version !== manifestVersion) {
        problems.push(`package-lock.json: ${lock.version}`);
    }
    if (rootLockPkg && rootLockPkg.version && rootLockPkg.version !== manifestVersion) {
        problems.push(`package-lock.json packages[""]: ${rootLockPkg.version}`);
    }

    if (problems.length > 0) {
        console.error(`[build] FATAL: version mismatch, manifest.json says ${manifestVersion}`);
        for (const problem of problems) {
            console.error(`  - ${problem}`);
        }
        console.error("[build] bump the same version in manifest.json, package.json, package-lock.json");
        process.exit(1);
    }

    console.log(`[build] version ${manifestVersion} matches package files`);
}

/**
 * Проверяет, что сгенерированные артефакты не пустые и не обрезаны.
 *
 * Читает rules/ads.json, rules/exceptions.json, rules/cosmetic-map.json
 * и content/cosmetic.css, сравнивает их объём с порогами MIN_* и при
 * нарушении завершает процесс с кодом 1.
 *
 * @returns {void} ничего не возвращает; при ошибке завершает процесс
 */
function checkArtifacts() {
    const ads = readJson("rules/ads.json");
    const exceptions = readJson("rules/exceptions.json");
    const cosmeticMap = readJson("rules/cosmetic-map.json");
    const cosmeticCss = fs.readFileSync(path.join(ROOT, "content/cosmetic.css"), "utf8");

    const problems = [];

    if (!Array.isArray(ads) || ads.length < MIN_BLOCKING_RULES) {
        problems.push(`rules/ads.json: ${Array.isArray(ads) ? ads.length : "not an array"} blocking rules`);
    }
    if (!Array.isArray(exceptions) || exceptions.length < MIN_ALLOW_RULES) {
        problems.push(`rules/exceptions.json: ${Array.isArray(exceptions) ? exceptions.length : "not an array"} allow rules`);
    }
    if (
        !cosmeticMap ||
        typeof cosmeticMap !== "object" ||
        Object.keys(cosmeticMap).length < MIN_COSMETIC_DOMAINS
    ) {
        problems.push(`rules/cosmetic-map.json: ${cosmeticMap ? Object.keys(cosmeticMap).length : 0} domains`);
    }
    if (cosmeticCss.length < MIN_COSMETIC_CSS_BYTES) {
        problems.push(`content/cosmetic.css: ${cosmeticCss.length} bytes`);
    }

    if (problems.length > 0) {
        console.error("[build] FATAL: artifacts look broken (empty or truncated):");
        for (const problem of problems) {
            console.error(`  - ${problem}`);
        }
        console.error("[build] Refusing to pack a build without rules. Run: npm run convert");
        process.exit(1);
    }

    console.log(
        `[build] artifacts ok: ${ads.length} block + ${exceptions.length} allow, ` +
        `${Object.keys(cosmeticMap).length} domains, ${cosmeticCss.length} bytes of CSS`
    );
}

// ------------------------------------------------------------
// Утилиты
// ------------------------------------------------------------

/**
 * Читает manifest.json из корня проекта.
 *
 * @returns {any} распарсенный манифест (используется поле version)
 */
function readManifest() {
    const manifestPath = path.join(ROOT, "manifest.json");
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
}

/**
 * Пересоздаёт папку dist/: удаляет старую сборку и создаёт пустую.
 *
 * @returns {void} ничего не возвращает
 */
function cleanDist() {
    if (fs.existsSync(DIST)) {
        fs.rmSync(DIST, { recursive: true, force: true });
    }
    fs.mkdirSync(DIST, { recursive: true });
}

/**
 * Рекурсивно копирует файл или папку в dist/, пропуская EXCLUDE_FROM_DIST.
 *
 * @param {string} src - абсолютный путь к источнику
 * @param {string} dest - абсолютный путь назначения
 * @param {string} relPath - путь относительно корня для проверки исключений
 * @returns {void} ничего не возвращает
 */
function copyRecursive(src, dest, relPath) {
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
        fs.mkdirSync(dest, { recursive: true });
        for (const child of fs.readdirSync(src)) {
            const childRel = relPath ? `${relPath}/${child}` : child;
            if (EXCLUDE_FROM_DIST.has(childRel)) {
                console.log(`[build]   - ${childRel} (runtime does not use it)`);
                continue;
            }
            copyRecursive(path.join(src, child), path.join(dest, child), childRel);
        }
    } else {
        fs.copyFileSync(src, dest);
    }
}

// ------------------------------------------------------------
// Основные шаги
// ------------------------------------------------------------

/**
 * Копирует всё из INCLUDE в dist/, пропуская отсутствующие элементы.
 *
 * @returns {void} ничего не возвращает
 */
function copyFiles() {
    console.log("[build] copying files to dist/");

    for (const item of INCLUDE) {
        const src = path.join(ROOT, item);
        const dest = path.join(DIST, item);

        if (!fs.existsSync(src)) {
            console.warn(`[build] WARNING: missing ${item}, skipping`);
            continue;
        }

        copyRecursive(src, dest, item);
        console.log(`[build]   + ${item}`);
    }
}

/**
 * Рекурсивно добавляет содержимое папки в JSZip-архив.
 *
 * @param {string} folderPath - абсолютный путь к папке на диске
 * @param {JSZip} zipFolder - папка внутри архива, куда складывать файлы
 * @returns {void} ничего не возвращает
 */
function addFolderToZip(folderPath, zipFolder) {
    for (const entry of fs.readdirSync(folderPath)) {
        const fullPath = path.join(folderPath, entry);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
            const subFolder = zipFolder.folder(entry);
            addFolderToZip(fullPath, subFolder);
        } else {
            zipFolder.file(entry, fs.readFileSync(fullPath));
        }
    }
}

/**
 * Упаковывает dist/ в ZIP-архив в корне проекта.
 *
 * Использует JSZip с DEFLATE (уровень 9) и пишет архив
 * erridyum_adblocker-<version>.zip рядом с manifest.json.
 *
 * @param {string} version - версия из manifest.json для имени архива
 * @returns {Promise<void>} завершается после записи ZIP-файла
 */
async function packZip(version) {
    const zipName = `erridyum_adblocker-${version}.zip`;
    const zipPath = path.join(ROOT, zipName);

    console.log(`[build] packing ${zipName}`);

    const zip = new JSZip();
    addFolderToZip(DIST, zip);

    const buffer = await zip.generateAsync({
        type: "nodebuffer",
        compression: "DEFLATE",
        compressionOptions: { level: 9 }
    });

    fs.writeFileSync(zipPath, buffer);

    const sizeKb = (buffer.length / 1024).toFixed(0);
    console.log(`[build] ZIP created: ${zipName} (${sizeKb} KB)`);
}

// ------------------------------------------------------------
// main
// ------------------------------------------------------------

/**
 * Точка входа сборки: проверки, копирование в dist/ и упаковка в ZIP.
 *
 * Читает manifest.json, проверяет версии и артефакты, затем пересоздаёт
 * dist/, копирует туда INCLUDE и упаковывает результат.
 *
 * @returns {Promise<void>} завершается после создания ZIP
 */
async function main() {
    checkRequiredFiles();

    const manifest = readManifest();
    console.log(`[build] building erridyum_adblocker v${manifest.version}`);

    checkVersions(manifest.version);
    checkArtifacts();

    cleanDist();
    copyFiles();
    await packZip(manifest.version);

    console.log(`[build] done. output: dist/ and root folder`);
}

main().catch((e) => {
    console.error("[build] failed:", e);
    process.exit(1);
});