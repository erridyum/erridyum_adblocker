/* ============================================================
   ESLint (flat config).

   Что проверяем:
   - no-undef: опечатки в именах функций между content-файлами.
     Content scripts — классические скрипты в общем глобальном
     контексте, поэтому чужие имена объявлены как globals только
     в тех файлах, где они используются. Файлы, которые эти имена
     объявляют, помечены комментарием /* exported *\/.
   - no-unused-vars: мёртвые переменные и импорты.
   - eqeqeq, no-var, prefer-const: базовые правила без форматирования.

   Что не проверяем:
   - стиль и форматирование (Prettier не используем);
   - no-implicit-globals: в content scripts объявления верхнего
     уровня — это намеренный общий контекст.

   Группы файлов:
   - background/, shared/, popup/ — ESM, браузерные глобалы + chrome;
   - content/ — классические скрипты, общий контекст;
   - tools/, store-descriptions/generate.js — Node.
   ============================================================ */

import js from "@eslint/js";
import globals from "globals";

const BROWSER_EXT = {
    ...globals.browser,
    chrome: "readonly"
};

export default [
    {
        ignores: [
            "dist/**",
            "node_modules/**",
            "rules/**",
            "lists/**",
            "_metadata/**",
            ".idea/**",
            "*.zip"
        ]
    },
    js.configs.recommended,
    {
        files: [
            "background/**/*.js",
            "shared/**/*.js",
            "popup/**/*.js",
            "pages/**/*.js"
        ],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: BROWSER_EXT
        }
    },
    {
        files: ["content/**/*.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "script",
            globals: BROWSER_EXT
        }
    },
    {
        files: ["content/lib/inject-css.js"],
        languageOptions: {
            globals: {
                state: "readonly",
                revalidateHidden: "readonly"
            }
        }
    },
    {
        files: ["content/lib/spa.js"],
        languageOptions: { globals: { refreshSelectors: "readonly" } }
    },
    {
        files: ["content/lib/ad-markers.js"],
        languageOptions: {
            globals: {
                isStructuralElement: "readonly",
                isInsidePlayer: "readonly",
                containsPlayerDeep: "readonly",
                collectShadowHosts: "readonly",
                shadowHasPlayer: "readonly",
                playerShadowHosts: "readonly"
            }
        }
    },
    {
        files: ["content/lib/observer.js"],
        languageOptions: {
            globals: {
                state: "readonly",
                hideAdInElement: "readonly",
                containsPlayerDeep: "readonly",
                scanForPlayerShadowHosts: "readonly"
            }
        }
    },
    {
        files: ["content/lib/picker.js"],
        languageOptions: {
            globals: {
                isStructuralElement: "readonly",
                containsPlayerDeep: "readonly"
            }
        }
    },
    {
        files: ["content/domain-cosmetic.js"],
        languageOptions: {
            globals: {
                refreshSelectors: "readonly",
                watchUrlChanges: "readonly",
                startAutoSkip: "readonly",
                startAdMarkerHiding: "readonly",
                startObserver: "readonly"
            }
        }
    },
    {
        files: ["tools/**/*.js", "store-descriptions/generate.js"],
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            globals: {
                ...globals.node
            }
        }
    },
    {
        rules: {
            "no-empty": ["error", { allowEmptyCatch: true }],
            "no-unused-vars": ["error", { caughtErrors: "none" }],
            eqeqeq: ["error", "smart"],
            "no-var": "error",
            "prefer-const": "error"
        }
    }
];
