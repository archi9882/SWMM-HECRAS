// 首頁四張情境卡片的插圖。圖樣來自 components/Hatches。

import type { ReactNode } from "react";

export const PICTURES: Record<string, ReactNode> = {
  drainage: (
    <>
      <path d="M217 7l-5 16M354 68l-5 16M491 39l-5 16M28 10l-5 16M165 71l-5 16M302 42l-5 16M439 13l-5 16M576 74l-5 16M113 45l-5 16M250 16l-5 16M387 77l-5 16M524 48l-5 16M61 19l-5 16M198 80l-5 16M335 51l-5 16M472 22l-5 16M9 83l-5 16M146 54l-5 16M283 25l-5 16M420 86l-5 16M557 57l-5 16M94 28l-5 16M231 89l-5 16M368 60l-5 16M505 31l-5 16M42 2l-5 16" stroke="var(--draw-rain)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <path d="M20 108V34H82V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M94 108V60H138V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M196 108V18H266V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M276 108V52H320V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M440 108V42H500V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M512 108V12H584V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M0 108H600V270H0Z" fill="url(#hatch-loam)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M150 108H176V196H600V228H150Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2.5" />
      <path d="M152 170H174V198H600V226H152Z" fill="url(#hatch-water)" />
      <path d="M366 108H392V200H366Z" fill="url(#hatch-water)" stroke="var(--draw-ink)" strokeWidth="2.5" />
      <path d="M316 108Q379 74 442 108Z" fill="url(#hatch-water)" stroke="var(--draw-danger)" strokeWidth="3" />
      <path d="M29 44h7v9h-7zM29 95h7v9h-7zM44 44h7v9h-7zM44 61h7v9h-7zM59 61h7v9h-7zM59 78h7v9h-7zM103 70h7v9h-7zM118 70h7v9h-7zM118 87h7v9h-7zM205 28h7v9h-7zM205 79h7v9h-7zM220 28h7v9h-7zM220 45h7v9h-7zM235 45h7v9h-7zM235 62h7v9h-7zM250 62h7v9h-7zM250 79h7v9h-7zM285 79h7v9h-7zM449 52h7v9h-7zM464 52h7v9h-7zM464 69h7v9h-7zM479 69h7v9h-7zM479 86h7v9h-7zM521 39h7v9h-7zM521 56h7v9h-7zM536 56h7v9h-7zM536 73h7v9h-7zM551 22h7v9h-7zM551 73h7v9h-7zM551 90h7v9h-7zM566 22h7v9h-7zM566 39h7v9h-7zM566 90h7v9h-7z" fill="var(--draw-ink)" />
    </>
  ),
  pond: (
    <>
      <path d="M217 7l-5 16M354 68l-5 16M491 39l-5 16M28 10l-5 16M165 71l-5 16M302 42l-5 16M439 13l-5 16M576 74l-5 16M113 45l-5 16M250 16l-5 16M387 77l-5 16M524 48l-5 16M61 19l-5 16M198 80l-5 16M335 51l-5 16M472 22l-5 16M9 83l-5 16M146 54l-5 16M283 25l-5 16M420 86l-5 16M557 57l-5 16M94 28l-5 16M231 89l-5 16M368 60l-5 16M505 31l-5 16M42 2l-5 16" stroke="var(--draw-rain)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <path d="M24 108V46H94V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M108 108V20H164V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M178 108V58H258V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M0 108H320L356 206H512L548 108H600V270H0Z" fill="url(#hatch-loam)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M331 138H537L512 206H356Z" fill="url(#hatch-water)" />
      <path d="M331 138H537" stroke="var(--draw-water-deep)" strokeWidth="2.5" />
      <path d="M334 96H534M334 89V103M534 89V103" stroke="var(--draw-danger)" strokeWidth="2.5" />
      <path d="M33 56h7v9h-7zM48 56h7v9h-7zM48 73h7v9h-7zM63 73h7v9h-7zM63 90h7v9h-7zM78 90h7v9h-7zM117 47h7v9h-7zM117 64h7v9h-7zM132 64h7v9h-7zM132 81h7v9h-7zM147 30h7v9h-7zM147 81h7v9h-7zM187 85h7v9h-7zM217 68h7v9h-7zM232 68h7v9h-7zM232 85h7v9h-7zM247 85h7v9h-7z" fill="var(--draw-ink)" />
    </>
  ),
  "river-level": (
    <>
      <path d="M217 7l-5 16M354 68l-5 16M491 39l-5 16M28 10l-5 16M165 71l-5 16M302 42l-5 16M439 13l-5 16M576 74l-5 16M113 45l-5 16M250 16l-5 16M387 77l-5 16M524 48l-5 16M61 19l-5 16M198 80l-5 16M335 51l-5 16M472 22l-5 16M9 83l-5 16M146 54l-5 16M283 25l-5 16M420 86l-5 16M557 57l-5 16M94 28l-5 16M231 89l-5 16M368 60l-5 16M505 31l-5 16M42 2l-5 16" stroke="var(--draw-rain)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <path d="M20 108V54H80V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M92 108V68H142V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M470 108V38H526V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M536 108V64H586V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M0 108H170L230 226H370L430 108H600V270H0Z" fill="url(#hatch-loam)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M175.1 118H424.9L370 226H230Z" fill="url(#hatch-water)" />
      <path d="M175.1 118H424.9" stroke="var(--draw-water-deep)" strokeWidth="2.5" />
      <path d="M446 108V118M438 108H454M438 118H454" stroke="var(--draw-danger)" strokeWidth="3" />
      <path d="M29 64h7v9h-7zM44 64h7v9h-7zM44 81h7v9h-7zM59 81h7v9h-7zM101 95h7v9h-7zM131 78h7v9h-7zM479 65h7v9h-7zM479 82h7v9h-7zM494 82h7v9h-7zM509 48h7v9h-7zM545 91h7v9h-7zM575 74h7v9h-7z" fill="var(--draw-ink)" />
    </>
  ),
  channel: (
    <>
      <path d="M217 7l-5 16M354 68l-5 16M491 39l-5 16M28 10l-5 16M165 71l-5 16M302 42l-5 16M439 13l-5 16M576 74l-5 16M113 45l-5 16M250 16l-5 16M387 77l-5 16M524 48l-5 16M61 19l-5 16M198 80l-5 16M335 51l-5 16M472 22l-5 16M9 83l-5 16M146 54l-5 16M283 25l-5 16M420 86l-5 16M557 57l-5 16M94 28l-5 16M231 89l-5 16M368 60l-5 16M505 31l-5 16M42 2l-5 16" stroke="var(--draw-rain)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
      <path d="M20 108V54H80V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M516 108V38H580V108Z" fill="var(--color-surface)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M0 108H120L190 226H410L480 108H600V270H0Z" fill="url(#hatch-loam)" stroke="var(--draw-ink)" strokeWidth="2" />
      <path d="M150.8 160H449.2L410 226H190Z" fill="url(#hatch-water)" />
      <path d="M150.8 160H449.2" stroke="var(--draw-water-deep)" strokeWidth="2.5" />
      <path d="M190 108L245 226H355L410 108" fill="none" stroke="var(--draw-danger)" strokeWidth="3" strokeDasharray="9 7" />
      <path d="M29 64h7v9h-7zM44 64h7v9h-7zM44 81h7v9h-7zM59 81h7v9h-7zM525 48h7v9h-7zM540 48h7v9h-7zM540 65h7v9h-7zM555 65h7v9h-7zM555 82h7v9h-7z" fill="var(--draw-ink)" />
    </>
  ),
};
