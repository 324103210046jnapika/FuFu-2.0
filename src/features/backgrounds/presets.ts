import type { BackgroundPreset } from './types';

function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

/**
 * Curated offline-safe gallery backgrounds so the photograph reveal layer works
 * immediately with zero external network failures or tainted canvas export errors.
 */
const SUNLIT_ATELIER_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
  <defs>
    <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f2eadc"/>
      <stop offset="52%" stop-color="#ded2be"/>
      <stop offset="100%" stop-color="#b7a68e"/>
    </linearGradient>
    <linearGradient id="sun" x1="0.15" y1="0" x2="0.7" y2="0.9">
      <stop offset="0%" stop-color="#fffdf7" stop-opacity="0.92"/>
      <stop offset="45%" stop-color="#f7ecd8" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#c9b498" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="arch" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#695948" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#483b2e" stop-opacity="0.52"/>
    </linearGradient>
    <linearGradient id="plinth" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#d2c4b0"/>
      <stop offset="55%" stop-color="#e9dfd0"/>
      <stop offset="100%" stop-color="#b09e86"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="1100" fill="url(#wall)"/>
  <path d="M210 1100 V430 C210 210 385 110 560 110 C735 110 910 210 910 430 V1100 Z" fill="url(#arch)"/>
  <path d="M265 1100 V445 C265 255 415 168 560 168 C705 168 855 255 855 445 V1100 Z" fill="#efe6d6"/>
  <polygon points="120,0 640,0 1260,1100 540,1100" fill="url(#sun)"/>
  <ellipse cx="1140" cy="790" rx="180" ry="38" fill="#5b4d3e" fill-opacity="0.18"/>
  <rect x="980" y="540" width="290" height="560" rx="4" fill="url(#plinth)"/>
  <ellipse cx="1125" cy="495" rx="74" ry="96" fill="#8b6b4a"/>
  <ellipse cx="1108" cy="472" rx="42" ry="64" fill="#b48f68" fill-opacity="0.55"/>
  <path d="M1125 405 C1105 320 1030 245 965 205" stroke="#53493b" stroke-width="5" fill="none" stroke-linecap="round"/>
  <path d="M1125 405 C1165 305 1235 235 1300 185" stroke="#53493b" stroke-width="4.5" fill="none" stroke-linecap="round"/>
  <path d="M1125 405 C1128 290 1110 205 1132 130" stroke="#53493b" stroke-width="4" fill="none" stroke-linecap="round"/>
  <ellipse cx="1015" cy="245" rx="34" ry="13" transform="rotate(-32 1015 245)" fill="#6d6e58"/>
  <ellipse cx="1065" cy="295" rx="30" ry="12" transform="rotate(-18 1065 295)" fill="#7d7e65"/>
  <ellipse cx="1235" cy="240" rx="34" ry="13" transform="rotate(28 1235 240)" fill="#6d6e58"/>
  <ellipse cx="1128" cy="185" rx="15" ry="36" transform="rotate(8 1128 185)" fill="#7d7e65"/>
</svg>
`);

const BOTANICAL_LIGHT_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0.8" y2="1">
      <stop offset="0%" stop-color="#f7f2e8"/>
      <stop offset="55%" stop-color="#dfd7c6"/>
      <stop offset="100%" stop-color="#9c9984"/>
    </linearGradient>
    <radialGradient id="flare" cx="0.72" cy="0.24" r="0.55">
      <stop offset="0%" stop-color="#fffdf6" stop-opacity="0.95"/>
      <stop offset="50%" stop-color="#f3e6cf" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#d7ccb8" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1100" fill="url(#sky)"/>
  <rect width="1600" height="1100" fill="url(#flare)"/>
  <g fill="#424a38" fill-opacity="0.78">
    <path d="M180 1100 Q340 720 620 420" stroke="#363d2d" stroke-width="10" fill="none"/>
    <path d="M350 1100 Q540 780 910 380" stroke="#363d2d" stroke-width="8" fill="none"/>
    <ellipse cx="385" cy="645" rx="95" ry="36" transform="rotate(-38 385 645)"/>
    <ellipse cx="515" cy="525" rx="108" ry="38" transform="rotate(-48 515 525)"/>
    <ellipse cx="620" cy="410" rx="88" ry="32" transform="rotate(-35 620 410)"/>
    <ellipse cx="640" cy="680" rx="102" ry="36" transform="rotate(-24 640 680)"/>
    <ellipse cx="780" cy="535" rx="112" ry="38" transform="rotate(-42 780 535)"/>
    <ellipse cx="910" cy="390" rx="90" ry="30" transform="rotate(-30 910 390)"/>
    <ellipse cx="1040" cy="620" rx="84" ry="28" transform="rotate(24 1040 620)" fill-opacity="0.5"/>
    <ellipse cx="1180" cy="760" rx="110" ry="36" transform="rotate(18 1180 760)" fill-opacity="0.4"/>
  </g>
</svg>
`);

