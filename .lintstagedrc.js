export default {
  '*.{ts,tsx,js,jsx,mjs,cjs}': [
    'biome format --write --no-errors-on-unmatched',
    'biome lint --write --no-errors-on-unmatched',
  ],
  '*.{json,jsonc,md,yml,yaml}': ['biome format --write --no-errors-on-unmatched'],
};
