import { useEffect, useRef } from "react";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import { cn } from "~/lib/utils";
import { voiceLoudness } from "~/speech/voiceLevel";

const BAR_WIDTH = 2;
const BAR_PITCH = 5;
const MIN_BAR_HEIGHT = 2;
const LEVEL_GAIN = 2.5;
const LEVEL_CURVE = 0.75;
// Fractions of the row over which bars fade in from the oldest end and out at the newest.
const OLD_EDGE_FADE = 0.28;
const NEW_EDGE_FADE = 0.06;
// The symmetric row: one bar per 4px, and a fixed height under reduced motion.
const SYMMETRIC_BAR_PITCH = 4;
const SYMMETRIC_STILL_HEIGHT = 7;
// The trail: two levels per bar, so it moves slowly enough to read as a history of the voice.
const TRAIL_BAR_PITCH = 7;
const TRAIL_LEVELS_PER_BAR = 2;

/**
 * The loudest moment of the trail's bar, counted from the newest, or null before the recording. A bar
 * keeps its levels as it moves on, so only the newest one still grows.
 */
function trailLoudness(history: Float32Array, received: number, bar: number): number | null {
  const newest = received % TRAIL_LEVELS_PER_BAR || TRAIL_LEVELS_PER_BAR;
  const start = history.length - newest - bar * TRAIL_LEVELS_PER_BAR;
  const end = bar === 0 ? history.length : start + TRAIL_LEVELS_PER_BAR;
  if (start < 0 || history[end - 1]! < 0) return null;
  let loudness = 0;
  for (let index = start; index < end; index++) {
    loudness = Math.max(loudness, voiceLoudness(history[index - 1] ?? 0, history[index]!));
  }
  return loudness;
}

/**
 * One row of thin bars that scrolls the microphone level across its full width, in the
 * text color it inherits. It draws `history` (newest last) when it mounts and each time
 * `subscribe` notifies, outside React and never on a timer; the history lives with the recording,
 * so a remounted row shows the same bars.
 */
export function VoiceLevelLine(props: {
  /** Notifies whenever `history`, which is mutated in place, gains a level. Absent, the bars hold still. */
  subscribe?: ((listener: () => void) => () => void) | undefined;
  history: Float32Array;
  /**
   * Bars dissolve toward both ends, the older end more slowly, so a full-width row has no hard
   * edge. `symmetric` instead tapers the bars' height toward both ends, as a capsule does. `trail`
   * comes in from the end as the voice is heard, an even bar per moment and a dot for silence.
   */
  fadeEdges?: boolean | "symmetric" | "trail";
  className?: string;
}) {
  const { subscribe, history, fadeEdges = false } = props;
  const symmetric = fadeEdges === "symmetric";
  const trail = fadeEdges === "trail";
  const prefersReducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- draws each microphone level on the canvas as it arrives, without a React render
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    // A pop-out window has its own pixel ratio and styles.
    const view = canvas?.ownerDocument.defaultView;
    if (!canvas || !context || !view) return;
    let received = 0;
    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const scale = view.devicePixelRatio || 1;
      if (
        canvas.width !== Math.round(width * scale) ||
        canvas.height !== Math.round(height * scale)
      ) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, width, height);
      context.fillStyle = view.getComputedStyle(canvas).color;
      const bars = symmetric
        ? // An odd count puts one bar on the center line.
          2 * Math.floor(width / (2 * SYMMETRIC_BAR_PITCH)) + 1
        : Math.max(1, Math.floor((width + BAR_PITCH - BAR_WIDTH) / BAR_PITCH));
      // Ordinary speech sits low on the meter's scale, so the gain and curve lift it to fill the row.
      const lift = (level: number) => Math.min(1, Math.max(0, level) * LEVEL_GAIN) ** LEVEL_CURVE;
      const current = lift(history[history.length - 1] ?? 0);
      if (trail) {
        context.globalAlpha = prefersReducedMotion ? 0.4 + current * 0.6 : 1;
        const trailBars = Math.floor((width - BAR_WIDTH) / TRAIL_BAR_PITCH) + 1;
        for (let bar = 0; bar < trailBars; bar++) {
          const loudness = prefersReducedMotion ? 0.4 : trailLoudness(history, received, bar);
          if (loudness === null) continue;
          const x = width - BAR_WIDTH - bar * TRAIL_BAR_PITCH;
          const barHeight = Math.max(MIN_BAR_HEIGHT, loudness * height);
          context.beginPath();
          context.roundRect(
            Math.round(x * scale) / scale,
            (height - barHeight) / 2,
            BAR_WIDTH,
            barHeight,
            BAR_WIDTH / 2,
          );
          context.fill();
        }
        return;
      }
      // Hairlines on a high density screen read thinner, so the bars widen a touch there.
      const symmetricBarWidth = scale < 2 ? BAR_WIDTH : 2.15;
      for (let bar = 0; bar < bars; bar++) {
        // Reduced motion holds every bar still and lets only its opacity follow the voice.
        const level = prefersReducedMotion ? 0.4 : lift(history[history.length - bars + bar] ?? 0);
        const position = bars > 1 ? bar / (bars - 1) : 1;
        if (symmetric) {
          // 0 at either end, 1 at the center: the bars shorten toward the capsule's rounded ends.
          const center = Math.max(0, 1 - Math.abs(2 * position - 1));
          const barHeight = prefersReducedMotion
            ? SYMMETRIC_STILL_HEIGHT
            : MIN_BAR_HEIGHT + (height - 3) * level * (0.33 + 0.67 * Math.sqrt(center));
          context.globalAlpha = 0.28 + 0.72 * (prefersReducedMotion ? current : level);
          // Bars sit on whole device pixels so they stay crisp.
          const x = Math.round(position * (width - symmetricBarWidth) * scale) / scale;
          context.beginPath();
          context.roundRect(
            x,
            (height - barHeight) / 2,
            symmetricBarWidth,
            barHeight,
            symmetricBarWidth / 2,
          );
          context.fill();
          continue;
        }
        const barHeight = Math.max(MIN_BAR_HEIGHT, level * height);
        const edge = fadeEdges
          ? Math.min(1, position / OLD_EDGE_FADE, (1 - position) / NEW_EDGE_FADE)
          : 1;
        const voice = prefersReducedMotion ? 0.3 + current * 0.6 : 0.4 + level * 0.6;
        context.globalAlpha = voice * edge;
        context.beginPath();
        context.roundRect(bar * BAR_PITCH, (height - barHeight) / 2, BAR_WIDTH, barHeight, 1);
        context.fill();
      }
    };
    draw();
    return subscribe?.(() => {
      received += 1;
      draw();
    });
  }, [prefersReducedMotion, history, subscribe, fadeEdges, symmetric, trail]);

  return <canvas ref={canvasRef} aria-hidden className={cn("block min-w-0", props.className)} />;
}
