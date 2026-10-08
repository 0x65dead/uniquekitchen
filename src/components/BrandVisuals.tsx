import styles from './BrandVisuals.module.css';

export function KitchenHeroIllustration() {
  return (
    <svg
      className={styles.heroArt}
      viewBox="0 0 720 560"
      role="img"
      aria-labelledby="kitchen-art-title kitchen-art-desc"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title id="kitchen-art-title">Architectural kitchen illustration</title>
      <desc id="kitchen-art-desc">A refined line drawing of a Nigerian kitchen with cabinetry, a worktop, pendant lights and brass details.</desc>
      <defs>
        <linearGradient id="uk-kitchen-glow" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--uk-brass)" stopOpacity=".24" />
          <stop offset="1" stopColor="var(--uk-brass)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M74 468h570" stroke="currentColor" strokeOpacity=".28" strokeWidth="2" />
      <path d="M110 444V166l250-82 250 82v278" fill="url(#uk-kitchen-glow)" opacity=".7" />
      <path d="M110 166l250 76 250-76" fill="none" stroke="currentColor" strokeOpacity=".5" strokeWidth="3" />
      <path d="M155 182v262h410V182" fill="none" stroke="currentColor" strokeWidth="3" />
      <path d="M185 213h350v102H185z" fill="currentColor" fillOpacity=".08" stroke="currentColor" strokeWidth="2" />
      <path d="M185 315h350v129H185z" fill="currentColor" fillOpacity=".05" stroke="currentColor" strokeWidth="2" />
      <path d="M185 315h350M302 315v129M418 315v129" stroke="currentColor" strokeOpacity=".7" strokeWidth="2" />
      <path d="M212 239h76M432 239h76M212 348h55M328 348h55M444 348h55" stroke="var(--uk-brass)" strokeWidth="4" strokeLinecap="round" />
      <path d="M335 268h50v47h-50z" fill="currentColor" fillOpacity=".12" stroke="currentColor" strokeWidth="2" />
      <path d="M345 284h30" stroke="var(--uk-brass)" strokeWidth="3" strokeLinecap="round" />
      <path d="M164 182h392l22 22H142z" fill="var(--uk-brass)" fillOpacity=".8" />
      <path d="M225 166V106M495 166V106" stroke="currentColor" strokeWidth="2" />
      <path d="M211 106h28M481 106h28" stroke="var(--uk-brass)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="225" cy="104" r="7" fill="var(--uk-brass)" fillOpacity=".9" />
      <circle cx="495" cy="104" r="7" fill="var(--uk-brass)" fillOpacity=".9" />
      <path d="M76 444c42-27 54-75 54-131M644 444c-42-27-54-75-54-131" fill="none" stroke="var(--uk-brass)" strokeOpacity=".45" strokeWidth="2" />
      <path d="M86 108h86M548 108h86" stroke="currentColor" strokeOpacity=".35" strokeWidth="2" />
      <path d="M94 92v32M626 92v32" stroke="var(--uk-brass)" strokeOpacity=".55" strokeWidth="2" />
    </svg>
  );
}

export function ArchMotif({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 160 220" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <path d="M22 206V82C22 39 48 14 80 14s58 25 58 68v124" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M40 206V86c0-31 17-51 40-51s40 20 40 51v120" fill="none" stroke="var(--uk-brass)" strokeWidth="2" />
      <path d="M8 206h144" stroke="currentColor" strokeOpacity=".35" />
      <circle cx="80" cy="75" r="5" fill="var(--uk-brass)" />
    </svg>
  );
}

export function SparkMark({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
      <path d="M16 2v28M2 16h28M6.1 6.1l19.8 19.8M25.9 6.1 6.1 25.9" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="16" cy="16" r="3.5" fill="var(--uk-brass)" />
    </svg>
  );
}
