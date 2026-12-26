import { DataTexture, RedFormat } from 'three';
import { CITIES, nearestHordeSite, OUTBREAK_RULES, type Difficulty } from '../outbreak';

type SurvivorMode = Exclude<Difficulty, 'apocalypse'>;
interface Infection { x: number; z: number; hp: number; city?: string }

const size = 256;
const cityIndex = new Map(CITIES.map((city, index) => [city.district, index]));
const indexAt = (x: number, z: number) => cityIndex.get(nearestHordeSite(x, z).district)!;

// Match the square-root projection in scorchFacade. Extra resolution downtown
// separates the closely spaced neighborhoods without a large terrain texture.
function districtPixels() {
  const pixels = new Uint8Array(size * size);
  const axis = Array.from({ length: size }, (_, i) => {
    const value = ((i + .5) / size - .5) * 200;
    return value * Math.abs(value);
  });
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) pixels[z * size + x] = indexAt(axis[x], axis[z]);
  }
  return pixels;
}
let pixels: Uint8Array | undefined;

/** Both street debris and the shared building shaders read the same damage.
 * Only occupied cities accumulate time. Clearing one preserves its scars. */
export class DistrictDamage {
  private readonly indices = pixels ??= districtPixels();
  private readonly occupied = new Set<number>();
  private readonly seconds = new Float64Array(CITIES.length);
  private readonly levels = new Uint8Array(CITIES.length);
  private readonly map = new Uint8Array(size * size);
  readonly texture = new DataTexture(this.map, size, size, RedFormat);
  revision = 0;
  private elapsed = 0;

  constructor() {
    this.texture.needsUpdate = true;
  }

  at(x: number, z: number) {
    return this.levels[indexAt(x, z)] / 255;
  }

  update(mode: SurvivorMode, dt: number, active: readonly Infection[], distant: readonly Infection[]) {
    this.elapsed += dt;
    if (this.elapsed < 1) return;
    this.occupied.clear();
    for (const group of [active, distant]) {
      for (const z of group) {
        if (z.hp <= 0) continue;
        const index = indexAt(z.x, z.z);
        z.city = CITIES[index].district;
        this.occupied.add(index);
      }
    }
    let changed = false;
    for (const index of this.occupied) {
      const seconds = this.seconds[index] += this.elapsed;
      // Sixteen steps from clean to fully burned. Never upload per frame.
      const stage = Math.min(16, Math.floor(16 * seconds / OUTBREAK_RULES[mode].ruinSeconds));
      const level = Math.round(stage * 255 / 16);
      if (this.levels[index] === level) continue;
      this.levels[index] = level;
      changed = true;
    }
    this.elapsed = 0;
    if (!changed) return;
    for (let i = 0; i < this.map.length; i++) this.map[i] = this.levels[this.indices[i]];
    this.texture.needsUpdate = true;
    this.revision++;
  }
}
