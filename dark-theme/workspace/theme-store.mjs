/** Read, persist, and subscribe to the theme preference through an injected Chrome storage adapter. */

export const THEME_STORAGE_KEY = "curiusTheme";
/** @typedef {'light' | 'dark'} Theme */
/** @param {unknown} value @returns {value is Theme} */
export function isTheme(value) { return value === "light" || value === "dark"; }

/** @param {{area: ChromeStorageArea, changes: ChromeStorageChanges,
 * lastError: () => {message?: string} | undefined}} dependencies */
export function createThemeStore({ area, changes, lastError }) {
  return {
    /** @returns {Promise<Theme | null>} */
    read() {
      return new Promise((resolve, reject) => {
        area.get(THEME_STORAGE_KEY, (data) => {
          if (lastError()) reject(new Error("Could not read your theme preference."));
          else resolve(isTheme(data[THEME_STORAGE_KEY]) ? data[THEME_STORAGE_KEY] : null);
        });
      });
    },
    /** @param {Theme} theme @returns {Promise<void>} */
    write(theme) {
      return new Promise((resolve, reject) => {
        area.set({ [THEME_STORAGE_KEY]: theme }, () => {
          if (lastError()) reject(new Error("Theme changed for this tab, but the preference could not be saved."));
          else resolve();
        });
      });
    },
    /** @param {(theme: Theme) => void} listener */
    subscribe(listener) {
      changes.addListener((updates, areaName) => {
        if (areaName === "local" && THEME_STORAGE_KEY in updates) {
          const value = updates[THEME_STORAGE_KEY].newValue;
          listener(isTheme(value) ? value : "dark");
        }
      });
    },
  };
}
