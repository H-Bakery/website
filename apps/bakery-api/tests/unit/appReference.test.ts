/**
 * Bestell-Nr. A-XXXX einer App-Bestellung ist eindeutig: bei einer Kollision
 * wird neu gewürfelt (Review #274, früher in `kundenApp.test.ts`; TASK-111 T3b).
 */
import { uniqueAppReference } from '../../src/services/eingang.service'

describe('uniqueAppReference', () => {
  it('würfelt bei einer Kollision neu', async () => {
    const vergeben = new Set(['A-AAAA', 'A-BBBB'])
    const folge = ['A-AAAA', 'A-BBBB', 'A-CCCC']
    const ref = await uniqueAppReference(
      async (r) => vergeben.has(r),
      () => folge.shift() as string
    )
    expect(ref).toBe('A-CCCC')
  })

  it('gibt nach zu vielen Kollisionen auf', async () => {
    await expect(
      uniqueAppReference(
        async () => true,
        () => 'A-AAAA'
      )
    ).rejects.toThrow()
  })
})
