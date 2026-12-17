/**
 * Handcrafted Toy-Style Vector Illustration System (Pillar 3)
 * - 20 custom layered card artworks (Move / Skill / Attack)
 * - 14 custom enamel-pin collectible relic medallions
 * - Unified HTML builders & lightweight 3D holographic tilt controller
 */

let _svgUid = 0;
function uid(prefix) {
  _svgUid += 1;
  return `${prefix}${_svgUid}`;
}

export const CARD_PALETTES = {
  move:   { bg1: '#e0f7ff', bg2: '#8ee3ff', ring: '#0ea5e9', badge: '#0284c7', label: '移动' },
  skill:  { bg1: '#fef9d9', bg2: '#a7f3d0', ring: '#10b981', badge: '#059669', label: '策略' },
  attack: { bg1: '#ffe5e9', bg2: '#fda4af', ring: '#f43f5e', badge: '#e11d48', label: '破坏' }
};

export const RARITY_META = {
  common: { label: '普通', color: '#94a3b8', gem: '#cbd5e1', glow: 'rgba(148,163,184,0.32)', pips: 1 },
  rare:   { label: '稀有', color: '#0ea5e9', gem: '#38bdf8', glow: 'rgba(56,189,248,0.42)',  pips: 2 },
  epic:   { label: '史诗', color: '#9333ea', gem: '#c084fc', glow: 'rgba(192,132,252,0.50)', pips: 3 }
};

export function cardCategory(c) {
  if (c.kind === 'move') return 'move';
  return c.isAttack ? 'attack' : 'skill';
}

const INK = '#42291e';

