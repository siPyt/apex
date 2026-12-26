import * as THREE from 'three';
import { WebGLObjects } from 'three/src/renderers/webgl/WebGLObjects.js';
import { expect, it } from 'vitest';
import { renderDirectScene } from '../../../src/engine/renderScene';

it.each([19, 285])('uploads the current skeleton and cape after each shadow refresh at %i m/s', speed => {
  const bone = new THREE.Bone();
  const body = new THREE.SkinnedMesh();
  body.bind(new THREE.Skeleton([bone]));
  const cloth = new THREE.BufferAttribute(new Float32Array(3), 3);
  const cape = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', cloth));
  const info = { render: { frame: 0 } };
  let uploaded = -1;
  // Use Three's real upload cache with a CPU stand-in for the WebGL buffers.
  const objects = new WebGLObjects({} as WebGLRenderingContext, {
    get: (mesh: THREE.Mesh) => mesh.geometry,
    update: (geometry: THREE.BufferGeometry) => {
      if (geometry === cape.geometry) uploaded = cloth.version;
    },
  }, {}, info);
  const submit = () => {
    objects.update(body);
    objects.update(cape);
  };
  const shadowMap = { enabled: true, autoUpdate: false, needsUpdate: false };
  const renderer = {
    info, shadowMap,
    render() {
      // WebGLRenderer r170 projects the main scene, then advances the
      // counter and submits the shadow casters only on refresh frames.
      submit();
      info.render.frame++;
      if (shadowMap.enabled && (shadowMap.autoUpdate || shadowMap.needsUpdate)) {
        submit();
        shadowMap.needsUpdate = false;
      }
    },
  } as THREE.WebGLRenderer;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  for (let i = 0; i < 15; i++) {
    shadowMap.autoUpdate = i < 2;
    shadowMap.needsUpdate = i % 3 === 0;
    shadowMap.enabled = i < 10;
    bone.position.z -= speed / 60;
    bone.updateMatrixWorld();
    cloth.setZ(0, bone.position.z);
    cloth.needsUpdate = true;

    renderDirectScene(renderer, scene, camera);

    expect(body.skeleton.boneMatrices[14]).toBeCloseTo(bone.position.z, 4);
    expect(uploaded).toBe(cloth.version);
  }
});
