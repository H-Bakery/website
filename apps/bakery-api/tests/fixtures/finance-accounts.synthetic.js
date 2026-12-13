/** Erfundenes Beispiel für den Kontostandexport und die Buchungen. */
function syntheticBalances() {
  return {
    schema_version: 1,
    generated_at: '2026-02-13T07:00:00Z',
    accounts: {
      ksk: {
        institute: 'ksk',
        transactions: 4,
        first_booking: '2025-12-30',
        last_booking: '2026-02-09',
        balance: -234.56,
        as_of: '2026-02-09',
        history: [
          { date: '2025-12-30', balance: 1234.56 },
          { date: '2026-01-08', balance: 1334.66 },
          { date: '2026-02-09', balance: -234.56 },
        ],
        checks: {
          ok: 2,
          mismatches: [
            {
              date: '2026-02-09',
              reported: -234.56,
              computed: -12.34,
              diff: -222.22,
            },
          ],
        },
        source: 'internes-testdokument.csv',
        own_iban: 'VERTRAULICHES-TESTFELD',
      },
      bank1saar: {
        institute: 'bank1saar',
        transactions: 1,
        first_booking: '2026-02-08',
        last_booking: '2026-02-08',
        balance: 456.78,
        as_of: '2026-02-10',
        history: [{ date: '2026-02-08', balance: 456.78 }],
        checks: { ok: 1, mismatches: [] },
      },
    },
  }
}

function syntheticBookings() {
  return [
    ['2025-12-30', 1234.56, 'ksk', 'beispiel_einnahme'],
    ['2026-01-08', 100.1, 'ksk', 'beispiel_einnahme'],
    ['2026-02-07', -20.23, 'ksk', 'beispiel_ausgabe'],
    ['2026-02-09', -50.2, 'ksk', 'umbuchung_intern'],
    ['2026-02-08', 50.2, 'bank1saar', 'umbuchung_intern'],
  ].map(([date, amount, account, category], index) => ({
    id: `face00000000000${index}`,
    booking_date: date,
    amount,
    source: `${account}/synthetische-buchung.csv`,
    classification: { category },
    counterparty: 'Beispiel Betrieb',
  }))
}

module.exports = { syntheticBalances, syntheticBookings }
