// Minimal flat-config ESLint for rules Biome doesn't cover.
// Biome handles formatting and most lint rules.
//
// The actual config lives in @cognikit/eslint-config so every package in the
// monorepo (and external consumers of the workspace) shares one definition.

import aiKitConfig from '@cognikit/eslint-config';

export default [...aiKitConfig, { ignores: ['eslint.config.mjs'] }];
