export const LOW_END_MAX_PARTICLES = 60;
export const MIDRANGE_MAX_PARTICLES = 220;

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  radius: number;
  colorIndex: number;
}

/**
 * Fixed-capacity pre-allocated particle pool for zero per-frame allocations.
 */
export class ParticlePool {
  readonly particles: ReadonlyArray<Particle>;
  private readonly pool: Particle[];
  private readonly capacity: number;

  constructor(capacity: number) {
    this.capacity = Math.max(0, Math.floor(capacity));
    this.pool = Array.from({ length: this.capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      life: 1,
      radius: 1.5,
      colorIndex: 0,
    }));
    this.particles = this.pool;
  }

  getParticles(): ReadonlyArray<Particle> {
    return this.pool;
  }

  spawnAlongEdge(
    edge: ReadonlyArray<{ x: number; y: number }>,
    count: number,
    rng: () => number,
  ): void {
    const edgeLen = edge.length;
    if (edgeLen === 0 || count <= 0 || this.capacity === 0) {
      return;
    }

    const target = Math.floor(count);
    let spawned = 0;

    for (let i = 0; i < this.capacity && spawned < target; i += 1) {
      const p = this.pool[i];
      if (p.active) {
        continue;
      }

      const idx = Math.min(edgeLen - 1, Math.floor(rng() * edgeLen));
      const anchor = edge[idx];

      p.active = true;
      p.x = anchor.x + (rng() - 0.5) * 8;
      p.y = anchor.y + (rng() - 0.5) * 4;
      p.vx = (rng() - 0.5) * 26;
      p.vy = -(28 + rng() * 58);
      p.age = 0;
      p.life = 0.45 + rng() * 0.75;
      p.radius = 1.0 + rng() * 2.1;
      p.colorIndex = Math.floor(rng() * 3) % 3;

      spawned += 1;
    }
  }

  stepParticles(dtSec: number): void {
    if (!Number.isFinite(dtSec) || dtSec <= 0) {
      return;
    }

    const dt = Math.min(dtSec, 0.05);
    const drag = Math.exp(-1.6 * dt);

    for (let i = 0; i < this.capacity; i += 1) {
      const p = this.pool[i];
      if (!p.active) {
        continue;
      }

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }

      // Upward buoyant drift, air drag, and gentle horizontal wander
      p.vy -= 42 * dt;
      p.vx += Math.sin(p.age * 7.5 + p.y * 0.05 + p.colorIndex) * 24 * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  countActive(): number {
    let active = 0;
    for (let i = 0; i < this.capacity; i += 1) {
      if (this.pool[i].active) {
        active += 1;
      }
    }
    return active;
  }

  clear(): void {
    for (let i = 0; i < this.capacity; i += 1) {
      this.pool[i].active = false;
    }
  }
}
