import * as THREE from 'three';

/**
 * Generates a high-dynamic-range Vice Sunset + Neon Horizon PMREM environment map
 * so metallic supercars, glass skyscrapers, wet asphalt, and golden armor reflect realistically.
 */
export function buildViceHDRIEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();

  // Gradient HDR-like sky sphere
  const skyGeo = new THREE.SphereGeometry(50, 32, 24);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 groundBounce = vec3(0.08, 0.06, 0.14);
        vec3 horizonGlow  = vec3(2.2, 0.72, 0.35);
        vec3 viceMagenta  = vec3(1.35, 0.25, 0.75);
        vec3 zenithSky    = vec3(0.06, 0.10, 0.28);

        vec3 col = groundBounce;
        col = mix(col, horizonGlow, smoothstep(-0.18, 0.04, y));
        col = mix(col, viceMagenta, smoothstep(0.02, 0.28, y));
        col = mix(col, zenithSky, smoothstep(0.25, 0.85, y));

        // Blazing sun specular hotspot for crisp car & gold reflections
        vec3 sunDir = normalize(vec3(0.75, 0.19, -0.63));
        float sunDot = max(dot(normalize(vDir), sunDir), 0.0);
        col += vec3(6.0, 3.8, 1.5) * pow(sunDot, 48.0);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Neon city horizon bounce panels so chrome & glass catch cyan/pink highlights
  const stripGeo = new THREE.BoxGeometry(12, 2.5, 0.5);
  const pinkBounce = new THREE.Mesh(
    stripGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.2, 1.2) }),
  );
  pinkBounce.position.set(-22, -2, 18);
  pinkBounce.lookAt(0, 0, 0);
  envScene.add(pinkBounce);

  const cyanBounce = new THREE.Mesh(
    stripGeo,
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 2.2, 2.0) }),
  );
  cyanBounce.position.set(22, -2, 18);
  cyanBounce.lookAt(0, 0, 0);
  envScene.add(cyanBounce);

  const renderTarget = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  return renderTarget.texture;
}
