// Written by regions.mjs: where each body's left arm lies on the table (mm, radians), and how far it turns at the shoulder when the body is turned over.
export const PLACED = {
  "male": {
    "shoulder": [
      143.24038,
      1304.36463,
      78
    ],
    "axis": [
      0.98257,
      0.18591,
      0
    ],
    "prone": -0.4319,
    "arm": {
      "at": [
        190.86554,
        1170.99575,
        36.04064
      ],
      "tilt": 0.187,
      "pitch": -0.264
    },
    "forearm": {
      "at": [
        235.61804,
        935.76107,
        -17.67294
      ],
      "tilt": 0.2,
      "pitch": -0.1121
    },
    "thigh": {
      "at": [
        97,
        615,
        85
      ],
      "tilt": -0.07,
      "pitch": 0
    },
    "leg": {
      "at": [
        76,
        195,
        62
      ],
      "tilt": 0,
      "pitch": 0
    }
  },
  "female": {
    "shoulder": [
      157.17826,
      1408.66321,
      69.71825
    ],
    "axis": [
      0.98877,
      0.14944,
      0
    ],
    "prone": -0.46084,
    "arm": {
      "at": [
        211.66064,
        1290.55013,
        25.36181
      ],
      "tilt": 0.15,
      "pitch": -0.31347
    },
    "forearm": {
      "at": [
        265.13852,
        1076.50273,
        -21.89402
      ],
      "tilt": 0.3,
      "pitch": -0.14487
    },
    "thigh": {
      "at": [
        108,
        719,
        92
      ],
      "tilt": 0,
      "pitch": 0
    },
    "leg": {
      "at": [
        133,
        327,
        57
      ],
      "tilt": 0,
      "pitch": 0
    }
  }
} satisfies Record<"male" | "female", Record<"arm" | "forearm" | "thigh" | "leg", { at: number[]; tilt: number; pitch: number }> & { shoulder: number[]; axis: number[]; prone: number }>;
