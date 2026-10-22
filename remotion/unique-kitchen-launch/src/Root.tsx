import React from "react";
import { Composition } from "remotion";
import { LaunchTrailer } from "./Trailer";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="UniqueKitchenLandscape"
      component={LaunchTrailer}
      durationInFrames={900}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{ format: "landscape" as const }}
    />
    <Composition
      id="UniqueKitchenVertical"
      component={LaunchTrailer}
      durationInFrames={900}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={{ format: "vertical" as const }}
    />
  </>
);