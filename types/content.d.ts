/* ============================================================
   Дополнения типов для content scripts.

   Content scripts выполняются в изолированном мире, но используют
   объект window: флаги, установленные на странице.
   ============================================================ */

interface Window {
    /** spa.js: watcher смены URL уже установлен. */
    __erridyumUrlWatcherInstalled?: boolean;
    /** element-guards.js: guard-функции уже установлены в этом фрейме. */
    __erridyumElementGuardsInstalled?: boolean;
}

/** element-guards.js: структурный элемент, скрывать и выбирать нельзя. */
declare function isStructuralElement(el: Element | null): boolean;

/** element-guards.js: элемент находится внутри плеера. */
declare function isInsidePlayer(el: Element): boolean;

/** element-guards.js: внутри элемента есть плеер. */
declare function containsPlayerDeep(el: Element | null): boolean;

/** element-guards.js: все shadow-хосты в поддереве. */
declare function collectShadowHosts(
    root: ParentNode | null,
    depth: number,
    out: Element[]
): Element[];

/** element-guards.js: в root или вложенных shadow root есть плеер. */
declare function shadowHasPlayer(
    root: ParentNode | null,
    depth?: number
): boolean;

/** element-guards.js: shadow-хосты, внутри которых найден плеер. */
declare const playerShadowHosts: Set<Element>;
