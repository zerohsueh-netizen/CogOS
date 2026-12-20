// Deterministic {{KEY}} placeholder renderer for CogOS templates. Zero dependencies.
export function renderTemplate(text, values = {}) {
  return String(text).replace(/\{\{([A-Z0-9_]+)\}\}/g, (match, key) => {
    if (Object.prototype.hasOwnProperty.call(values, key) && values[key] !== undefined && values[key] !== null) {
      return typeof values[key] === 'string' ? values[key] : JSON.stringify(values[key]);
    }
    return match;
  });
}

export function findUnresolvedPlaceholders(text) {
  return [...new Set([...String(text).matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]))].sort();
}
