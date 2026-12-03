export const GUITAR_SHOTS = {
  home: { angle: -.08, pitch: .12, zoom: 1.12, x: .71, y: .53, focus: 0, energy: .15 },
  create: { angle: -.23, pitch: .08, zoom: 1.16, x: .64, y: .52, focus: 0, energy: .34 },
  choose: { angle: -.43, pitch: -.04, zoom: 1.45, x: .24, y: .57, focus: 0, energy: .25 },
  covers: { angle: -.23, pitch: .12, zoom: 1.25, x: .24, y: .54, focus: 0, energy: .4 },
  propias: { angle: .25, pitch: .18, zoom: 1.4, x: .23, y: .57, focus: 0, energy: .5 },
  song: { angle: -.28, pitch: -.08, zoom: 1.82, x: .2, y: .64, focus: 0, energy: 1 },
  compose: { angle: .33, pitch: .3, zoom: 1.14, x: .16, y: .55, focus: 0, energy: .2 },
  chord: { angle: -.16, pitch: .06, zoom: 1.72, x: .13, y: .65, focus: 0, energy: .3 },
  about: { angle: -.67, pitch: .12, zoom: 1.25, x: .25, y: .54, focus: 0, energy: .15 },
};

export function guitarZoomPulse(progress) {
  if (progress <= 0 || progress >= 1) return 0;
  if (progress < .16) return progress / .16;
  return Math.exp(-(progress - .16) * 9) * (1 - progress) / .84;
}