// ---------- 20 CUSTOM CARD ILLUSTRATIONS (viewBox 0 0 96 68) ----------
function cardInnerArt(id, g) {
  switch (id) {
    case 'step_2':
      return `
        <path d="M14 54 Q48 44 82 54" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".65"/>
        <path d="M24 44 C32 24 52 24 62 36" fill="none" stroke="#ff9f43" stroke-width="4" stroke-dasharray="5 4" stroke-linecap="round"/>
        <polygon points="66,38 56,37 61,28" fill="#ff9f43" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <g transform="translate(18,30) rotate(-14)">
          <rect x="0" y="10" width="24" height="12" rx="6" fill="#00c2f3" stroke="${INK}" stroke-width="2.5"/>
          <path d="M4 12 C4 4 15 4 17 10 Z" fill="#ffffff" stroke="${INK}" stroke-width="2.2"/>
          <rect x="2" y="18" width="20" height="4" rx="2" fill="#fff8eb"/>
        </g>
        <g transform="translate(52,32) rotate(10)">
          <rect x="0" y="10" width="24" height="12" rx="6" fill="#ff6b8b" stroke="${INK}" stroke-width="2.5"/>
          <path d="M4 12 C4 4 15 4 17 10 Z" fill="#ffffff" stroke="${INK}" stroke-width="2.2"/>
          <rect x="2" y="18" width="20" height="4" rx="2" fill="#fff8eb"/>
        </g>
        <circle cx="74" cy="18" r="11" fill="#ffd426" stroke="${INK}" stroke-width="2.4"/>
        <text x="74" y="22.5" text-anchor="middle" font-size="13" font-weight="900" fill="${INK}">2</text>`;

    case 'step_4':
      return `
        <g opacity=".85">
          <path d="M10 26 L28 26 M8 36 L24 36 M14 46 L30 46" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
          <path d="M12 31 L25 31" stroke="#ffd426" stroke-width="3" stroke-linecap="round"/>
        </g>
        <g transform="translate(26,20) rotate(-10)">
          <path d="M8 14 C12 2 28 2 34 14 L46 18 C52 20 52 30 44 30 L8 30 C3 30 3 20 8 14 Z" fill="url(#${g}a)" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
          <rect x="6" y="25" width="42" height="6" rx="3" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
          <path d="M12 16 C4 10 0 14 4 21 C-2 20 0 26 8 24" fill="#ffffff" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
          <path d="M22 14 L30 14 M24 19 L33 19" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>
        </g>
        <circle cx="78" cy="17" r="11" fill="#ffd426" stroke="${INK}" stroke-width="2.4"/>
        <text x="78" y="21.5" text-anchor="middle" font-size="13" font-weight="900" fill="${INK}">4</text>`;

    case 'remote':
      return `
        <path d="M48 16 C42 10 54 10 48 16" fill="none" stroke="#ff6b8b" stroke-width="2.5"/>
        <path d="M40 13 A11 11 0 0 1 56 13" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M35 9 A17 17 0 0 1 61 9" fill="none" stroke="#ffd426" stroke-width="2.4" stroke-linecap="round"/>
        <rect x="20" y="28" width="44" height="28" rx="13" fill="#fff9ef" stroke="${INK}" stroke-width="2.6"/>
        <rect x="27" y="39" width="12" height="5" rx="2.5" fill="#0ea5e9" stroke="${INK}" stroke-width="1.6"/>
        <rect x="30.5" y="35.5" width="5" height="12" rx="2.5" fill="#0ea5e9" stroke="${INK}" stroke-width="1.6"/>
        <circle cx="51" cy="39" r="3.6" fill="#ff5d8f" stroke="${INK}" stroke-width="1.6"/>
        <circle cx="57" cy="45" r="3.6" fill="#ffd426" stroke="${INK}" stroke-width="1.6"/>
        <g transform="translate(61,15) rotate(12)">
          <rect x="0" y="0" width="22" height="22" rx="5.5" fill="#fffaf0" stroke="${INK}" stroke-width="2.4"/>
          <circle cx="6.5" cy="6.5" r="2.1" fill="#ef4444"/>
          <circle cx="15.5" cy="6.5" r="2.1" fill="${INK}"/>
          <circle cx="11" cy="11" r="2.1" fill="${INK}"/>
          <circle cx="6.5" cy="15.5" r="2.1" fill="${INK}"/>
          <circle cx="15.5" cy="15.5" r="2.1" fill="#ef4444"/>
        </g>`;

    case 'sprint':
      return `
        <path d="M12 50 C20 38 30 40 34 46 C26 56 16 56 12 50 Z" fill="#ff6b35" stroke="${INK}" stroke-width="2"/>
        <path d="M18 48 C22 42 28 44 30 47 C26 52 21 52 18 48 Z" fill="#ffe066"/>
        <g transform="translate(26,22) rotate(-14)">
          <rect x="0" y="0" width="26" height="26" rx="6.5" fill="#fff8eb" stroke="${INK}" stroke-width="2.5"/>
          <circle cx="8" cy="8" r="2.5" fill="#ef4444"/><circle cx="18" cy="18" r="2.5" fill="#ef4444"/>
          <circle cx="13" cy="13" r="2.5" fill="#ef4444"/>
        </g>
        <g transform="translate(52,14) rotate(14)">
          <rect x="0" y="0" width="28" height="28" rx="7" fill="#ffd426" stroke="${INK}" stroke-width="2.5"/>
          <circle cx="8.5" cy="8.5" r="2.5" fill="${INK}"/><circle cx="19.5" cy="8.5" r="2.5" fill="${INK}"/>
          <circle cx="8.5" cy="19.5" r="2.5" fill="${INK}"/><circle cx="19.5" cy="19.5" r="2.5" fill="${INK}"/>
          <circle cx="14" cy="14" r="2.5" fill="#ef4444"/>
        </g>
        <path d="M74 44 L86 38 L82 52 Z" fill="#ffffff" opacity=".85"/>`;

    case 'stay':
      return `
        <ellipse cx="48" cy="54" rx="30" ry="8" fill="#ffffff" opacity=".55"/>
        <ellipse cx="48" cy="54" rx="22" ry="5.5" fill="none" stroke="#0284c7" stroke-width="2.5" stroke-dasharray="5 3"/>
        <path d="M48 10 C35 10 27 20 27 31 C27 44 48 55 48 55 C48 55 69 44 69 31 C69 20 61 10 48 10 Z" fill="#ff6b8b" stroke="${INK}" stroke-width="2.7" stroke-linejoin="round"/>
        <circle cx="48" cy="30" r="11" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
        <rect x="43" y="24" width="4" height="12" rx="2" fill="#0ea5e9"/>
        <rect x="49" y="24" width="4" height="12" rx="2" fill="#0ea5e9"/>
        <ellipse cx="38" cy="19" rx="4" ry="2.2" transform="rotate(-35 38 19)" fill="#ffffff" opacity=".75"/>`;

    case 'teleport':
      return `
        <ellipse cx="48" cy="35" rx="30" ry="22" fill="#4338ca" stroke="${INK}" stroke-width="2.6"/>
        <ellipse cx="48" cy="35" rx="22" ry="15.5" fill="#06b6d4"/>
        <ellipse cx="48" cy="35" rx="14" ry="9.5" fill="#a5f3fc"/>
        <path d="M22 35 C28 18 68 18 74 35" fill="none" stroke="#ffd426" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M26 39 C34 52 62 52 70 39" fill="none" stroke="#f472b6" stroke-width="3" stroke-linecap="round"/>
        <polygon points="48,22 51.5,31 61,34.5 51.5,38 48,47 44.5,38 35,34.5 44.5,31" fill="#ffffff" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="22" cy="18" r="3" fill="#ffd426"/>
        <circle cx="76" cy="50" r="2.6" fill="#ffffff"/>`;

    case 'cash_in':
      return `
        <ellipse cx="48" cy="56" rx="28" ry="6" fill="#059669" opacity=".2"/>
        <g transform="translate(18,22) rotate(-14)">
          <rect x="0" y="0" width="38" height="22" rx="5" fill="#34d399" stroke="${INK}" stroke-width="2.4"/>
          <circle cx="19" cy="11" r="6" fill="#d1fae5" stroke="${INK}" stroke-width="1.8"/>
        </g>
        <g transform="translate(40,20) rotate(12)">
          <rect x="0" y="0" width="38" height="22" rx="5" fill="#10b981" stroke="${INK}" stroke-width="2.4"/>
          <circle cx="19" cy="11" r="6" fill="#d1fae5" stroke="${INK}" stroke-width="1.8"/>
        </g>
        <path d="M26 44 C26 36 34 32 48 32 C62 32 70 36 70 44 L66 54 C64 58 32 58 30 54 Z" fill="#ffd426" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <ellipse cx="48" cy="36" rx="14" ry="7" fill="#fff29c" stroke="${INK}" stroke-width="2.3"/>
        <text x="48" y="51" text-anchor="middle" font-size="13" font-weight="900" fill="${INK}">¥</text>
        <polygon points="78,12 80,17 85,19 80,21 78,26 76,21 71,19 76,17" fill="#ffffff"/>`;

    case 'shield':
      return `
        <circle cx="48" cy="35" r="26" fill="#ffffff" opacity=".4"/>
        <path d="M48 10 L72 19 L70 37 C68 49 59 57 48 61 C37 57 28 49 26 37 L24 19 Z" fill="url(#${g}a)" stroke="${INK}" stroke-width="2.8" stroke-linejoin="round"/>
        <path d="M48 16 L65 22.5 L63.5 36 C62 45 55.5 51.5 48 54.5 C40.5 51.5 34 45 32.5 36 L31 22.5 Z" fill="#34d399" stroke="#ffffff" stroke-width="2"/>
        <polygon points="48,24 53,34 48,45 43,34" fill="#fef08a" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M32 23 L46 18" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" opacity=".8"/>`;

    case 'dividend':
      return `
        <rect x="16" y="42" width="12" height="16" rx="3.5" fill="#38bdf8" stroke="${INK}" stroke-width="2.2"/>
        <rect x="33" y="33" width="12" height="25" rx="3.5" fill="#34d399" stroke="${INK}" stroke-width="2.2"/>
        <rect x="50" y="24" width="12" height="34" rx="3.5" fill="#ffd426" stroke="${INK}" stroke-width="2.2"/>
        <g transform="translate(62,36)">
          <rect x="2" y="9" width="18" height="13" rx="3" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
          <polygon points="0,11 11,1 22,11" fill="#ff6b8b" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        </g>
        <path d="M16 32 L36 22 L50 25 L74 11" fill="none" stroke="#f97316" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <polygon points="79,9 67,10 73,20" fill="#f97316" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;

    case 'draw2':
      return `
        <g transform="translate(20,16) rotate(-18)">
          <rect x="0" y="0" width="24" height="34" rx="5" fill="#38bdf8" stroke="${INK}" stroke-width="2.4"/>
          <rect x="4" y="4" width="16" height="26" rx="3" fill="#e0f2fe"/>
        </g>
        <g transform="translate(46,12) rotate(14)">
          <rect x="0" y="0" width="24" height="34" rx="5" fill="#c084fc" stroke="${INK}" stroke-width="2.4"/>
          <rect x="4" y="4" width="16" height="26" rx="3" fill="#f3e8ff"/>
        </g>
        <polygon points="51,14 36,36 47,36 43,56 62,32 51,32" fill="#ffd426" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <polygon points="20,14 22,18 26,20 22,22 20,26 18,22 14,20 18,18" fill="#ffffff"/>
        <polygon points="79,40 81,44 85,46 81,48 79,52 77,48 73,46 77,44" fill="#ffd426"/>`;

    case 'free_up':
      return `
        <line x1="48" y1="6" x2="48" y2="21" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
        <path d="M48 19 C54 19 54 27 48 27 C45 27 44 25 44 24" fill="none" stroke="#ffd426" stroke-width="3.5" stroke-linecap="round"/>
        <rect x="30" y="37" width="36" height="22" rx="5" fill="#fff9ef" stroke="${INK}" stroke-width="2.5"/>
        <polygon points="24,39 48,22 72,39" fill="#00c2f3" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <rect x="43" y="45" width="10" height="14" rx="4" fill="#b07244" stroke="${INK}" stroke-width="2"/>
        <path d="M74 44 L74 24 M68 30 L74 22 L80 30" fill="none" stroke="#10b981" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        <path d="M22 44 L22 24 M16 30 L22 22 L28 30" fill="none" stroke="#10b981" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'salvage':
      return `
        <path d="M31 20 A20 20 0 0 1 67 24" fill="none" stroke="#10b981" stroke-width="5.5" stroke-linecap="round"/>
        <polygon points="71,28 60,26 69,18" fill="#10b981" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M67 45 A20 20 0 0 1 30 48" fill="none" stroke="#0ea5e9" stroke-width="5.5" stroke-linecap="round"/>
        <polygon points="26,44 37,45 29,54" fill="#0ea5e9" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <circle cx="48" cy="35" r="14" fill="#ffd426" stroke="${INK}" stroke-width="2.6"/>
        <circle cx="48" cy="35" r="9.5" fill="none" stroke="#fff6b8" stroke-width="2"/>
        <text x="48" y="40" text-anchor="middle" font-size="14" font-weight="900" fill="${INK}">¥</text>`;

    case 'overhaul':
      return `
        <path d="M22 18 C36 10 64 10 74 20 C62 28 34 28 24 34 C38 42 62 40 70 46 C58 54 38 56 48 60" fill="none" stroke="#38bdf8" stroke-width="5.5" stroke-linecap="round"/>
        <path d="M28 22 C42 16 60 16 68 23" fill="none" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round"/>
        <rect x="16" y="24" width="16" height="22" rx="3.5" transform="rotate(-22 24 35)" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
        <rect x="64" y="18" width="16" height="22" rx="3.5" transform="rotate(20 72 29)" fill="#ffd426" stroke="${INK}" stroke-width="2.2"/>
        <circle cx="48" cy="34" r="7.5" fill="#ff9f43" stroke="${INK}" stroke-width="2.2"/>
        <text x="48" y="38" text-anchor="middle" font-size="9.5" font-weight="900" fill="#ffffff">¥</text>`;

    case 'loan_card':
      return `
        <g transform="translate(15,16) rotate(-7)">
          <rect x="0" y="0" width="64" height="40" rx="9" fill="url(#${g}a)" stroke="${INK}" stroke-width="2.6"/>
          <rect x="0" y="9" width="64" height="8" fill="${INK}" opacity=".2"/>
          <rect x="9" y="21" width="14" height="10" rx="2.5" fill="#fef08a" stroke="${INK}" stroke-width="1.8"/>
          <line x1="29" y1="26" x2="54" y2="26" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/>
          <line x1="29" y1="32" x2="45" y2="32" stroke="#ffffff" stroke-width="2.5" stroke-linecap="round" opacity=".8"/>
        </g>
        <circle cx="75" cy="48" r="10.5" fill="#10b981" stroke="${INK}" stroke-width="2.2"/>
        <text x="75" y="52.5" text-anchor="middle" font-size="13" font-weight="900" fill="#ffffff">+</text>`;

    case 'dump_debt':
      return `
        <path d="M14 22 L38 34 L50 26 L76 48" fill="none" stroke="#e11d48" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>
        <polygon points="82,52 70,51 77,41" fill="#e11d48" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <g transform="translate(26,12) rotate(-10)">
          <path d="M-8 14 C-14 6 -6 0 2 10 Z" fill="#ffffff" stroke="${INK}" stroke-width="2"/>
          <path d="M40 14 C46 6 38 0 30 10 Z" fill="#ffffff" stroke="${INK}" stroke-width="2"/>
          <rect x="2" y="4" width="28" height="32" rx="6" fill="#fff1f2" stroke="${INK}" stroke-width="2.4"/>
          <text x="16" y="24" text-anchor="middle" font-size="14" font-weight="900" fill="#e11d48">-¥</text>
        </g>`;

    case 'block':
      return `
        <rect x="24" y="42" width="8" height="18" rx="3" fill="#94a3b8" stroke="${INK}" stroke-width="2.3"/>
        <rect x="64" y="42" width="8" height="18" rx="3" fill="#94a3b8" stroke="${INK}" stroke-width="2.3"/>
        <rect x="16" y="24" width="64" height="22" rx="6" fill="#ffd426" stroke="${INK}" stroke-width="2.6"/>
        <path d="M26 24 L36 24 L28 46 L18 46 Z M44 24 L54 24 L46 46 L36 46 Z M62 24 L72 24 L64 46 L54 46 Z" fill="${INK}"/>
        <circle cx="48" cy="17" r="7.5" fill="#ff4d6d" stroke="${INK}" stroke-width="2.4"/>
        <circle cx="46" cy="15" r="2.2" fill="#ffffff"/>`;

    case 'demolish':
      return `
        <path d="M56 20 C62 12 70 12 74 16" fill="none" stroke="#b07244" stroke-width="3.5" stroke-linecap="round"/>
        <polygon points="77,11 79,16 85,17 80,21 82,26 77,23 72,26 74,21 69,17 75,16" fill="#ffd426" stroke="#f97316" stroke-width="1.6"/>
        <rect x="43" y="17" width="12" height="8" rx="3" fill="#64748b" stroke="${INK}" stroke-width="2.3"/>
        <circle cx="46" cy="40" r="20" fill="#334155" stroke="${INK}" stroke-width="2.8"/>
        <ellipse cx="38" cy="31" rx="6" ry="3.5" transform="rotate(-32 38 31)" fill="#94a3b8"/>
        <circle cx="35" cy="29" r="2" fill="#ffffff"/>
        <path d="M18 32 L12 28 M17 44 L10 46" stroke="#ff4d6d" stroke-width="3" stroke-linecap="round"/>`;

    case 'takeover':
      return `
        <rect x="22" y="18" width="44" height="42" rx="7" fill="#fff9ef" stroke="${INK}" stroke-width="2.6"/>
        <line x1="30" y1="30" x2="58" y2="30" stroke="#d4b99b" stroke-width="3" stroke-linecap="round"/>
        <line x1="30" y1="38" x2="54" y2="38" stroke="#d4b99b" stroke-width="3" stroke-linecap="round"/>
        <line x1="30" y1="46" x2="46" y2="46" stroke="#d4b99b" stroke-width="3" stroke-linecap="round"/>
        <polygon points="28,19 32,9 41,15 48,7 55,15 64,9 68,19" fill="#ffd426" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <circle cx="64" cy="48" r="11" fill="#e11d48" stroke="${INK}" stroke-width="2.4"/>
        <polygon points="64,42 66.2,46.4 71,47.1 67.5,50.5 68.3,55.2 64,53 59.7,55.2 60.5,50.5 57,47.1 61.8,46.4" fill="#ffd426"/>`;

    case 'quake_tax':
      return `
        <path d="M16 58 L36 24 L60 24 L80 58 Z" fill="#8b5a3c" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M36 24 C40 30 44 26 48 33 C52 26 56 30 60 24 Z" fill="#ff5722" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M40 22 C36 11 45 7 48 14 C51 6 62 11 56 22" fill="#ff9f43" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"/>
        <circle cx="30" cy="14" r="5" fill="#ffd426" stroke="${INK}" stroke-width="1.8"/>
        <circle cx="68" cy="15" r="4.5" fill="#ffd426" stroke="${INK}" stroke-width="1.8"/>
        <path d="M12 46 L18 42 L15 36 M84 46 L78 42 L81 36" fill="none" stroke="#e11d48" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

    case 'siphon':
      return `
        <path d="M22 18 L22 36 A22 22 0 0 0 66 36 L66 18" fill="none" stroke="#ef4444" stroke-width="12" stroke-linecap="butt"/>
        <path d="M22 18 L22 36 A22 22 0 0 0 66 36 L66 18" fill="none" stroke="${INK}" stroke-width="16" opacity="0"/>
        <path d="M16 18 L16 36 A28 28 0 0 0 72 36 L72 18 L60 18 L60 36 A16 16 0 0 1 28 36 L28 18 Z" fill="#ef4444" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <rect x="16" y="13" width="12" height="10" rx="2" fill="#e2e8f0" stroke="${INK}" stroke-width="2.4"/>
        <rect x="60" y="13" width="12" height="10" rx="2" fill="#e2e8f0" stroke="${INK}" stroke-width="2.4"/>
        <circle cx="44" cy="20" r="8" fill="#ffd426" stroke="${INK}" stroke-width="2.2"/>
        <text x="44" y="23.5" text-anchor="middle" font-size="10" font-weight="900" fill="${INK}">¥</text>
        <path d="M36 10 Q44 4 52 10" fill="none" stroke="#38bdf8" stroke-width="2.6" stroke-linecap="round"/>`;

    default:
      return `<circle cx="48" cy="34" r="18" fill="#ffd426" stroke="${INK}" stroke-width="2.6"/>`;
  }
}

export function renderCardArt(card, { className = 'art-svg' } = {}) {
  const cat = cardCategory(card);
  const pal = CARD_PALETTES[cat];
  const g = uid('cg');
  const accentA = cat === 'move' ? '#38bdf8' : (cat === 'attack' ? '#ff6b8b' : '#fbbf24');
  const accentB = cat === 'move' ? '#2563eb' : (cat === 'attack' ? '#e11d48' : '#f59e0b');

  return `<svg class="${className}" viewBox="0 0 96 68" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <radialGradient id="${g}bg" cx="50%" cy="35%" r="72%">
        <stop offset="0%" stop-color="${pal.bg1}"/>
        <stop offset="100%" stop-color="${pal.bg2}"/>
      </radialGradient>
      <linearGradient id="${g}a" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="${accentA}"/>
        <stop offset="100%" stop-color="${accentB}"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="93" height="65" rx="13" fill="url(#${g}bg)" stroke="rgba(66,41,30,0.14)" stroke-width="1.5"/>
    <circle cx="20" cy="14" r="16" fill="#ffffff" opacity=".24"/>
    <circle cx="80" cy="54" r="14" fill="#ffffff" opacity=".18"/>
    ${cardInnerArt(card.id, g)}
  </svg>`;
}

// ---------- 14 CUSTOM ENAMEL-PIN RELIC MEDALLIONS (viewBox 0 0 64 64) ----------
function relicInnerArt(id) {
  switch (id) {
    case 'double_sal':
      return `
        <polygon points="15,40 18,21 26,29 32,16 38,29 46,21 49,40" fill="#ffd426" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <rect x="16" y="38" width="32" height="8" rx="3.5" fill="#ff9f43" stroke="${INK}" stroke-width="2.3"/>
        <circle cx="32" cy="16" r="3" fill="#ff5d8f" stroke="${INK}" stroke-width="1.6"/>
        <rect x="35" y="39" width="18" height="13" rx="6" fill="#e11d48" stroke="#ffffff" stroke-width="1.8"/>
        <text x="44" y="49" text-anchor="middle" font-size="9.5" font-weight="900" fill="#ffffff">x2</text>`;

    case 'rent_king':
      return `
        <rect x="18" y="29" width="28" height="20" rx="4.5" fill="#fff9ef" stroke="${INK}" stroke-width="2.5"/>
        <polygon points="13,31 32,14 51,31" fill="#ff6b8b" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <circle cx="32" cy="39" r="6.5" fill="#ffd426" stroke="${INK}" stroke-width="2"/>
        <text x="32" y="42.5" text-anchor="middle" font-size="9" font-weight="900" fill="${INK}">¥</text>`;

    case 'builder':
      return `
        <g transform="rotate(-24 32 32)">
          <rect x="28" y="24" width="8" height="28" rx="4" fill="#c97a3a" stroke="${INK}" stroke-width="2.4"/>
          <rect x="14" y="14" width="36" height="15" rx="5" fill="#ffd426" stroke="${INK}" stroke-width="2.5"/>
          <rect x="18" y="17" width="12" height="4" rx="2" fill="#fff9db"/>
        </g>
        <polygon points="49,15 51,19 55,21 51,23 49,27 47,23 43,21 47,19" fill="#ffffff"/>`;

    case 'gambler':
      return `
        <g transform="translate(27,13) rotate(14)">
          <rect x="0" y="0" width="20" height="28" rx="4" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
          <text x="10" y="19" text-anchor="middle" font-size="13" font-weight="900" fill="#e11d48">♠</text>
        </g>
        <g transform="translate(14,22) rotate(-10)">
          <rect x="0" y="0" width="24" height="24" rx="6" fill="#ff5d8f" stroke="${INK}" stroke-width="2.4"/>
          <circle cx="7" cy="7" r="2.2" fill="#ffffff"/><circle cx="17" cy="17" r="2.2" fill="#ffffff"/>
          <circle cx="12" cy="12" r="2.2" fill="#ffd426"/>
        </g>`;

    case 'piggy':
      return `
        <circle cx="33" cy="15" r="5.5" fill="#ffd426" stroke="${INK}" stroke-width="2"/>
        <ellipse cx="32" cy="36" rx="18" ry="14" fill="#ff9ebb" stroke="${INK}" stroke-width="2.5"/>
        <ellipse cx="47" cy="37" rx="5.5" ry="4.5" fill="#ff7597" stroke="${INK}" stroke-width="2.2"/>
        <circle cx="46" cy="36.5" r="1.1" fill="${INK}"/><circle cx="49" cy="36.5" r="1.1" fill="${INK}"/>
        <circle cx="39" cy="31" r="2" fill="${INK}"/>
        <path d="M22 25 L26 18 L31 23 Z" fill="#ff7597" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
        <rect x="26" y="25" width="10" height="3" rx="1.5" fill="${INK}"/>
        <rect x="21" y="46" width="5" height="6" rx="2.5" fill="#ff7597" stroke="${INK}" stroke-width="2"/>
        <rect x="37" y="46" width="5" height="6" rx="2.5" fill="#ff7597" stroke="${INK}" stroke-width="2"/>`;

    case 'aegis':
      return `
        <path d="M32 11 L49 18 L47 34 C46 43 40 49 32 53 C24 49 18 43 17 34 L15 18 Z" fill="#38bdf8" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M32 17 L43 22 L42 33 C41 39 37 44 32 47 C27 44 23 39 22 33 L21 22 Z" fill="#ffd426" stroke="#ffffff" stroke-width="1.8"/>
        <polygon points="32,23 36,32 32,40 28,32" fill="#ff5d8f" stroke="${INK}" stroke-width="1.8"/>`;

    case 'combo':
      return `
        <rect x="18" y="18" width="28" height="32" rx="7" fill="#0ea5e9" stroke="${INK}" stroke-width="2.5"/>
        <rect x="26" y="12" width="12" height="7" rx="2.5" fill="#ffd426" stroke="${INK}" stroke-width="2.2"/>
        <polygon points="35,22 24,35 32,35 29,46 40,33 32,33" fill="#ffe066" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;

    case 'bomber':
      return `
        <path d="M37 21 C41 14 47 14 50 17" fill="none" stroke="#b07244" stroke-width="3" stroke-linecap="round"/>
        <polygon points="51,12 53,16 57,17 53,19 54,23 50,20 46,22 48,18 45,15 49,15" fill="#ffd426"/>
        <circle cx="30" cy="36" r="15" fill="#334155" stroke="${INK}" stroke-width="2.6"/>
        <ellipse cx="24" cy="29" rx="4.5" ry="2.5" transform="rotate(-30 24 29)" fill="#94a3b8"/>
        <circle cx="30" cy="36" r="5" fill="#ff4d6d"/>`;

    case 'land_god':
      return `
        <ellipse cx="32" cy="15" rx="13" ry="4" fill="none" stroke="#ffd426" stroke-width="3"/>
        <rect x="20" y="32" width="24" height="17" rx="4" fill="#fff9ef" stroke="${INK}" stroke-width="2.4"/>
        <polygon points="15,34 32,20 49,34" fill="#34d399" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>
        <rect x="29" y="39" width="6" height="10" rx="2.5" fill="#b07244" stroke="${INK}" stroke-width="1.8"/>`;

    case 'gear':
      return `
        <g transform="translate(32,32)">
          ${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<rect x="-4" y="-21" width="8" height="9" rx="2.5" transform="rotate(${a})" fill="#ffd426" stroke="${INK}" stroke-width="2"/>`).join('')}
          <circle cx="0" cy="0" r="14" fill="#fbbf24" stroke="${INK}" stroke-width="2.5"/>
          <circle cx="0" cy="0" r="6" fill="#38bdf8" stroke="${INK}" stroke-width="2.2"/>
        </g>`;

    case 'recycler':
      return `
        <rect x="15" y="24" width="34" height="24" rx="6" fill="#10b981" stroke="${INK}" stroke-width="2.5"/>
        <rect x="22" y="13" width="20" height="14" rx="3" fill="#fff9ef" stroke="${INK}" stroke-width="2.2"/>
        <circle cx="32" cy="36" r="7" fill="#ffd426" stroke="${INK}" stroke-width="2"/>
        <text x="32" y="39.5" text-anchor="middle" font-size="9.5" font-weight="900" fill="${INK}">¥</text>`;

    case 'wallst':
      return `
        <g transform="translate(10,17) rotate(-8)">
          <rect x="0" y="0" width="44" height="29" rx="6" fill="#1e293b" stroke="#ffd426" stroke-width="2.4"/>
          <rect x="6" y="14" width="11" height="8" rx="2" fill="#ffd426"/>
          <line x1="22" y1="17" x2="38" y2="17" stroke="#fde047" stroke-width="2.5" stroke-linecap="round"/>
          <line x1="22" y1="22" x2="33" y2="22" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
        </g>`;

    case 'shark':
      return `
        <path d="M18 16 C28 16 46 22 48 48 C34 45 20 34 18 16 Z" fill="#f8fafc" stroke="${INK}" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M22 21 C30 22 39 27 42 40" fill="none" stroke="#bae6fd" stroke-width="3" stroke-linecap="round"/>
        <rect x="15" y="13" width="16" height="7" rx="3" transform="rotate(-18 23 16)" fill="#ffd426" stroke="${INK}" stroke-width="2.2"/>`;

    case 'anvil':
      return `
        <path d="M15 26 L44 26 L53 31 L42 36 L40 44 L45 48 L19 48 L24 44 L23 36 L15 34 Z" fill="#334155" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
        <polygon points="32,11 34.5,17 41,19 34.5,21 32,27 29.5,21 23,19 29.5,17" fill="#34d399" stroke="${INK}" stroke-width="1.6"/>
        <circle cx="46" cy="18" r="2.6" fill="#ffd426"/>`;

    default:
      return `<circle cx="32" cy="32" r="14" fill="#ffd426" stroke="${INK}" stroke-width="2.4"/>`;
  }
}

export function renderRelicArt(relicId, { className = 'relic-svg' } = {}) {
  const g = uid('rg');
  return `<svg class="${className}" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <radialGradient id="${g}b" cx="35%" cy="28%" r="72%">
        <stop offset="0%" stop-color="#fffdf4"/>
        <stop offset="68%" stop-color="#ffe7a8"/>
        <stop offset="100%" stop-color="#f5b841"/>
      </radialGradient>
    </defs>
    <circle cx="32" cy="32" r="29" fill="url(#${g}b)" stroke="#c97a16" stroke-width="3"/>
    <circle cx="32" cy="32" r="24.5" fill="none" stroke="#ffffff" stroke-width="2" opacity=".75"/>
    ${relicInnerArt(relicId)}
  </svg>`;
}

/**
 * Render a collectible card (supports hand dock, pick modal, or gallery card).
 */
export function renderHandCardHTML(c, idx, { disabled = false } = {}) {
  const cat = cardCategory(c);
  const pal = CARD_PALETTES[cat];
  const rar = RARITY_META[c.rarity] || RARITY_META.common;
  const pips = '◆'.repeat(rar.pips);
  return `<button class="rcard rcard-${cat} rcard-rar-${c.rarity} ${c.up ? 'upgraded' : ''}" data-hidx="${idx}" data-tilt="1" style="--rb:${rar.color};--rt:${pal.badge}" ${disabled ? 'disabled' : ''}>
    ${c.up ? '<span class="holo-foil" aria-hidden="true"></span>' : ''}
    <span class="tilt-glare" aria-hidden="true"></span>
    <span class="rcard-cost">${c.cost}</span>
    <span class="rcard-type">${pal.label}</span>
    <div class="rcard-art">${renderCardArt(c)}</div>
    <div class="rcard-body">
      <span class="rcard-name">${c.displayName}</span>
      <span class="rcard-desc">${c.desc}</span>
    </div>
    <span class="rcard-rarity" style="color:${rar.color}">${pips}</span>
  </button>`;
}

export function renderPickCardHTML(c, { dataV, disabled = false, autoUp = false, price = null, fmt = n => n } = {}) {
  const cat = cardCategory(c);
  const pal = CARD_PALETTES[cat];
  const rar = RARITY_META[c.rarity] || RARITY_META.common;
  const showUp = autoUp || Boolean(c.up);
  const cost = showUp ? (c.upCost ?? c.cost) : c.cost;
  const desc = showUp ? (c.upDesc || c.desc) : c.desc;
  const name = showUp ? (c.name.endsWith('+') ? c.name : `${c.name}+`) : c.name;

  return `<button class="pick-card pick-is-card ${showUp ? 'upgraded' : ''}" data-v="${dataV}" data-tilt="1" ${disabled ? 'disabled' : ''} style="--pb:${showUp ? '#10b981' : rar.color};--pt:${pal.badge}">
    ${showUp ? '<span class="holo-foil" aria-hidden="true"></span>' : ''}
    <span class="tilt-glare" aria-hidden="true"></span>
    <span class="pick-cost-orb">⚡${cost}</span>
    <span class="pick-kind-pill" style="background:${pal.badge}">${pal.label}</span>
    <div class="pick-art-frame">${renderCardArt(c)}</div>
    <span class="pick-name">${name}</span>
    <span class="pick-desc">${desc}</span>
    ${price !== null ? `<span class="pick-price">¥${fmt(price)}</span>` : `<span class="pick-rarity-pill" style="color:${rar.color}">${rar.label}</span>`}
  </button>`;
}

export function renderPickRelicHTML(r, { dataV, disabled = false, price = null, fmt = n => n } = {}) {
  return `<button class="pick-card pick-is-relic" data-v="${dataV}" data-tilt="1" ${disabled ? 'disabled' : ''} style="--pb:#f59e0b;--pt:#ffca3a">
    <span class="tilt-glare" aria-hidden="true"></span>
    <div class="pick-relic-medal">${renderRelicArt(r.id)}</div>
    <span class="pick-name">${r.name}</span>
    <span class="pick-tag">${r.style}</span>
    <span class="pick-desc">${r.desc}</span>
    ${price !== null ? `<span class="pick-price">¥${fmt(price)}</span>` : ''}
  </button>`;
}

/**
 * Lightweight 3D tilt & specular glare tracker for cards/medallions inside a container.
 */
export function bindCardTilt(root = document) {
  if (root.__rrTiltBound) return;
  root.__rrTiltBound = true;
  let activeEl = null;

  root.addEventListener('pointermove', e => {
    const card = e.target.closest?.('[data-tilt="1"]');
    if (activeEl && activeEl !== card) {
      activeEl.style.removeProperty('--rx');
      activeEl.style.removeProperty('--ry');
      activeEl.style.removeProperty('--gx');
      activeEl.style.removeProperty('--gy');
      activeEl = null;
    }
    if (!card || card.disabled) return;
    activeEl = card;
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rx = (0.5 - py) * 14;
    const ry = (px - 0.5) * 16;
    card.style.setProperty('--rx', `${rx.toFixed(2)}deg`);
    card.style.setProperty('--ry', `${ry.toFixed(2)}deg`);
    card.style.setProperty('--gx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--gy', `${(py * 100).toFixed(1)}%`);
  });

  root.addEventListener('pointerleave', () => {
    if (!activeEl) return;
    activeEl.style.removeProperty('--rx');
    activeEl.style.removeProperty('--ry');
    activeEl.style.removeProperty('--gx');
    activeEl.style.removeProperty('--gy');
    activeEl = null;
  });
}
