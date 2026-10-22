import React from "react";
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame, useVideoConfig } from "remotion";

type Format = "landscape" | "vertical";
type Props = { format: Format };

const ORANGE = "#FB9600";
const INK = "#191714";
const CREAM = "#FFF8EF";

const clamp = { extrapolateLeft: "clamp" as const, extrapolateRight: "clamp" as const };

const Wordmark: React.FC<{ size: number; light?: boolean }> = ({ size, light = false }) => (
  <div style={{ fontFamily: "Arial, Helvetica, sans-serif", fontWeight: 950, fontSize: size, letterSpacing: "-0.075em", lineHeight: 0.9, color: light ? CREAM : INK }}>
    UNIQUE<span style={{ color: ORANGE }}>.</span>
  </div>
);

const Grain: React.FC = () => (
  <AbsoluteFill style={{ pointerEvents: "none", opacity: 0.07, backgroundImage: "url('data:image/svg+xml,%3Csvg viewBox=%220 0 180 180%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22n%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%22.9%22 numOctaves=%224%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23n)%22 opacity=%22.4%22/%3E%3C/svg%3E')" }} />
);

const ProductTile: React.FC<{ emoji: string; label: string; x: number; y: number; delay: number; size: number }> = ({ emoji, label, x, y, delay, size }) => {
  const frame = useCurrentFrame();
  const progress = interpolate(frame - delay, [0, 22], [0, 1], clamp);
  const drift = Math.sin((frame + delay) / 17) * 7;
  return (
    <div style={{
      position: "absolute", left: `${x}%`, top: `${y}%`, width: size, height: size * 1.13,
      borderRadius: size * 0.16, background: "rgba(255,255,255,.93)", boxShadow: "0 24px 70px rgba(40,24,5,.14)",
      display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", gap: 12,
      transform: `translate(-50%, ${(1 - progress) * 70 + drift}px) rotate(${(1 - progress) * (x % 2 ? 9 : -9)}deg)`,
      opacity: progress, border: "1px solid rgba(25,23,20,.07)"
    }}>
      <div style={{ fontSize: size * 0.39, lineHeight: 1 }}>{emoji}</div>
      <div style={{ color: INK, fontFamily: "Arial, sans-serif", fontSize: size * 0.09, fontWeight: 800, letterSpacing: "0.04em" }}>{label.toUpperCase()}</div>
    </div>
  );
};

const Scene: React.FC<{ start: number; end: number; children: React.ReactNode; bg?: string }> = ({ start, end, children, bg = CREAM }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [start, start + 18, end - 16, end], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ background: bg, opacity }}>{children}</AbsoluteFill>;
};

