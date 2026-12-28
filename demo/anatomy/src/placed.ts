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
    "prone": -0.37793,
    "arm": {
      "at": [
        190.86537,
        1170.99663,
        36.03768
      ],
      "tilt": 0.187,
      "pitch": -0.26402
    },
    "forearm": {
      "at": [
        235.61849,
        935.75899,
        -17.64407
      ],
      "tilt": 0.2,
      "pitch": -0.11181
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
    "prone": -0.4368,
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
    }
  }
} satisfies Record<"male" | "female", Record<"arm" | "forearm", { at: number[]; tilt: number; pitch: number }> & { shoulder: number[]; axis: number[]; prone: number }>;
