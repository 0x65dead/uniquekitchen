import type { SVGProps } from 'react';
import type { ReactNode } from 'react';

import styles from './CategoryIllustration.module.css';

type Props = SVGProps<SVGSVGElement> & { slug: string };

const common = {
  viewBox: '0 0 320 220',
  fill: 'none',
  xmlns: 'http://www.w3.org/2000/svg',
  'aria-hidden': true,
  focusable: false,
} as const;

/**
 * A department's line illustration.
 *
 * `.illustration` positions itself absolutely, because the first consumer —
 * `CategoryTile` — uses it as a background layer behind the tile's text. That
 * makes the component dependent on its parent being a containing block, so a
 * caller's `className` is merged rather than discarded: the previous version
 * wrote `className={styles.illustration}` after `{...props}` and silently
 * dropped anything passed in, which left a consumer no way to re-position the
 * art without editing this file.
 */
export function CategoryIllustration({ slug, className, ...props }: Props) {
  const illustration = illustrations[slug] ?? illustrations['home-living'];
  const classes = className ? `${styles.illustration} ${className}` : styles.illustration;
  return <svg {...common} {...props} className={classes}>{illustration}</svg>;
}

const illustrations: Record<string, ReactNode> = {
  'kitchens-cabinets': <>
    <path className={styles.shadow} d="M42 177 91 154h168l20 13-49 25H61l-19-15Z" />
    <path className={styles.fill} d="m64 78 38-20 147 0 29 16-37 22H92L64 78Z" />
    <path className={styles.depth} d="m102 58 29 16v91l-29 15V58ZM249 58l29 16v91l-29 15V58Z" />
    <path className={styles.fill} d="M102 74h147v91H102V74Z" />
    <path className={styles.line} d="M151 75v90M200 75v90M102 122h147M120 102h16M169 102h16M218 102h16M120 144h16M169 144h16M218 144h16" />
    <path className={styles.accent} d="m126 58 7-20h91l7 20M153 38v-10h57v10M244 44h22v14" />
  </>,
  'beds-bedroom': <>
    <path className={styles.shadow} d="m46 171 45-22h150l34 17-49 24H76l-30-19Z" />
    <path className={styles.depth} d="m74 102 21-13 151 0 26 15-22 13H96l-22-15Z" />
    <path className={styles.fill} d="M76 101h176v61H76v-61Z" />
    <path className={styles.depth} d="m252 101 22 14v61l-22-14v-61Z" />
    <path className={styles.line} d="M96 119h156M96 101v61M180 101v61" />
    <path className={styles.accent} d="M83 94h66V64h-66v30ZM169 94h76V48h-76v46Z" />
    <path className={styles.line} d="M91 78h50M178 63h58" />
    <path className={styles.softLine} d="M102 145h61" />
  </>,
  'room-decorations': <>
    <path className={styles.shadow} d="m51 178 53-24h144l29 15-54 26H81l-30-17Z" />
    <path className={styles.fill} d="M66 58h105v105H66V58Z" />
    <path className={styles.depth} d="m171 58 18 13v105l-18-13V58Z" />
    <path className={styles.accent} d="M84 78h69v65H84V78Z" />
    <circle className={styles.lineFill} cx="118.5" cy="110.5" r="18" />
    <path className={styles.line} d="m106 119 11-13 9 9 8-8 11 13M182 161h68M204 174h76" />
    <path className={styles.fill} d="M216 72c19 0 34 15 34 34v55h-68v-55c0-19 15-34 34-34Z" />
  </>,
  'womens-fashion': <>
    <path className={styles.shadow} d="m65 180 42-22h129l27 15-45 22H91l-26-15Z" />
    <path className={styles.accent} d="M143 44c-8 8-15 11-25 14l-17 35 28 12 6-20 6 77h67l6-77 6 20 28-12-17-35c-10-3-17-6-25-14-3 13-10 20-23 20s-20-7-23-20Z" />
    <path className={styles.line} d="M135 83c11 7 29 9 45 0M142 162h54" />
    <path className={styles.depth} d="m101 93 34-11 6 80-39-12-20-48 19-9Z" />
    <path className={styles.softLine} d="M77 133h39M91 151h31" />
  </>,
  'home-electronics': <>
    <path className={styles.shadow} d="m52 177 48-23h154l25 15-50 25H78l-26-17Z" />
    <path className={styles.depth} d="m75 59 18-12 166 0 25 14-20 12H94L75 59Z" />
    <path className={styles.fill} d="M94 61h170v96H94V61Z" />
    <path className={styles.depth} d="m264 61 20 12v96l-20-12V61Z" />
    <rect className={styles.screen} x="108" y="75" width="142" height="66" rx="3" />
    <path className={styles.accent} d="M132 161h95M168 157v8M191 157v8" />
    <path className={styles.line} d="M122 93h40M122 101h24" />
  </>,
  'home-living': <>
    <path className={styles.shadow} d="m48 179 45-23h153l30 16-47 24H78l-30-17Z" />
    <path className={styles.depth} d="m72 105 21-16h128l25 17-20 17H94l-22-18Z" />
    <path className={styles.fill} d="M72 105h174v61H72v-61Z" />
    <path className={styles.depth} d="m246 105 21 14v61l-21-14v-61Z" />
    <path className={styles.line} d="M94 119h128M112 105v61M212 105v61" />
    <path className={styles.accent} d="M122 91V63h35v28M190 91V55h35v36" />
    <path className={styles.line} d="M127 72h25M195 64h25" />
  </>,
  'kitchen-utensils': <>
    <path className={styles.shadow} d="m52 180 47-22h151l28 15-49 23H80l-28-16Z" />
    <path className={styles.fill} d="M77 116h164v49H77v-49Z" />
    <path className={styles.depth} d="m241 116 22 13v49l-22-13v-49Z" />
    <path className={styles.accent} d="M102 116V77c0-13 10-23 23-23s23 10 23 23v39M184 116V65h19v51" />
    <path className={styles.line} d="M112 88h26M188 77h11M210 77h11M77 140h164" />
    <circle className={styles.lineFill} cx="213" cy="91" r="11" />
  </>,
  appliances: <>
    <path className={styles.shadow} d="m59 181 42-21h141l28 15-45 22H85l-26-16Z" />
    <path className={styles.depth} d="m91 51 20-13h114l27 15-20 13H111L91 51Z" />
    <path className={styles.fill} d="M111 53h121v113H111V53Z" />
    <path className={styles.depth} d="m232 53 20 12v113l-20-12V53Z" />
    <rect className={styles.screen} x="126" y="72" width="91" height="34" rx="3" />
    <circle className={styles.lineFill} cx="142" cy="132" r="12" />
    <circle className={styles.lineFill} cx="181" cy="132" r="12" />
    <path className={styles.accent} d="M126 151h91" />
  </>,
  furniture: <>
    <path className={styles.shadow} d="m42 179 49-24h169l23 14-51 25H68l-26-15Z" />
    <path className={styles.fill} d="M71 102h178v53H71v-53Z" />
    <path className={styles.depth} d="m249 102 20 13v53l-20-13v-53Z" />
    <path className={styles.accent} d="M86 102V78h62v24M172 102V70h60v32" />
    <path className={styles.line} d="M91 155v22M229 155v22M111 155v18M209 155v18" />
    <path className={styles.softLine} d="M95 91h45M180 83h44" />
  </>,
  lighting: <>
    <path className={styles.shadow} d="m64 182 47-22h128l25 14-48 23H91l-27-15Z" />
    <path className={styles.accent} d="M160 38v37M137 77h46l-10 20h-26l-10-20Z" />
    <path className={styles.fill} d="M143 97h34v66h-34V97Z" />
    <path className={styles.depth} d="m177 97 13 9v66l-13-9V97Z" />
    <path className={styles.line} d="M150 111h20M150 128h20M150 145h20" />
    <circle className={styles.glow} cx="160" cy="82" r="24" />
  </>,
  'storage-organization': <>
    <path className={styles.shadow} d="m46 180 48-23h164l22 14-50 24H72l-26-15Z" />
    <path className={styles.fill} d="M73 50h173v116H73V50Z" />
    <path className={styles.depth} d="m246 50 19 12v116l-19-12V50Z" />
    <path className={styles.line} d="M91 50v116M150 50v116M207 50v116M73 105h173" />
    <path className={styles.accent} d="M101 68h35v23h-35V68ZM160 68h35v23h-35V68ZM217 68h20v23h-20V68ZM101 122h35v26h-35v-26ZM160 122h35v26h-35v-26Z" />
    <path className={styles.softLine} d="M217 122h20v26h-20v-26Z" />
  </>,
};
