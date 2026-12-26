/* ============================================================
   Ресайз скриншотов для Chrome Web Store.

   Что делает:
   - Берёт все PNG из store-assets/raw/
   - Приводит каждый к размеру 1280×800
   - Кладёт результат в store-assets/

   Логика ресайза:
   - Обрезаем по пропорциям 1280×800 (16:10) из центра
   - Растягиваем результат до точного размера 1280×800

   Chrome Web Store требует ТОЧНЫЕ размеры. Никаких «примерно похожих».

   Запуск: npm run screenshots
   ============================================================ */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

/** Абсолютный путь к текущему файлу (tools/resize-screenshots.js). */
const __filename = fileURLToPath(import.meta.url);

/** Абсолютный путь к папке tools/. */
const __dirname = path.dirname(__filename);

/** Абсолютный путь к корню проекта. */
const ROOT = path.join(__dirname, "..");

/** Абсолютный путь к папке store-assets/raw с исходными PNG. */
const RAW_DIR = path.join(ROOT, "store-assets", "raw");

/** Абсолютный путь к папке store-assets/ с готовыми скриншотами. */
const OUT_DIR = path.join(ROOT, "store-assets");

/** Требуемая Chrome Web Store ширина скриншота. */
const TARGET_WIDTH = 1280;

/** Требуемая Chrome Web Store высота скриншота. */
const TARGET_HEIGHT = 800;

/**
 * Ресайзит один скриншот до 1280×800.
 *
 * Читает store-assets/raw/<file>, обрезает по центру (fit: cover)
 * и пишет PNG в store-assets/<file>.
 *
 * @param {string} file - имя PNG-файла в store-assets/raw
 * @returns {Promise<void>} завершается после записи результата
 */
async function processOne(file) {
    const srcPath = path.join(RAW_DIR, file);
    const outPath = path.join(OUT_DIR, file);

    const image = sharp(srcPath);
    const meta = await image.metadata();

    console.log(`[screenshots] ${file}: ${meta.width}×${meta.height}`);

    await image
        .resize(TARGET_WIDTH, TARGET_HEIGHT, {
            fit: "cover",
            position: "center"
        })
        .png()
        .toFile(outPath);

    console.log(`[screenshots]   → ${TARGET_WIDTH}×${TARGET_HEIGHT}`);
}

/**
 * Точка входа: обрабатывает все PNG из store-assets/raw.
 *
 * Если папки raw/ нет или в ней нет PNG — завершает процесс с кодом 1.
 *
 * @returns {Promise<void>} завершается после обработки всех файлов
 */
async function main() {
    if (!fs.existsSync(RAW_DIR)) {
        fs.mkdirSync(RAW_DIR, { recursive: true });
        console.error(`[screenshots] created ${RAW_DIR}`);
        console.error(`[screenshots] put PNG files there and rerun npm run screenshots`);
        process.exit(1);
    }

    const files = fs.readdirSync(RAW_DIR).filter((f) => f.endsWith(".png"));

    if (files.length === 0) {
        console.error(`[screenshots] no PNG files in ${RAW_DIR}`);
        process.exit(1);
    }

    fs.mkdirSync(OUT_DIR, { recursive: true });

    console.log(`[screenshots] processing ${files.length} file(s)`);

    for (const file of files) {
        await processOne(file);
    }

    console.log(`[screenshots] done. output: store-assets/`);
}

main().catch((e) => {
    console.error("[screenshots] failed:", e);
    process.exit(1);
});