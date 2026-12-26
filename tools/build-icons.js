/* ============================================================
   Нарезка иконок расширения.

   Два исходника в assets/:
   - assets/icon-source.png       — полная иконка (с текстом), для 128 и store
   - assets/icon-source-small.png — упрощённая (только символ), для 16, 32, 48

   Размеры:
   - icons/icon16.png       из малого исходника (fallback — полный)
   - icons/icon32.png       из малого исходника (fallback — полный)
   - icons/icon48.png       из малого исходника (fallback — полный)
   - icons/icon128.png      из assets/icon-source.png

   Если малого исходника нет или он совпадает с полным, скрипт
   предупреждает и режет 16/32/48 из полного: результат тот же,
   но без молчаливого расхождения с комментариями.

   Плюс отдельно для Chrome Web Store:
   - icons/store-icon-128.png — 128×128, из полного исходника,
     с внутренней картинкой 96×96 по центру (по спеке Google)

   Запуск: npm run icons
   ============================================================ */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/** Абсолютный путь к текущему файлу (tools/build-icons.js). */
const __filename = fileURLToPath(import.meta.url);

/** Абсолютный путь к папке tools/. */
const __dirname = path.dirname(__filename);

/** Абсолютный путь к корню проекта. */
const ROOT = path.join(__dirname, "..");

/** Абсолютный путь к папке icons/ с готовыми иконками. */
const OUT_DIR = path.join(ROOT, "icons");

/** Абсолютный путь к папке assets/ с исходниками. */
const ASSETS_DIR = path.join(ROOT, "assets");

/** Полный исходник иконки (с текстом) — для 128 и store-иконки. */
const SOURCE_FULL = path.join(ASSETS_DIR, "icon-source.png");

/** Упрощённый исходник (только символ) — для 16, 32 и 48. */
const SOURCE_SMALL = path.join(ASSETS_DIR, "icon-source-small.png");

/** Размеры, которые режутся из упрощённого исходника (128 — из полного). */
const SMALL_SIZES = [16, 32, 48];

/**
 * Считает SHA-256 хеш файла.
 *
 * @param {string} file - абсолютный путь к файлу
 * @returns {string} хеш в hex-представлении
 */
function sha256(file) {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

/**
 * Ресайзит изображение до квадрата size×size и сохраняет его в PNG.
 *
 * Использует sharp: картинка вписывается в квадрат (fit: contain),
 * свободное место заполняется прозрачным фоном.
 *
 * @param {string} source - абсолютный путь к исходному изображению
 * @param {number} size - сторона квадрата в пикселях
 * @param {string} outPath - абсолютный путь для сохранения PNG
 * @returns {Promise<void>} завершается после записи файла
 */
async function resizeTo(source, size, outPath) {
    await sharp(source)
        .resize(size, size, {
            fit: "contain",
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toFile(outPath);
}

/**
 * Точка входа: нарезает иконки расширения и иконку для Chrome Web Store.
 *
 * Читает исходники из assets/, пишет PNG в icons/. Если полного исходника
 * нет — завершает процесс с кодом 1; если нет малого — режет 16/32/48
 * из полного с предупреждением.
 *
 * @returns {Promise<void>} завершается после генерации всех иконок
 */
async function main() {
    if (!fs.existsSync(SOURCE_FULL)) {
        console.error(`[icons] not found: ${SOURCE_FULL}`);
        process.exit(1);
    }

    // Малый исходник необязателен: если его нет, 16/32/48 режутся
    // из полного. Если он совпадает с полным — предупреждаем, что
    // «упрощённой» иконки фактически нет.
    let smallSource = SOURCE_SMALL;

    if (!fs.existsSync(SOURCE_SMALL)) {
        console.warn(`[icons] not found: ${SOURCE_SMALL}, using full source for 16/32/48`);
        smallSource = SOURCE_FULL;
    } else if (sha256(SOURCE_SMALL) === sha256(SOURCE_FULL)) {
        console.warn("[icons] assets/icon-source-small.png is identical to assets/icon-source.png");
        console.warn("[icons] 16/32/48 will be cut from the full icon; replace the small source to simplify them");
    }

    if (!fs.existsSync(OUT_DIR)) {
        fs.mkdirSync(OUT_DIR, { recursive: true });
    }

    console.log(`[icons] generating`);

    // Обычные иконки 16/32/48
    for (const size of SMALL_SIZES) {
        const outPath = path.join(OUT_DIR, `icon${size}.png`);
        await resizeTo(smallSource, size, outPath);
        const origin = path.basename(smallSource);
        console.log(`[icons]   + icon${size}.png (from ${origin})`);
    }

    // 128 — из полного исходника
    const icon128Path = path.join(OUT_DIR, "icon128.png");
    await resizeTo(SOURCE_FULL, 128, icon128Path);
    console.log(`[icons]   + icon128.png (from ${path.basename(SOURCE_FULL)})`);

    // Store-иконка 128×128 с отступами 16px.
    // Внутренняя картинка 96×96 по центру на прозрачном холсте 128×128.
    // Из полного исходника — с текстом.
    const innerBuffer = await sharp(SOURCE_FULL)
        .resize(96, 96, {
            fit: "contain",
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toBuffer();

    const storeIconPath = path.join(OUT_DIR, "store-icon-128.png");
    await sharp({
        create: {
            width: 128,
            height: 128,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 }
        }
    })
        .composite([{ input: innerBuffer, top: 16, left: 16 }])
        .png()
        .toFile(storeIconPath);

    console.log(`[icons]   + store-icon-128.png`);
    console.log(`[icons] done. output: icons/`);
}

main().catch((e) => {
    console.error("[icons] failed:", e);
    process.exit(1);
});