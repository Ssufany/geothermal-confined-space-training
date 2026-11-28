import * as THREE from "three";

export type TargetId = "fan" | "well" | "coworker" | "alarm" | "winch" | "victim";

const C = {
  sky: 0xaebfb7, ground: 0x7d8b80, concrete: 0xb7b8aa, dark: 0x17231f,
  green: 0x245c50, orange: 0xe46f32, yellow: 0xf0b93e, steel: 0x71827d,
  pipe: 0xbcc8c0, red: 0xa84635, white: 0xf2efe5, skin: 0xd6a079,
};

function material(color: number, roughness = 0.8): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.08 });
}
function box(parent: THREE.Object3D, size: [number, number, number], pos: [number, number, number], color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material(color));
  mesh.position.set(...pos); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function cylinder(parent: THREE.Object3D, radius: number, height: number, pos: [number, number, number], color: number, segments = 16): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, segments), material(color));
  mesh.position.set(...pos); mesh.castShadow = true; parent.add(mesh); return mesh;
}
function rodBetween(parent: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, radius: number, color: number): THREE.Mesh {
  const delta = new THREE.Vector3().subVectors(b, a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, delta.length(), 10), material(color));
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
  mesh.castShadow = true; parent.add(mesh); return mesh;
}
function labelSprite(text: string, color = "#173f36"): THREE.Sprite {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(244,241,234,.94)"; ctx.fillRect(4, 12, 504, 96);
  ctx.strokeStyle = color; ctx.lineWidth = 5; ctx.strokeRect(4, 12, 504, 96);
  ctx.fillStyle = color; ctx.font = `bold ${text.length > 10 ? 32 : 46}px Microsoft YaHei, sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, 256, 62);
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.scale.set(3.6, 0.9, 1); sprite.renderOrder = 20; return sprite;
}
function createWorker(main: number, helmet: number): THREE.Group {
  const g = new THREE.Group();
  const torso = box(g, [0.72, 0.92, 0.4], [0, 1.2, 0], main);
  box(g, [0.76, 0.12, 0.43], [0, 1.42, 0], C.yellow);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 10), material(C.skin)); head.position.y = 1.9; g.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.31, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), material(helmet));
  hat.position.y = 2.03; g.add(hat); cylinder(g, 0.34, 0.06, [0, 2.02, 0], helmet, 16);
  const leftArm = box(g, [0.2, 0.82, 0.22], [-0.5, 1.18, 0], main);
  const rightArm = box(g, [0.2, 0.82, 0.22], [0.5, 1.18, 0], main);
  const leftLeg = box(g, [0.25, 0.85, 0.28], [-0.22, 0.43, 0], C.dark);
  const rightLeg = box(g, [0.25, 0.85, 0.28], [0.22, 0.43, 0], C.dark);
  g.userData = { torso, leftArm, rightArm, leftLeg, rightLeg };
  return g;
}

export class StationScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.1, 120);
  readonly renderer: THREE.WebGLRenderer;
  readonly player = createWorker(C.green, C.yellow);
  readonly coworker = createWorker(0x637a73, 0xe8e0c8);
  readonly victim = createWorker(C.orange, C.yellow);
  readonly targets: Record<TargetId, THREE.Vector3> = {
    fan: new THREE.Vector3(-5, 0, 2), well: new THREE.Vector3(0, 0, 2.6),
    coworker: new THREE.Vector3(3, 0, 2), alarm: new THREE.Vector3(6, 0, 4),
    winch: new THREE.Vector3(-2.8, 0, 1), victim: new THREE.Vector3(3.8, 0, -1),
  };
  private readonly fanRotor = new THREE.Group();
  private readonly gasLayers: THREE.Mesh[] = [];
  private readonly steam: THREE.Mesh[] = [];
  private walkTime = 0;
  private elapsed = 0;
  private cameraYaw = 0;
  private victimLift = 0;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(C.sky); this.scene.fog = new THREE.Fog(C.sky, 30, 70);
    this.scene.add(new THREE.HemisphereLight(0xe6f0e9, 0x43534b, 2.2));
    const sun = new THREE.DirectionalLight(0xfff4df, 3.2); sun.position.set(9, 18, 10);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -20; sun.shadow.camera.right = 20;
    sun.shadow.camera.top = 20; sun.shadow.camera.bottom = -20; this.scene.add(sun);
    this.buildStation();
    this.scene.add(this.player, this.coworker, this.victim);
    this.player.position.set(0, 0, 7); this.coworker.position.set(3.4, 0, 3.2);
    this.victim.position.set(0, 0.32, 0); this.victim.rotation.z = Math.PI / 2; this.victim.visible = false;
    this.camera.position.set(9, 11, 14); this.camera.lookAt(0, 0, 2);
    this.resize();
  }

  private buildStation(): void {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(42, 36), material(C.ground));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; this.scene.add(floor);
    box(this.scene, [15, 0.16, 12], [0, 0.02, 1], C.concrete);
    // Geothermal station and insulated pipe rack.
    box(this.scene, [12, 5, 5], [0, 2.5, -11], 0x5f7169);
    box(this.scene, [12.8, 0.45, 5.8], [0, 5.15, -11], C.dark);
    for (let i = -2; i <= 2; i++) box(this.scene, [1.2, 1.8, 0.12], [i * 2.1, 2.2, -8.43], 0x91b4aa);
    for (const x of [-8, 8]) {
      cylinder(this.scene, 0.48, 10, [x, 2.2, -5.8], C.pipe, 20).rotation.z = Math.PI / 2;
      cylinder(this.scene, 0.62, 0.16, [x - 3, 2.2, -5.8], C.steel, 20).rotation.z = Math.PI / 2;
      box(this.scene, [0.3, 2.2, 0.3], [x - 3, 1.1, -5.8], C.dark);
    }
    const stationLabel = labelSprite("地热换热站"); stationLabel.position.set(0, 6, -10); this.scene.add(stationLabel);
    // Open well, rim, dark shaft and visible teaching layers.
    cylinder(this.scene, 2.05, 0.35, [0, 0.18, 0], C.steel, 32);
    const opening = new THREE.Mesh(new THREE.CircleGeometry(1.75, 32), material(0x101816));
    opening.rotation.x = -Math.PI / 2; opening.position.y = 0.37; this.scene.add(opening);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.92, 0.16, 10, 32), material(C.yellow));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.43; this.scene.add(rim);
    const layerColors = [0xd3b650, 0x5c9b86, 0xd76d45];
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: layerColors[i], transparent: true, opacity: 0.18, depthWrite: false });
      const gas = new THREE.Mesh(new THREE.CylinderGeometry(1.55 - i * 0.08, 1.55 - i * 0.08, 0.35, 24), mat);
      gas.position.set(0, 0.52 + i * 0.33, 0); this.scene.add(gas); this.gasLayers.push(gas);
    }
    const wellLabel = labelSprite("阀门井", "#9e3d2c"); wellLabel.position.set(0, 3.4, 0); this.scene.add(wellLabel);
    // Tripod and winch.
    const apex = new THREE.Vector3(0, 4.2, 0);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 + Math.PI / 6;
      rodBetween(this.scene, new THREE.Vector3(Math.cos(a) * 2.4, 0.2, Math.sin(a) * 2.4), apex, 0.1, C.yellow);
    }
    cylinder(this.scene, 0.32, 0.55, [-2.4, 0.75, 0.5], C.orange, 16).rotation.z = Math.PI / 2;
    rodBetween(this.scene, apex, new THREE.Vector3(0, 0.4, 0), 0.025, C.dark);
    // Fan with animated rotor and duct.
    box(this.scene, [1.7, 1.4, 1.1], [-5, 0.85, 2], C.green);
    const fanRing = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.09, 10, 24), material(C.steel));
    fanRing.position.set(-5, 0.92, 2.58); this.scene.add(fanRing);
    this.fanRotor.position.set(-5, 0.92, 2.61);
    for (let i = 0; i < 4; i++) {
      const blade = box(this.fanRotor, [0.16, 0.9, 0.06], [0, 0, 0], C.pipe); blade.rotation.z = i * Math.PI / 4;
    }
    this.scene.add(this.fanRotor);
    rodBetween(this.scene, new THREE.Vector3(-4.3, 0.8, 1.6), new THREE.Vector3(-1.2, 0.45, 0.4), 0.24, 0x364b45);
    const fanLabel = labelSprite("防爆风机"); fanLabel.position.set(-5, 2.6, 2); this.scene.add(fanLabel);
    // Alarm point and equipment cabinet.
    box(this.scene, [1.2, 2.2, 0.7], [6, 1.1, 4], C.orange);
    box(this.scene, [0.7, 0.7, 0.08], [6, 1.35, 4.39], C.dark);
    const alarmLabel = labelSprite("报警点", "#9e3d2c"); alarmLabel.position.set(6, 3, 4); this.scene.add(alarmLabel);
    // Safety fence and signage.
    for (const x of [-8.5, 8.5]) {
      for (let z = -2; z <= 7; z += 3) cylinder(this.scene, 0.07, 1.4, [x, 0.7, z], C.yellow, 8);
      rodBetween(this.scene, new THREE.Vector3(x, 1.25, -2), new THREE.Vector3(x, 1.25, 7), 0.045, C.yellow);
    }
    const warning = labelSprite("有限空间  未经许可严禁入内", "#9e3d2c"); warning.position.set(0, 2.1, 8.8); warning.scale.set(6.2, 1.1, 1); this.scene.add(warning);
    // Small pooled steam puffs; no runtime allocation.
    for (let i = 0; i < 14; i++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.15 + (i % 3) * 0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe9f0e9, transparent: true, opacity: 0.22, depthWrite: false }));
      puff.userData.offset = i / 14; this.scene.add(puff); this.steam.push(puff);
    }
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h, false);
  }

  setLevel(level: 5 | 7): void {
    this.player.position.set(0, 0, 7); this.player.rotation.set(0, 0, 0);
    this.coworker.position.set(3.4, 0, 3.2); this.coworker.rotation.set(0, 0, 0);
    this.victimLift = 0; this.victim.visible = level === 7;
    this.victim.position.set(0, 0.4, 0); this.victim.rotation.set(0, 0, Math.PI / 2);
    this.cameraYaw = 0;
  }

  movePlayer(x: number, z: number, yaw: number, dt: number): boolean {
    const length = Math.hypot(x, z); if (length < 0.05) return false;
    const nx = x / Math.max(1, length), nz = z / Math.max(1, length);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const dx = (nx * cos - nz * sin) * 4.2 * dt;
    const dz = (-nx * sin - nz * cos) * 4.2 * dt;
    const nextX = THREE.MathUtils.clamp(this.player.position.x + dx, -10, 10);
    const nextZ = THREE.MathUtils.clamp(this.player.position.z + dz, -6.5, 10);
    const radius = Math.hypot(nextX, nextZ);
    if (radius > 2.45) { this.player.position.x = nextX; this.player.position.z = nextZ; }
    this.player.rotation.y = Math.atan2(-dx, -dz);
    this.walkTime += dt * 9;
    return true;
  }

  nearest(targets: TargetId[]): { id: TargetId; distance: number } | null {
    let best: { id: TargetId; distance: number } | null = null;
    for (const id of targets) {
      const p = id === "coworker" ? this.coworker.position : id === "victim" ? this.victim.position : this.targets[id];
      const distance = Math.hypot(this.player.position.x - p.x, this.player.position.z - p.z);
      if (!best || distance < best.distance) best = { id, distance };
    }
    return best;
  }

  updateCamera(yaw: number, dt: number): void {
    this.cameraYaw += (yaw - this.cameraYaw) * Math.min(1, dt * 8);
    const target = this.player.position;
    const distance = window.innerWidth < 700 ? 13.5 : 12;
    const desired = new THREE.Vector3(target.x + Math.sin(this.cameraYaw) * distance, 10.5, target.z + Math.cos(this.cameraYaw) * distance);
    this.camera.position.lerp(desired, Math.min(1, dt * 5));
    this.camera.lookAt(target.x, 0.8, target.z - 1.5);
  }

  setVictimLift(progress: number): void {
    this.victimLift = THREE.MathUtils.clamp(progress, 0, 1);
    const p = this.victimLift;
    this.victim.position.set(THREE.MathUtils.lerp(0, 3.8, p), 0.4 + Math.sin(p * Math.PI) * 2.8, THREE.MathUtils.lerp(0, -1, p));
    if (p >= 1) this.victim.rotation.z = Math.PI / 2;
  }

  update(dt: number, ventilating: boolean, ventilationProgress: number, moving: boolean, yaw: number): void {
    this.elapsed += dt;
    if (ventilating) this.fanRotor.rotation.z -= dt * 15;
    for (let i = 0; i < this.gasLayers.length; i++) {
      const mat = this.gasLayers[i].material as THREE.MeshBasicMaterial;
      mat.opacity = Math.max(0.025, 0.22 * (1 - ventilationProgress * 0.85));
      this.gasLayers[i].rotation.y += dt * (0.12 + i * 0.04);
    }
    for (let i = 0; i < this.steam.length; i++) {
      const puff = this.steam[i]; const phase = (this.elapsed * 0.09 + puff.userData.offset) % 1;
      puff.position.set(-7.8 + Math.sin(phase * 5 + i) * 0.35, 3 + phase * 4, -5.8);
      puff.scale.setScalar(0.7 + phase * 2.2); (puff.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.18;
    }
    const parts = this.player.userData;
    const swing = moving ? Math.sin(this.walkTime) * 0.55 : Math.sin(this.elapsed * 1.8) * 0.025;
    parts.leftArm.rotation.x = swing; parts.rightArm.rotation.x = -swing;
    parts.leftLeg.rotation.x = -swing; parts.rightLeg.rotation.x = swing;
    this.coworker.rotation.y = Math.atan2(this.player.position.x - this.coworker.position.x, this.player.position.z - this.coworker.position.z);
    this.updateCamera(yaw, dt);
  }

  render(): void { if (!this.disposed) this.renderer.render(this.scene, this.camera); }
  metrics(): { calls: number; triangles: number; geometries: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, geometries: this.renderer.info.memory.geometries };
  }
  dispose(): void {
    this.disposed = true;
    this.scene.traverse(obj => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Sprite) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) { if ("map" in mat) (mat.map as THREE.Texture | null)?.dispose(); mat.dispose(); }
      }
    });
    this.renderer.dispose();
  }
}
