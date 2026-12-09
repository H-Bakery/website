import { ApiError, apiClient } from '@bakery/shared/data-access'
import { saveBlob } from '../../../../lib/partnerApi'
import { downloadHoursReport } from './stundenmeldungApi'

jest.mock('@bakery/shared/data-access', () => ({
  ...jest.requireActual('@bakery/shared/data-access'),
  apiClient: { getBlob: jest.fn() },
}))
jest.mock('../../../../lib/partnerApi', () => ({ saveBlob: jest.fn() }))

const getBlob = jest.mocked(apiClient.getBlob)
const checksum = 'a'.repeat(64)

beforeEach(() => {
  jest.resetAllMocks()
})

it('überträgt die Prüfsumme der Vorschau und speichert die CSV', async () => {
  const blob = new Blob(['Testwerte'], { type: 'text/csv' })
  const filename = 'stundenmeldung-2027-01.csv'
  getBlob.mockResolvedValue({ blob, filename, contentType: blob.type })

  await downloadHoursReport('2027-01', checksum)

  expect(getBlob).toHaveBeenCalledWith(
    `/api/dienstplan/stundenmeldung.csv?monat=2027-01&pruefsumme=${checksum}`
  )
  expect(saveBlob).toHaveBeenCalledWith(blob, filename)
})

it('gibt einen Prüfsummenkonflikt weiter und speichert keine Datei', async () => {
  const error = new ApiError(
    'Die Stundenmeldung hat sich geändert.',
    409,
    'stundenmeldung_changed'
  )
  getBlob.mockRejectedValue(error)

  await expect(downloadHoursReport('2027-01', checksum)).rejects.toBe(error)
  expect(saveBlob).not.toHaveBeenCalled()
})
