import {Easing} from 'remotion';
import {cssTokens} from './tokens.generated';

/*
 * The film decelerates exactly like the website does: these are the product's
 * own cubic-beziers, parsed out of tokens.css rather than eyeballed.
 */
const bezier = (token: string, value: string) => {
  const m = value.match(
    /cubic-bezier\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)/,
  );
  if (!m) throw new Error(`--uk-${token} is not a cubic-bezier: ${value}`);
  return Easing.bezier(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]));
};

export const ease = {
  /** Entrances of things already on screen changing state. */
  out: bezier('ease-out', cssTokens.easeOut),
  /** Camera moves: symmetrical, no snap at either end. */
  inOut: bezier('ease-in-out', cssTokens.easeInOut),
  /** "How a thrown thing stops." Carries anything with text. */
  emphasised: bezier('ease-emphasised', cssTokens.easeEmphasised),
  /*
   * Overshoots a few percent. tokens.css: "never used on anything carrying
   * text, where the overshoot reads as a wobble." Honoured — in this film it
   * is spent exactly once, on the pendant, which carries no type.
   */
  spring: bezier('ease-spring', cssTokens.easeSpring),
} as const;
