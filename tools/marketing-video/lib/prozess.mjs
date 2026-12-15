// Externe Programme mit Zeitgrenze starten (ffmpeg, HyperFrames). Haengt ein Prozess, wird er
// hart beendet (SIGKILL) und es gibt eine deutsche Fehlermeldung statt eines stehenden Aufrufs.

import { spawnSync } from 'node:child_process'

export const ZEIT_RENDER_MS = 10 * 60 * 1000
export const ZEIT_FFMPEG_MS = 2 * 60 * 1000

export function laufe(
  name,
  befehl,
  args,
  { timeoutMs, env, maxBuffer = 64 * 1024 * 1024 } = {}
) {
  const r = spawnSync(befehl, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    killSignal: 'SIGKILL',
    maxBuffer,
    env: env ?? process.env,
  })
  if (r.error) {
    if (r.error.code === 'ETIMEDOUT') {
      throw new Error(
        `${name}: Zeitgrenze von ${Math.round(
          timeoutMs / 1000
        )} s überschritten, Prozess beendet.`
      )
    }
    if (r.error.code === 'ENOENT') {
      throw new Error(`${name}: Programm "${befehl}" nicht gefunden.`)
    }
    throw new Error(`${name}: nicht startbar (${r.error.message}).`)
  }
  if (r.status !== 0) {
    throw new Error(
      `${name} fehlgeschlagen (Exit ${r.status ?? r.signal}):\n${
        r.stdout ?? ''
      }\n${r.stderr ?? ''}`.trimEnd()
    )
  }
  return r
}
