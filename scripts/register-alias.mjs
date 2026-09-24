/** Installs the `@/*` resolver. Used as `node --import ./scripts/register-alias.mjs`. */
import { register } from 'node:module';

register('./alias-hooks.mjs', import.meta.url);
