// characters/bean.js — 人物共用模組（與 characters/ 內的 GLB 人物同放一處）
// makeBeanCharacter：程序化糖豆人（拼字生存戰造型），供跑酷賽／神殿迷宮共用（原本各遊戲自帶一份複本）
// normalizeCharacterModel：以實際邊界正規化（高度 1.8、置中貼地）；flipToMinusZ=true 時轉向 -Z（跑酷賽用）
import * as THREE from 'three';

export function makeBeanCharacter(colorHex, bibText) {
  const group = new THREE.Group();
  const bodyG = new THREE.Group(); group.add(bodyG);
  const col = new THREE.Color(colorHex);
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.5, 0.55, 6, 18), new THREE.MeshStandardMaterial({ color: col, roughness: 0.38 }));
  body.position.y = 0.98; body.castShadow = true; bodyG.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 18, 14), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, transparent: true, opacity: 0.9 }));
  belly.scale.set(0.82, 1.0, 0.55); belly.position.set(0, 0.78, 0.30); bodyG.add(belly);
  const bibCanvas = document.createElement('canvas'); bibCanvas.width = 256; bibCanvas.height = 192;
  const bx = bibCanvas.getContext('2d');
  bx.fillStyle = '#ffffff'; bx.beginPath(); bx.roundRect(10, 10, 236, 172, 30); bx.fill();
  bx.lineWidth = 14; bx.strokeStyle = colorHex; bx.stroke();
  bx.font = '900 88px "Arial Black", Arial, sans-serif'; bx.textAlign = 'center'; bx.textBaseline = 'middle';
  bx.fillStyle = '#26304d'; bx.fillText(bibText, 128, 102);
  const bibTex = new THREE.CanvasTexture(bibCanvas); bibTex.colorSpace = THREE.SRGBColorSpace;
  [false, true].forEach(isBack => {
    const bib = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.4), new THREE.MeshBasicMaterial({ map: bibTex, transparent: true }));
    bib.position.set(0, 0.92, isBack ? -0.515 : 0.545);
    if (isBack) bib.rotation.y = Math.PI;
    bodyG.add(bib);
  });
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.34, 20, 16), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }));
  face.scale.set(1.05, 0.82, 0.5); face.position.set(0, 1.32, 0.38); bodyG.add(face);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x181828 });
  [-0.13, 0.13].forEach(ex => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), eyeMat); e.position.set(ex, 1.36, 0.55); bodyG.add(e); });
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.022, 8, 16, Math.PI), eyeMat);
  mouth.position.set(0, 1.22, 0.555); mouth.rotation.z = Math.PI; bodyG.add(mouth);
  [-1, 1].forEach(side => {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.32, 4, 10), new THREE.MeshStandardMaterial({ color: col, roughness: 0.42 }));
    arm.position.set(side * 0.58, 0.98, 0); arm.rotation.z = side * 0.5; arm.castShadow = true; bodyG.add(arm);
  });
  return group;
}

export function normalizeCharacterModel(model, flipToMinusZ = false) {
  const initBox = new THREE.Box3().setFromObject(model);
  const initSize = initBox.getSize(new THREE.Vector3());
  if (initSize.y > 0) model.scale.setScalar(1.8 / initSize.y);
  if (flipToMinusZ) model.rotation.y = Math.PI; // glTF 角色通常面向 +Z，跑酷賽需轉向 -Z（跑道前方）
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  model.position.set(-center.x, -box.min.y, -center.z);
  model.userData.baseY = model.position.y;
}
