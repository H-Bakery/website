/**
 * Der **eine** Weg, auf dem geteilter Code (`extern.routes.ts`,
 * `extern-auth.service.ts`) an die Box-Vorgaben kommt (TASK-111).
 *
 * `build.mjs` setzt beim Bündel der VM `__BAKERY_VM__ = true`. Dann ist der
 * `require` unten ein toter Zweig: esbuild nimmt `routes/extern-box-defaults.ts`
 * (und damit alle Modelle der Box) nicht ins Bündel auf. Der Build prüft das
 * zusätzlich an der Liste der Quelldateien in `vm.js`. Auf der Box und in den
 * Tests ist `__BAKERY_VM__` nicht definiert.
 */
declare const __BAKERY_VM__: boolean | undefined

export function boxDefaults(): typeof import('../routes/extern-box-defaults') {
  if (typeof __BAKERY_VM__ === 'undefined' || !__BAKERY_VM__) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('../routes/extern-box-defaults')
  }
  throw new Error('Die Vorgaben der Box gibt es auf der VM nicht.')
}
