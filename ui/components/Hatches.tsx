/** 淺色面板上用的底紋。用 fill="url(#hatch-water)"，另有 sand、loam、clay。
    App 已經放了一份 HatchSheet，畫面上的 SVG 直接用就好。
    要把 SVG 單獨匯出成圖片時，才在它裡面放 <Hatches />。 */
export function Hatches() {
  return (
    <defs>
      <pattern id="hatch-water" width="8" height="6" patternUnits="userSpaceOnUse">
        <rect width="8" height="6" fill="var(--draw-water)" />
        <path d="M0 3H8" stroke="var(--draw-water-deep)" strokeWidth="2" />
      </pattern>
      <pattern id="hatch-sand" width="10" height="10" patternUnits="userSpaceOnUse">
        <rect width="10" height="10" fill="var(--draw-sand)" />
        <circle cx="3" cy="3" r="1.3" fill="var(--draw-sand-dot)" />
        <circle cx="8" cy="8" r="1.3" fill="var(--draw-sand-dot)" />
      </pattern>
      <pattern
        id="hatch-loam"
        width="12"
        height="12"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="12" height="12" fill="var(--draw-loam)" />
        <path d="M0 0V12" stroke="var(--draw-loam-line)" strokeWidth="1.4" />
      </pattern>
      <pattern
        id="hatch-clay"
        width="7"
        height="7"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <rect width="7" height="7" fill="var(--draw-clay)" />
        <path d="M0 0V7" stroke="var(--draw-clay-line)" strokeWidth="1.8" />
      </pattern>
    </defs>
  );
}

export function HatchSheet() {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: "absolute" }}>
      <Hatches />
    </svg>
  );
}
