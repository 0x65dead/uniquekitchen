import {Config} from '@remotion/cli/config';

/*
 * This box also runs the Unique Kitchen production backend, so the renderer is
 * deliberately throttled: two workers, never the default of one-per-core.
 * The CLI flags in package.json repeat these; the config is the floor in case
 * someone renders without them.
 */
Config.setConcurrency(2);
Config.setVideoImageFormat('jpeg');
Config.setOverwriteOutput(true);

// No GPU on this host. Swangle is the software path that still antialiases
// SVG strokes correctly; the default would soften the brass rules.
Config.setChromiumOpenGlRenderer('swangle');
