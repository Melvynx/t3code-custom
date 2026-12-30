import { expect, it } from "vite-plus/test";

import {
  smoothVoiceLevel,
  VOICE_LEVEL_FULL_SCALE,
  VOICE_LEVELS_PER_SECOND,
  voiceLoudness,
} from "./voiceLevel";

it("reads each moment's loudness back from the smoothed levels", () => {
  const heard = (decibels: number) => 10 ** (decibels / 20) / VOICE_LEVEL_FULL_SCALE;
  let previous = 0;
  const loudness = [-60, -30, -14, -60, -60].map((decibels) => {
    const level = smoothVoiceLevel(previous, heard(decibels), 1 / VOICE_LEVELS_PER_SECOND);
    const read = voiceLoudness(previous, level);
    previous = level;
    return Number(read.toFixed(3));
  });
  // A pause is silent at once, while the smoothed level is still falling.
  expect(loudness).toEqual([0, 0.5, 1, 0, 0]);
  expect(previous).toBeGreaterThan(heard(-30));
});

it("is silent before anything was heard", () => {
  expect(voiceLoudness(-1, 0)).toBe(0);
  expect(voiceLoudness(-1, -1)).toBe(0);
});