export const LaunchTrailer: React.FC<Props> = ({ format }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const vertical = format === "vertical";
  const scale = width / 1920;
  const title = vertical ? width * 0.105 : width * 0.075;
  const sub = vertical ? width * 0.043 : width * 0.026;
  const pad = vertical ? width * 0.085 : width * 0.075;
  const intro = interpolate(frame, [0, 32], [0.84, 1], clamp);
  const orangeSweep = interpolate(frame, [0, 32], [-width * 0.9, width * 0.05], clamp);
  const outroScale = interpolate(frame - 800, [0, 45], [0.78, 1], clamp);
  const glow = interpolate(frame % 120, [0, 60, 120], [0.15, 0.42, 0.15]);

  return (
    <AbsoluteFill style={{ background: CREAM, overflow: "hidden", fontFamily: "Arial, Helvetica, sans-serif" }}>
      <Sequence from={0} durationInFrames={155}>
        <Scene start={0} end={155}>
          <AbsoluteFill style={{ background: CREAM }} />
          <div style={{ position: "absolute", width: width * 1.4, height: height * 1.5, borderRadius: "50%", background: ORANGE, left: orangeSweep, top: vertical ? height * 0.18 : -height * 0.28, opacity: 0.98, transform: "rotate(-14deg)" }} />
          <div style={{ position: "absolute", left: pad, right: pad, top: vertical ? height * 0.22 : height * 0.2, transform: `scale(${intro})`, transformOrigin: "left center" }}>
            <Wordmark size={title * 1.2} />
            <div style={{ marginTop: 28, fontSize: sub, lineHeight: 1.28, fontWeight: 800, letterSpacing: "-0.035em", maxWidth: vertical ? "90%" : "70%", color: INK }}>
              EVERYDAY LIVING.<br />A LITTLE MORE UNIQUE.
            </div>
          </div>
          <div style={{ position: "absolute", bottom: height * 0.085, left: pad, fontSize: sub * 0.58, letterSpacing: "0.2em", fontWeight: 800, color: INK }}>HOME · LIVING · FASHION · MORE</div>
          <Grain />
        </Scene>
      </Sequence>

      <Sequence from={145} durationInFrames={210}>
        <Scene start={145} end={355}>
          <AbsoluteFill style={{ background: "#F4E8D8" }} />
          <div style={{ position: "absolute", top: vertical ? "7%" : "12%", left: pad, right: pad }}>
            <div style={{ fontSize: sub * 0.65, letterSpacing: "0.24em", fontWeight: 900, color: "#8A5A20" }}>ONE DESTINATION. MORE POSSIBILITIES.</div>
            <div style={{ fontSize: title * 0.76, lineHeight: 0.97, letterSpacing: "-0.065em", fontWeight: 950, color: INK, marginTop: 24 }}>FIND YOUR<br />EVERYDAY.</div>
          </div>
          <ProductTile emoji="✦" label="Home" x={vertical ? 25 : 19} y={vertical ? 52 : 60} delay={150} size={width * (vertical ? 0.28 : 0.16)} />
          <ProductTile emoji="⌂" label="Living" x={vertical ? 73 : 38} y={vertical ? 57 : 48} delay={163} size={width * (vertical ? 0.29 : 0.16)} />
          <ProductTile emoji="◈" label="Style" x={vertical ? 27 : 57} y={vertical ? 73 : 65} delay={176} size={width * (vertical ? 0.27 : 0.16)} />
          <ProductTile emoji="✳" label="More" x={vertical ? 74 : 78} y={vertical ? 79 : 45} delay={188} size={width * (vertical ? 0.25 : 0.16)} />
          <Grain />
        </Scene>
      </Sequence>

      <Sequence from={345} durationInFrames={210}>
        <Scene start={345} end={555} bg={INK}>
          <AbsoluteFill style={{ background: INK }} />
          <div style={{ position: "absolute", width: width * 0.86, height: width * 0.86, borderRadius: "50%", background: ORANGE, opacity: glow, filter: "blur(80px)", left: "7%", top: vertical ? "19%" : "-16%" }} />
          <div style={{ position: "absolute", left: pad, right: pad, top: vertical ? "11%" : "15%" }}>
            <div style={{ fontSize: sub * 0.65, letterSpacing: "0.22em", fontWeight: 900, color: ORANGE }}>MADE FOR YOUR WORLD</div>
            <div style={{ color: CREAM, fontSize: title * 0.78, lineHeight: 0.96, letterSpacing: "-0.065em", fontWeight: 950, marginTop: 24 }}>GOOD FINDS.<br /><span style={{ color: ORANGE }}>GREAT FEELING.</span></div>
          </div>
          <div style={{ position: "absolute", left: vertical ? "10%" : "55%", top: vertical ? "46%" : "42%", width: vertical ? "80%" : "35%", height: vertical ? "37%" : "46%", borderRadius: 36, background: "#292621", border: "2px solid rgba(255,255,255,.18)", boxShadow: "0 40px 100px rgba(0,0,0,.4)", padding: 18, boxSizing: "border-box", transform: `rotate(${vertical ? -2 : 3}deg)` }}>
            <div style={{ background: CREAM, borderRadius: 24, width: "100%", height: "100%", padding: "8%", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 14 }}>
              <Wordmark size={width * (vertical ? 0.09 : 0.047)} />
              <div style={{ fontSize: width * (vertical ? 0.05 : 0.025), fontWeight: 900, color: INK, marginTop: 5 }}>Discover something good.</div>
              <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                {["⌂", "✦", "◈", "✳"].map((symbol, i) => <div key={symbol} style={{ borderRadius: 16, background: i === 1 ? "#FFE0AD" : "#F1E4D4", display: "grid", placeItems: "center", fontSize: width * (vertical ? 0.12 : 0.06), color: i === 1 ? "#9A4B00" : ORANGE }}>{symbol}</div>)}
              </div>
              <div style={{ background: ORANGE, color: INK, borderRadius: 999, padding: "12px 18px", fontSize: width * (vertical ? 0.034 : 0.018), fontWeight: 900, textAlign: "center" }}>SHOP UNIQUE</div>
            </div>
          </div>
          <Grain />
        </Scene>
      </Sequence>

      <Sequence from={545} durationInFrames={180}>
        <Scene start={545} end={725} bg={ORANGE}>
          <AbsoluteFill style={{ background: ORANGE }} />
          <div style={{ position: "absolute", width: width * 1.25, height: width * 1.25, borderRadius: "50%", border: `2px solid rgba(25,23,20,0.14)`, left: vertical ? "-12%" : "35%", top: vertical ? "33%" : "-50%" }} />
          <div style={{ position: "absolute", width: width * 0.95, height: width * 0.95, borderRadius: "50%", border: `2px solid rgba(25,23,20,0.14)`, left: vertical ? "10%" : "50%", top: vertical ? "43%" : "-26%" }} />
          <div style={{ position: "absolute", left: pad, right: pad, top: vertical ? "14%" : "22%" }}>
            <div style={{ color: INK, fontSize: sub * 0.65, letterSpacing: "0.2em", fontWeight: 900 }}>YOUR NEXT FAVOURITE IS CLOSER</div>
            <div style={{ color: INK, fontSize: title * 0.88, lineHeight: 0.93, letterSpacing: "-0.07em", fontWeight: 950, marginTop: 26 }}>MAKE ROOM<br />FOR UNIQUE.</div>
          </div>
          <div style={{ position: "absolute", left: pad, bottom: vertical ? "14%" : "16%", borderRadius: 999, background: INK, color: CREAM, padding: "20px 34px", fontSize: sub * 0.9, fontWeight: 900, letterSpacing: "0.02em" }}>SHOP UNIQUE KITCHEN ↗</div>
          <Grain />
        </Scene>
      </Sequence>

      <Sequence from={715} durationInFrames={185}>
        <Scene start={715} end={900} bg={CREAM}>
          <AbsoluteFill style={{ background: CREAM }} />
          <div style={{ position: "absolute", width: width * 1.1, height: width * 1.1, borderRadius: "50%", background: ORANGE, opacity: 0.12, left: vertical ? "-8%" : "45%", top: vertical ? "35%" : "-60%" }} />
          <div style={{ position: "absolute", left: pad, right: pad, top: vertical ? "33%" : "28%", transform: `scale(${outroScale})`, transformOrigin: "left center" }}>
            <Wordmark size={title * 1.22} />
            <div style={{ fontSize: sub, fontWeight: 800, color: INK, marginTop: 28, lineHeight: 1.25 }}>Home. Living. Fashion. More.<br /><span style={{ color: "#8A5A20" }}>All in one place.</span></div>
          </div>
          <div style={{ position: "absolute", bottom: height * 0.12, left: pad, right: pad, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20 }}>
            <div style={{ fontSize: sub * 0.58, fontWeight: 900, letterSpacing: "0.16em", color: INK }}>UNIQUE KITCHEN</div>
            <div style={{ width: width * 0.16, height: 5, background: ORANGE, borderRadius: 9 }} />
          </div>
          <Grain />
        </Scene>
      </Sequence>
    </AbsoluteFill>
  );
};