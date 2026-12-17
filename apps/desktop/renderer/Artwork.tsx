export function Brand() {
  return (
    <div className="brand">
      <svg viewBox="0 0 32 32" width="25" height="25" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#315fea" />
        <path fill="white" d="M5 7h7l15 18h-7zM5 25l6-8 3.5 4.3L12 25z" />
        <path fill="#b1ddff" d="M27 7h-7l-3 4.2 3.5 4.1z" />
      </svg>
      X-Builder
    </div>
  )
}

export function Illustration() {
  return (
    <svg className="illustration" viewBox="0 0 320 210" fill="none" aria-hidden="true">
      <defs>
        <pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse">
          <circle cx="6" cy="6" r="1" fill="#bacafa" />
        </pattern>
        <linearGradient id="sheet" x2=".5" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset="1" stopColor="#f6f9ff" />
        </linearGradient>
      </defs>
      <rect x="2" y="21" width="316" height="162" rx="60" fill="url(#dots)" />
      <g strokeLinecap="round" strokeLinejoin="round">
        <g transform="rotate(-14 103 109)">
          <rect x="38" y="45" width="108" height="126" rx="11" fill="#edf3ff" stroke="#b7cafb" />
          <path d="M56 66h36M56 80h58M56 90h44M56 100h54M56 110h54" stroke="#9bb6f5" strokeWidth="4" />
          <path d="M57 146v-15l6 8 6-8v15m6-6 4 5 4-5m-4 4v-13" stroke="#547fe9" strokeWidth="2.5" />
        </g>
        <g transform="rotate(14 222 109)">
          <rect x="174" y="45" width="108" height="126" rx="11" fill="#eff5ff" stroke="#b7cafb" />
          <path d="M251 63c-7 0-4 10-8 10 4 0 1 10 8 10m7-20c7 0 4 10 8 10-4 0-1 10-8 10" stroke="#547fe9" strokeWidth="2.5" />
          <path d="M203 100h62v51h-62zM203 112h62m-62 13h62m-62 13h62m-43-38v51m21 0v-51" stroke="#a5bef8" strokeWidth="1.6" />
        </g>
        <g className="cover-sheet">
          <rect x="93" y="19" width="134" height="169" rx="12" fill="url(#sheet)" stroke="#9eb8fa" strokeWidth="1.5" />
          <path d="M110 38h38m-38 10h76" stroke="#bdcef8" strokeWidth="4" />
          <path d="M160 84v10m0 30v9m-16-24h-23v23m55-23h23v23" stroke="#668feb" strokeWidth="1.8" />
          <rect x="139" y="68" width="42" height="16" rx="8" fill="#315fea" />
          <path d="m160 93 17 16-17 16-17-16z" fill="#d9e6ff" stroke="#4f80f0" strokeWidth="1.6" />
          <g fill="#e1ebff" stroke="#6995f2" strokeWidth="1.6">
            <rect x="108" y="132" width="26" height="16" rx="4" />
            <rect x="186" y="132" width="26" height="16" rx="4" />
          </g>
          <rect x="147" y="132" width="26" height="16" rx="4" fill="#315fea" />
          <path d="M108 169h104" stroke="#deE7fc" strokeWidth="2" />
        </g>
      </g>
    </svg>
  )
}
