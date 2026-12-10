// Level data. Each number is a signed sweep in degrees:
//   |180| = 1 beat straight run, |90| = 1/2 beat corner, |45| = 1/4 beat bend.
// Positive = clockwise, negative = counter-clockwise.
//
// These are intentionally short (16-24 second) sketches: the point is a solid,
// expandable base rather than a finished campaign.

export const LEVEL_DEFS = [
  {
    id: 'ember-waltz',
    name: 'Ember Waltz',
    subtitle: 'learn the orbit',
    difficulty: 1,
    bpm: 112,
    leadInBeats: 4,
    arcs: [
      // A — straight run with two right angles
      180, 180, 90, 90, 180, 180, 90, 90,
      // B — mirror turn, then a gentle bend
      180, 180, -90, -90, 180, 45, 45, 90,
      // C — broken rhythm
      180, 90, 90, 180, 180, 180, 45, 45,
      90, 90, 180, 180, 180, 90, 90, 180,
      // D — resolve
      180, 180, 45, 45, 45, 45, 180, 180,
      90, 90, 180, 180, 90, 90, 180, 180,
    ],
    palette: {
      bg0: '#06040c',
      bg1: '#150a14',
      fire: '#ff6a3d',
      ice: '#5be7ff',
      path: '#6d5b9c',
    },
    music: { root: 45, scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 2, 4], groove: 1 },
  },
  {
    id: 'glacier-run',
    name: 'Glacier Run',
    subtitle: 'quarter-beat cuts',
    difficulty: 2,
    bpm: 128,
    leadInBeats: 4,
    arcs: [
      180, 180, 180, 90, 90, 45, 45, 90,
      180, -45, -45, 90, 90, 180, 180, 180,
      90, 90, 45, 45, 90, 90, 180, 180,
      180, 180, -90, -90, 45, 45, 45, 45,
      90, 90, 180, 180, 90, -45, -45, 90,
      180, 180, 180, 180, 90, 90, 45, 45,
      90, 90, 180, 180, 180, 180, 180, 180,
    ],
    palette: {
      bg0: '#03060e',
      bg1: '#08121f',
      fire: '#ff7a4d',
      ice: '#39d8ff',
      path: '#3f6d8f',
    },
    music: { root: 43, scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 3, 6, 4], groove: 1.2 },
  },
  {
    id: 'solar-flare',
    name: 'Solar Flare',
    subtitle: 'no room to breathe',
    difficulty: 3,
    bpm: 152,
    leadInBeats: 4,
    arcs: [
      180, 90, 90, 180, 90, -90, 45, 45,
      90, 90, 180, 180, 45, 45, 45, 45,
      90, 90, 90, -90, 180, 180, 180, 180,
      45, 45, 90, 90, 45, 45, 180, 180,
      180, 90, 90, 45, 45, 90, 90, 180,
      180, -90, -90, 180, 180, 45, 45, 180,
      90, 90, 180, 180, 90, 90, 180, 180,
      45, 45, 45, 45, 90, 90, 180, 180,
    ],
    palette: {
      bg0: '#0b0306',
      bg1: '#1a0608',
      fire: '#ff4d2e',
      ice: '#ffd05a',
      path: '#8a4a3a',
    },
    music: { root: 48, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 1, 4, 3], groove: 1.5 },
  },
];
