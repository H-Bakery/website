import { client } from './api'

/** Lädt ein PDF mit der Anmeldung und öffnet den Speichern-Dialog des Browsers. */
export async function downloadPdf(path: string, fallbackName: string) {
  const { blob, filename } = await client.download(path)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename ?? fallbackName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
