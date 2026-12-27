import * as THREE from 'three';

export const SABER_BASE = .176;
export const SABER_TIP = 1.39;

/** Drive the blade from the emitter so interrupting a swing reverses
 * extension smoothly, without moving the grip in the palm. */
export function saberExtension(length: number, attacking: boolean, dt: number) {
  return THREE.MathUtils.clamp(length + dt*(attacking ? 9 : -6),0,1);
}

/** Single turned metal hilt, with the grip centred on the player's palm. */
export function forgeSaber() {
  const grip = new THREE.Group();
  grip.name = 'Violet saber';
  grip.position.set(-.012, -.075, .041);
  const emitter = new THREE.Group();
  emitter.name = 'Retractable blade';
  emitter.position.z = SABER_BASE;
  emitter.visible = false;
  grip.add(emitter);
  const profile: THREE.Vector2[] = [];
  const bands: THREE.Color[] = [];
  const ring = (z: number, r: number, color: number) => {
    profile.push(new THREE.Vector2(r, z));
    bands.push(new THREE.Color(color));
  };
  const silver = 0xd4e1ef, black = 0x20192d, gold = 0xffb842;
  ring(-.17, 0, black);
  ring(-.163, .031, silver);
  ring(-.14, .031, gold);
  for (let i = 0; i < 8; i++) {
    ring(-.134 + .026*i, .023, black);
    ring(-.116 + .026*i, .027, black);
    ring(-.113 + .026*i, .027, silver);
  }
  ring(.079, .03, gold);
  ring(.092, .031, gold);
  ring(.096, .028, black);
  ring(.127, .028, black);
  ring(.132, .038, silver);
  ring(.158, .041, silver);
  ring(.17, .04, gold);
  ring(SABER_BASE, .021, black);
  const handle = new THREE.LatheGeometry(profile, 16).rotateX(Math.PI/2);
  const colors = new THREE.BufferAttribute(new Float32Array(handle.attributes.position.count*3), 3);
  for (let i = 0; i < colors.count; i++) {
    const {r,g,b} = bands[i % bands.length];
    colors.setXYZ(i,r,g,b);
  }
  handle.setAttribute('color',colors);
  grip.add(new THREE.Mesh(handle,new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .29, metalness: .64,
  })));
  // Concentric rounded shells keep the glow legible in daylight without
  // introducing a screen-wide bloom pass or another dynamic light.
  for (const [radius, color, opacity] of [
    [.017, 0xfff6ff, 1], [.029, 0xc45aff, .55], [.044, 0x8300ff, .33],
    [.068, 0x920aff, .17], [.101, 0x9c29ff, .075],
  ]) {
    const blade = new THREE.Mesh(
      new THREE.CapsuleGeometry(radius, SABER_TIP-SABER_BASE-radius, 4, 12).rotateX(Math.PI/2),
      new THREE.MeshBasicMaterial({
        color, opacity, transparent: opacity < 1, depthWrite: opacity === 1, toneMapped: false, fog: false,
      }),
    );
    blade.position.z = (SABER_TIP-SABER_BASE-radius)/2;
    emitter.add(blade);
  }
  return {grip,emitter};
}
