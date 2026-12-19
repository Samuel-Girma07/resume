export interface OrbDot {
  x: number;
  y: number;
  z: number;
  r: number;
  white: number;
  a?: number;
}

export interface OrbLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  white: number;
  a?: number;
  w: number;
}

export interface OrbFrame {
  dots: OrbDot[];
  lines: OrbLine[];
}

export const M: Record<string, (size: number, tSec: number, opts: unknown) => OrbFrame>;
export function r(state: string, size: number): {
  mode: string;
  speed: number;
  opts: unknown;
};
export function p(
  ctx: CanvasRenderingContext2D,
  frame: OrbFrame,
  dark: boolean
): void;
