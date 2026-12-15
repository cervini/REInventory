let cachedIcons = null;
let loadPromise = null;

export function getCachedIcons() {
  return cachedIcons;
}

export function loadIcons() {
  if (cachedIcons) {
    return Promise.resolve(cachedIcons);
  }
  if (!loadPromise) {
    loadPromise = import('../../assets/icons').then((module) => {
      cachedIcons = module.icons;
      return cachedIcons;
    });
  }
  return loadPromise;
}