const COASTAL_HORIZON_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f3ece0"/>
      <stop offset="56%" stop-color="#e5d7c3"/>
      <stop offset="100%" stop-color="#d5bfa6"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7c878f"/>
      <stop offset="48%" stop-color="#5d6870"/>
      <stop offset="100%" stop-color="#3e474e"/>
    </linearGradient>
    <linearGradient id="sand" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d7c9b6"/>
      <stop offset="100%" stop-color="#b4a28b"/>
    </linearGradient>
  </defs>
  <rect width="1600" height="580" fill="url(#sky)"/>
  <circle cx="1090" cy="330" r="105" fill="#fffaf0" fill-opacity="0.86"/>
  <rect y="560" width="1600" height="270" fill="url(#sea)"/>
  <ellipse cx="1090" cy="645" rx="220" ry="18" fill="#f7e6ce" fill-opacity="0.45"/>
  <path d="M0 800 Q480 765 960 810 T1600 790 V1100 H0 Z" fill="url(#sand)"/>
  <path d="M0 798 Q480 764 960 808 T1600 788" stroke="#f6f1e8" stroke-width="5" stroke-opacity="0.65" fill="none"/>
</svg>
`);

const EVENING_COLONNADE_URL = svgToDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1100" viewBox="0 0 1600 1100">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#2c303a"/>
      <stop offset="60%" stop-color="#1d2027"/>
      <stop offset="100%" stop-color="#121419"/>
    </linearGradient>
    <radialGradient id="lamp1" cx="0.32" cy="0.42" r="0.32">
      <stop offset="0%" stop-color="#f5d5a7" stop-opacity="0.82"/>
      <stop offset="45%" stop-color="#c99b63" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#1d2027" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="lamp2" cx="0.72" cy="0.46" r="0.28">
      <stop offset="0%" stop-color="#f0cca0" stop-opacity="0.68"/>
      <stop offset="50%" stop-color="#b58958" stop-opacity="0.2"/>
      <stop offset="100%" stop-color="#1d2027" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1600" height="1100" fill="url(#bg)"/>
  <rect width="1600" height="1100" fill="url(#lamp1)"/>
  <rect width="1600" height="1100" fill="url(#lamp2)"/>
  <g fill="#0e1015" fill-opacity="0.78">
    <rect x="130" y="90" width="95" height="1010"/>
    <rect x="490" y="90" width="95" height="1010"/>
    <rect x="960" y="90" width="95" height="1010"/>
    <rect x="1340" y="90" width="95" height="1010"/>
  </g>
  <circle cx="512" cy="462" r="24" fill="#fff3dc" fill-opacity="0.92"/>
  <circle cx="1152" cy="506" r="20" fill="#ffe9c7" fill-opacity="0.86"/>
</svg>
`);

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'sunlit-atelier',
    name: 'Sunlit Atelier',
    subtitle: 'Warm travertine & arch light',
    thumbnailUrl: SUNLIT_ATELIER_URL,
    imageUrl: SUNLIT_ATELIER_URL,
  },
  {
    id: 'botanical-light',
    name: 'Conservatory',
    subtitle: 'Olive foliage & morning flare',
    thumbnailUrl: BOTANICAL_LIGHT_URL,
    imageUrl: BOTANICAL_LIGHT_URL,
  },
  {
    id: 'coastal-horizon',
    name: 'Coastal Dusk',
    subtitle: 'Calm sea & warm shoreline',
    thumbnailUrl: COASTAL_HORIZON_URL,
    imageUrl: COASTAL_HORIZON_URL,
  },
  {
    id: 'evening-colonnade',
    name: 'Evening Colonnade',
    subtitle: 'Amber gallery sconces',
    thumbnailUrl: EVENING_COLONNADE_URL,
    imageUrl: EVENING_COLONNADE_URL,
  },
];

export function getBackgroundPreset(id: string): BackgroundPreset | undefined {
  return BACKGROUND_PRESETS.find((preset) => preset.id === id);
}
