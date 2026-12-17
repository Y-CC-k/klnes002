// characters/explorer.js — 程序化探險家（神殿迷宮預設角色，抽出供各遊戲共用選用）
// 與 characters/bean.js、GLB 人物同放一處，作為「全部人物」選項池的一員。
import * as THREE from 'three';

function explorerMat(color) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.78, flatShading: true });
}

export function makeExplorerCharacter() {
  const group = new THREE.Group();
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.25, 8), explorerMat(0x2a9d8f));
  cloak.position.y = 0.625;
  cloak.castShadow = true;
  group.add(cloak);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 10), explorerMat(0xffddb3));
  head.position.y = 1.4;
  head.castShadow = true;
  group.add(head);

  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 0.25, 8), explorerMat(0xe9c46a));
  hat.position.y = 1.66;
  group.add(hat);
  return group;
}
