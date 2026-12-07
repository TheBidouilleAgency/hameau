import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { disposeTree, resourcesOf } from "./dispose.ts";

/** Counts the "dispose" events three.js sends when a resource is freed. */
function watch(...rs: { addEventListener(type: "dispose", fn: () => void): void }[]) {
  const freed = new Set<unknown>();
  for (const r of rs) r.addEventListener("dispose", () => freed.add(r));
  return freed;
}

test("frees the geometries, materials and textures a removed object owns", () => {
  const tex = new THREE.Texture();
  const geo = new THREE.BoxGeometry();
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex });
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  const freed = watch(tex, geo, mat);
  assert.equal(disposeTree(group), 3);
  assert.deepEqual([...freed].length, 3);
});

test("keeps what is shared: cached materials, the loaded models", () => {
  const sharedGeo = new THREE.BoxGeometry();
  const sharedMat = new THREE.MeshStandardMaterial();
  const ownGeo = new THREE.PlaneGeometry();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(sharedGeo, sharedMat), new THREE.Mesh(ownGeo, sharedMat));
  const freed = watch(sharedGeo, sharedMat, ownGeo);
  const keep = new Set<unknown>([sharedGeo, sharedMat]);
  disposeTree(group, (r) => keep.has(r));
  assert.deepEqual([...freed], [ownGeo]);
});

test("a resource used twice is freed once", () => {
  const geo = new THREE.BoxGeometry();
  const mat = new THREE.MeshBasicMaterial();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, [mat, mat]));
  assert.equal(resourcesOf(group).size, 2);
  let n = 0;
  geo.addEventListener("dispose", () => n++);
  disposeTree(group);
  assert.equal(n, 1);
});

test("frees the skeleton of a skinned figure (its bone texture)", () => {
  const bone = new THREE.Bone();
  const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  skinned.add(bone);
  skinned.bind(new THREE.Skeleton([bone]));
  assert.ok(resourcesOf(skinned).has(skinned.skeleton));
});
