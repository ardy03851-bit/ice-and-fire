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
      bg0: '#04060c',
      bg1: '#0e1424',
      fire: '#ff5a3c',
      ice: '#3f8cff',
      tile: '#efe9dd',
      tileBand: '#e5ded1',
      tileEdge: '#b9b1a0',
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
      bg0: '#03070e',
      bg1: '#0a1726',
      fire: '#ff6a45',
      ice: '#2f8cff',
      tile: '#e6eff6',
      tileBand: '#dde8f0',
      tileEdge: '#aebfcc',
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
      bg0: '#070406',
      bg1: '#1a0f0c',
      fire: '#ff4d2e',
      ice: '#ffb648',
      tile: '#f3e6cf',
      tileBand: '#ecdfc9',
      tileEdge: '#bda98a',
    },
    music: { root: 48, scale: [0, 2, 3, 5, 7, 8, 11], progression: [0, 1, 4, 3], groove: 1.5 },
  },
];
