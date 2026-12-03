/* Генератор store-descriptions/<code>.txt.
   Запуск: node store-descriptions/generate.js */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { east } from "./source/east.js";
import { central } from "./source/central.js";
import { west } from "./source/west.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DESCRIPTIONS = { ...east, ...central, ...west };

function buildText(item) {
    const lines = [
        `erridyum AdBlocker — ${item.intro}`,
        "",
        ...item.features.map((feature) => `• ${feature}`),
        "",
        ...item.steps.map((step, index) => `${index + 1}. ${step}`),
        "",
        item.privacy,
        "",
        "GitHub (open source, MIT): https://github.com/erridyum/erridyum_adblocker",
        "Email: erridyum@mail.ru"
    ];
    return lines.join("\n") + "\n";
}

let count = 0;
const blocks = [];

for (const [code, item] of Object.entries(DESCRIPTIONS)) {
    const text = buildText(item);

    fs.writeFileSync(
        path.join(__dirname, `${code}.txt`),
        text,
        "utf8"
    );

    blocks.push(`===== ${code} =====\n${text}`);
    count++;
}

// Сводный файл для кабинета CWS: все 44 текста подряд, чтобы не открывать
// их по одному. В git не входит (gitignore на store-descriptions/*.txt).
fs.writeFileSync(path.join(__dirname, "ALL.txt"), blocks.join("\n"), "utf8");

console.log(`[store-descriptions] generated ${count} files + ALL.txt`);
if (count !== 44) {
    console.error(`[store-descriptions] expected 44 files, got ${count}`);
    process.exit(1);
}
