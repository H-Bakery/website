export default function Wheat({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <svg viewBox="0 0 124 40" fill="currentColor">
        <path d="M1 22Q77 22 107 17Q65 25 1 23ZM31 20Q16 18 9 5Q25 9 31 20M51 19Q35 16 28 3Q44 8 51 19M70 18Q54 15 47 2Q63 7 70 18M89 16Q73 14 66 1Q82 5 89 16M108 14Q92 12 85 0Q101 3 108 14M39 25Q25 38 10 39Q22 25 39 25M58 25Q45 37 31 39Q42 25 58 25M77 23Q66 36 51 38Q62 24 77 23M96 21Q86 34 71 36Q82 23 96 21M124 12Q112 22 96 18Q108 10 124 12" />
      </svg>
    </span>
  )
}
