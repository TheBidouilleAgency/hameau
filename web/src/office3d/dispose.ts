// Freeing what a part of the scene holds on the GPU. three.js keeps geometries, materials, textures
// and skeletons' bone textures alive until dispose() is called: removing an object from the scene
// is not enough. Shared resources (the loaded models, the material and geometry caches) must be
// kept, hence the `keep` test.

import type * as THREE from "three";

type Resource = THREE.BufferGeometry | THREE.Material | THREE.Texture | THREE.Skeleton;

/** Every geometry, material, texture and skeleton reachable from `root`. */
export function resourcesOf(root: THREE.Object3D, into = new Set<Resource>()): Set<Resource> {
  root.traverse((o) => {
    const m = o as Partial<THREE.Mesh & THREE.SkinnedMesh>;
    if (m.geometry) into.add(m.geometry);
    if (m.skeleton) into.add(m.skeleton);
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats) {
      into.add(mt);
      for (const v of Object.values(mt)) if ((v as THREE.Texture | null)?.isTexture) into.add(v as THREE.Texture);
    }
  });
  return into;
}

/** Disposes what `root` holds, except what `keep` says is shared. Returns how many were freed. */
export function disposeTree(root: THREE.Object3D, keep: (r: Resource) => boolean = () => false): number {
  let n = 0;
  for (const r of resourcesOf(root)) {
    if (keep(r)) continue;
    r.dispose();
    n++;
  }
  return n;
}
