/** The microphone posts this many levels a second. */
export const VOICE_LEVELS_PER_SECOND = 20;
/** Loudness of a full scale level, as a fraction of the loudest sound. */
export const VOICE_LEVEL_FULL_SCALE = 0.25;

/** Rises quickly and falls slowly, in seconds, so brief peaks stay soft. */
const RISE_SECONDS = 0.075;
const FALL_SECONDS = 0.2;

/** The level after `target` was heard for `seconds`. */
export function smoothVoiceLevel(level: number, target: number, seconds: number): number {
  const decay = Math.exp(-seconds / (target > level ? RISE_SECONDS : FALL_SECONDS));
  return target + (level - target) * decay;
}

/** What was heard to move the level from `previous` to `level`: silent as soon as the voice is. */
function heardVoiceLevel(previous: number, level: number): number {
  const seconds = level > previous ? RISE_SECONDS : FALL_SECONDS;
  const decay = Math.exp(-1 / VOICE_LEVELS_PER_SECOND / seconds);
  return Math.min(1, Math.max(0, (level - previous * decay) / (1 - decay)));
}

// Loudness of a silent room and of a voice close to the microphone.
const QUIET_DECIBELS = -46;
const LOUD_DECIBELS = -14;

/** How loud the voice was between two levels, from 0 in silence to 1, as evenly as it is heard. */
export function voiceLoudness(previous: number, level: number): number {
  const amplitude = heardVoiceLevel(Math.max(0, previous), Math.max(0, level));
  const decibels = 20 * Math.log10(amplitude * VOICE_LEVEL_FULL_SCALE);
  return Math.min(1, Math.max(0, (decibels - QUIET_DECIBELS) / (LOUD_DECIBELS - QUIET_DECIBELS)));
}
