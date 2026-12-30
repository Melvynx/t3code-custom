import { expect, it } from "vite-plus/test";

import "~/index.css";
import { render } from "../../../test/render";
import { VoiceLevelLine } from "./VoiceLevelLine";

it("draws a new level when notified, without a render", async () => {
  const history = new Float32Array(64);
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  await using screen = await render(
    <VoiceLevelLine subscribe={subscribe} history={history} className="h-8 w-16 text-black" />,
  );
  const canvas = screen.container.querySelector("canvas")!;
  const inked = () => {
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let alpha = 0;
    for (let index = 3; index < data.length; index += 4) alpha += data[index]!;
    return alpha;
  };
  const silent = inked();
  expect(silent).toBeGreaterThan(0);

  history.fill(1);
  for (const listener of listeners) listener();
  expect(inked()).toBeGreaterThan(silent);

  await screen.unmount();
  expect(listeners.size).toBe(0);
});

it("draws the trail in from the end, a bar for a voice and a dot for a pause", async () => {
  const history = new Float32Array(64).fill(-1);
  // Two levels a bar: silence, a voice, then silence again as the smoothed level falls.
  history.set([0, 0, 0.5, 0.8, 0.8 * Math.exp(-0.25), 0.8 * Math.exp(-0.5)], 58);
  await using screen = await render(
    <VoiceLevelLine history={history} fadeEdges="trail" className="h-5 w-8 text-black" />,
  );
  const canvas = screen.container.querySelector("canvas")!;
  const scale = canvas.width / canvas.clientWidth;
  const context = canvas.getContext("2d")!;
  const heightAt = (x: number) => {
    const { data } = context.getImageData(Math.round(x * scale), 0, 1, canvas.height);
    let rows = 0;
    for (let index = 3; index < data.length; index += 4) if (data[index]! > 100) rows += 1;
    return rows / scale;
  };
  // Nothing was heard before the first three bars from the end.
  expect([30, 23, 16, 9, 2].map(heightAt)).toEqual([2, 20, 2, 0, 0]);
});
