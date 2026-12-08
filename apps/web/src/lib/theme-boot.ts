/** localStorage key for an explicit light/dark choice (absent = follow the system setting). */
export const THEME_STORAGE_KEY = "before-theme";

/**
 * Runs in <head> before paint. Always resolves the theme to <html data-theme="light|dark">:
 * the stored choice if there is one, else prefers-color-scheme. A reload never flashes the wrong
 * theme, and CSS / JS can read one attribute. Without JS the media query in globals.css still works.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark")t=window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;}catch(e){}})();`;
