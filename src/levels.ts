// Every level uses the same 1000 x 620 board. y grows downwards.

export const BOARD_W = 1000;
export const BOARD_H = 620;

export interface Wall { x: number; y: number; w: number; h: number; angle?: number }
export interface Level {
  name: string;
  ball: { x: number; y: number };
  cup: { x: number; y: number }; // centre of the cup's floor
  ink: number;
  walls?: Wall[];
  lava?: Wall[];
  bumpers?: { x: number; y: number; r: number }[];
  spinner?: { x: number; y: number; len: number; speed: number };
}

export const LEVELS: Level[] = [
  { name: "First line", ball: { x: 200, y: 110 }, cup: { x: 720, y: 580 }, ink: 700 },
  { name: "In the way", ball: { x: 150, y: 100 }, cup: { x: 850, y: 580 }, ink: 800, walls: [{ x: 440, y: 300, w: 120, h: 320 }] },
  { name: "Up on a shelf", ball: { x: 130, y: 70 }, cup: { x: 860, y: 380 }, ink: 900, walls: [{ x: 790, y: 380, w: 150, h: 240 }] },
  { name: "Wrong way", ball: { x: 560, y: 70 }, cup: { x: 150, y: 580 }, ink: 650, walls: [{ x: 420, y: 230, w: 320, h: 22, angle: 0.4 }] },
  { name: "Zig zag", ball: { x: 100, y: 90 }, cup: { x: 900, y: 580 }, ink: 1000, walls: [{ x: 300, y: 0, w: 40, h: 300 }, { x: 650, y: 450, w: 40, h: 170 }] },
  { name: "Hot floor", ball: { x: 900, y: 80 }, cup: { x: 110, y: 580 }, ink: 900, lava: [{ x: 250, y: 585, w: 600, h: 35 }] },
  { name: "Pinball", ball: { x: 500, y: 60 }, cup: { x: 860, y: 580 }, ink: 650, bumpers: [{ x: 400, y: 250, r: 34 }, { x: 600, y: 250, r: 34 }, { x: 500, y: 410, r: 40 }] },
  { name: "Easy on the ink", ball: { x: 220, y: 90 }, cup: { x: 560, y: 580 }, ink: 320 },
  { name: "Back left", ball: { x: 850, y: 70 }, cup: { x: 150, y: 400 }, ink: 850, walls: [{ x: 40, y: 400, w: 240, h: 22 }], lava: [{ x: 0, y: 585, w: 1000, h: 35 }] },
  { name: "Spinner", ball: { x: 200, y: 70 }, cup: { x: 820, y: 580 }, ink: 750, spinner: { x: 520, y: 360, len: 260, speed: 1.4 } },
  { name: "Under the lid", ball: { x: 500, y: 60 }, cup: { x: 500, y: 580 }, ink: 700, walls: [{ x: 360, y: 240, w: 280, h: 22 }], lava: [{ x: 300, y: 585, w: 140, h: 35 }, { x: 560, y: 585, w: 140, h: 35 }] },
  { name: "Grand finale", ball: { x: 90, y: 70 }, cup: { x: 900, y: 420 }, ink: 1100, walls: [{ x: 840, y: 420, w: 120, h: 200 }], lava: [{ x: 300, y: 585, w: 540, h: 35 }], bumpers: [{ x: 520, y: 330, r: 36 }] },
];
