import type { Point } from "./api";

// Project the latest fix onto the planned route in local kilometers.
// Suppress the estimate if the truck is off the planned route.
export function remainingRouteKm(line: Point[], truck: Point): number | null {
  const kilometersPerDegree = 111.195;
  const eastScale = kilometersPerDegree * Math.cos((truck[1] * Math.PI) / 180);
  let remaining = 0;
  let estimate: number | null = null;
  let nearest = 0.5;
  for (let i = line.length - 1; i > 0; i--) {
    const [ax, ay] = [
      (line[i - 1][0] - truck[0]) * eastScale,
      (line[i - 1][1] - truck[1]) * kilometersPerDegree,
    ];
    const [bx, by] = [
      (line[i][0] - truck[0]) * eastScale,
      (line[i][1] - truck[1]) * kilometersPerDegree,
    ];
    const dx = bx - ax;
    const dy = by - ay;
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const along = Math.max(
      0,
      Math.min(1, -(ax * dx + ay * dy) / (length * length)),
    );
    const offset = Math.hypot(ax + along * dx, ay + along * dy);
    if (offset < nearest) {
      nearest = offset;
      estimate = remaining + length * (1 - along);
    }
    remaining += length;
  }
  return estimate;
}
