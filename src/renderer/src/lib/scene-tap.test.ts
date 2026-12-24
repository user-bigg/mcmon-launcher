import { describe, expect, it } from 'vitest';
import { isInZone, pointInLayer, stackTap, tossClip, trackClip, zoneCentre } from './scene-tap';

const toss = { floor: 160, goal: 238, speed: 40, gravity: 200 };

describe('a click on a scene', () => {
  it('is counted in pixels of the layer, with the shift the layer has now', () => {
    const layer = { left: 100, width: 768, bottom: 500 };
    expect(pointInLayer({ clientX: 100, clientY: 499 }, layer, 2)).toEqual([0, 175]);
    expect(pointInLayer({ clientX: 301, clientY: 400 }, layer, 2)).toEqual([100, 126]);
    expect(pointInLayer({ clientX: 301, clientY: 400 }, { ...layer, left: 90 }, 2)).toEqual([
      105, 126,
    ]);
    expect(pointInLayer({ clientX: 100, clientY: 499 }, { ...layer, width: 400 }, 2)[0]).toBe(92);
  });

  it('is in a zone up to its far edge, and the centre of the zone moves with the layer', () => {
    const zone = { layer: 'farm', box: [10, 20, 30, 40] } as const;
    expect([isInZone(zone, [10, 20]), isInZone(zone, [39, 59])]).toEqual([true, true]);
    expect([isInZone(zone, [40, 59]), isInZone(zone, [39, 60])]).toEqual([false, false]);
    const layer = { left: 90, width: 768, bottom: 500 };
    const centre = zoneCentre(zone, layer, 2);
    expect(centre).toEqual({ clientX: 140, clientY: 228 });
    expect(pointInLayer(centre, layer, 2)).toEqual([25, 40]);
  });
});

describe('the way of a tossed item', () => {
  it('falls with acceleration by whole pixels, then rides at one speed', () => {
    const clip = tossClip(toss, 0, [0, 0], [198, 60]);
    expect(clip.ms).toBeCloseTo(2000);
    const [frames = []] = clip.tracks;
    expect(frames).toHaveLength(102);
    expect(frames[0]).toMatchObject({ offset: 0, easing: 'step-end' });
    expect(frames[25]?.offset).toBeCloseTo(0.25);
    expect(frames[100]).toMatchObject({ offset: 0.5, easing: 'steps(40)' });
    expect(frames[101]?.offset).toBe(1);
  });

  it('leaves the floor on a whole tick of the scene, whenever it was clicked', () => {
    for (const now of [4, 137, 1010.5, 98_765.4]) {
      const clip = tossClip(toss, now, [0, 0], [198, 60]);
      const [leaves, arrives] = (clip.tracks[0] ?? []).slice(-2);
      expect(leaves?.easing).toBe('steps(40)');
      const left = now + (leaves?.offset ?? 0) * clip.ms;
      expect(Math.abs(left / 25 - Math.round(left / 25))).toBeLessThan(1e-6);
      expect(left - now - 1000).toBeGreaterThanOrEqual(-1e-6);
      expect(left - now - 1000).toBeLessThan(25);
      expect(arrives?.offset).toBe(1);
    }
  });

  it('never leaves before it was clicked, however the tick is rounded', () => {
    for (const speed of [7, 30, 40, 60, 90, 120]) {
      for (let tick = 1; tick <= 400; tick += 1) {
        const now = (tick * 1000) / speed;
        for (const at of [now, now * (1 + Number.EPSILON), now * (1 - Number.EPSILON)]) {
          const clip = tossClip({ ...toss, speed }, at, [0, 0], [198, 170]);
          const offsets = (clip.tracks[0] ?? []).map((frame) => frame.offset ?? 0);
          expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('below the floor stands on it at once, past the goal rides back', () => {
    const clip = tossClip(toss, 0, [238, 160], [278, 170]);
    expect(clip.ms).toBeCloseTo(1000);
    expect(clip.tracks[0]?.map((frame) => frame.transform)).toEqual([
      `translate(${String(4000 / 384)}%, 0%)`,
      'translate(0%, 0%)',
    ]);
  });

  it('with no way to go stands at the goal and takes no time', () => {
    const clip = tossClip(toss, 0, [238, 160], [238, 170]);
    expect(clip).toEqual({ start: 0, ms: 0, tracks: [[{ transform: 'translate(0%, 0%)' }]] });
  });
});

describe('a track played once', () => {
  it('is moved so that its point falls on the click', () => {
    const track = {
      path: [
        [0, 0, 0, 0],
        [1, 0, 0, 0],
      ] as const,
    };
    const anim = { type: 'track', dur: 2, delay: 0, amp: 2, dir: 1, still: 0 } as const;
    const clip = trackClip(
      { ...anim, track: { path: [...track.path] } },
      300,
      [100, 88],
      [196, 132],
    );
    expect(clip.start).toBe(300);
    expect(clip.ms).toBe(2000);
    expect(clip.tracks[0]?.[0]?.transform).toBe('translate(25%, 25%)');
  });
});

it('tap layers lie right above the layer they name, in their own order', () => {
  const names = stackTap(
    [{ name: 'sky' }, { name: 'belt' }, { name: 'front' }],
    [
      { name: 'ore', after: 'belt' },
      { name: 'star', after: 'sky' },
      { name: 'chips', after: 'belt' },
    ],
  ).map((item) => item.name);
  expect(names).toEqual(['sky', 'star', 'belt', 'ore', 'chips', 'front']);
});
