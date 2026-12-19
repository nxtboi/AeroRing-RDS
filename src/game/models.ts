import * as THREE from 'three';
import { getFrame, getLivery, getMotor, getProp } from './parts';
import { ARENA, getFidaGoalSpec } from './physics';
import type { ProceduralTextureSet } from './textures';
import type { DroneLoadout, FidaClass, TeamId } from './types';

export interface DroneVisualHandle {
  group: THREE.Group;
  cageGroup: THREE.Group;
  propRotors: THREE.Group[];
  propBlurDiscs: THREE.Mesh[];
  ledMeshes: THREE.Mesh[];
  hitFlashMeshes: THREE.Mesh[];
  shadowDisc: THREE.Mesh;
  boostGlow: THREE.Mesh;
  updateLoadout: (loadout: DroneLoadout, team: TeamId, isStriker: boolean) => void;
  dispose: () => void;
}

interface GeodesicGraph {
  vertices: THREE.Vector3[];
  edges: Array<[number, number]>;
}

let _icoCache: GeodesicGraph | null = null;
let _truncIcoCache: GeodesicGraph | null = null;

function getIcosahedronGraph(): GeodesicGraph {
  if (_icoCache) return _icoCache;
  const t = (1 + Math.sqrt(5)) / 2;
  const raw: Array<[number, number, number]> = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0],
    [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const vertices = raw.map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
  const minDist = vertices[0].distanceTo(vertices[1]);
  // Find exact shortest neighbor chord length (icosahedron edge length)
  let edgeLen = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = vertices[i].distanceTo(vertices[j]);
      if (d < edgeLen) edgeLen = d;
    }
  }
  const refLen = Math.min(minDist, edgeLen);
  const edges: Array<[number, number]> = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = vertices[i].distanceTo(vertices[j]);
      if (d <= refLen * 1.06) {
        edges.push([i, j]);
      }
    }
  }
  _icoCache = { vertices, edges };
  return _icoCache;
}

/**
 * Generates an exact Truncated Icosahedron (60 vertices, 90 edges: 12 pentagons + 20 hexagons)
 * matching real-world championship FIDA Class 40 / Class 20 drone soccer exoskeleton spheres.
 */
function getTruncatedIcosahedronGraph(): GeodesicGraph {
  if (_truncIcoCache) return _truncIcoCache;
  const ico = getIcosahedronGraph();
  const vertices: THREE.Vector3[] = [];
  for (const [a, b] of ico.edges) {
    const va = ico.vertices[a];
    const vb = ico.vertices[b];
    vertices.push(new THREE.Vector3().lerpVectors(va, vb, 1 / 3).normalize());
    vertices.push(new THREE.Vector3().lerpVectors(va, vb, 2 / 3).normalize());
  }
  let minDist = Infinity;
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = vertices[i].distanceTo(vertices[j]);
      if (d > 0.05 && d < minDist) minDist = d;
    }
  }
  const edges: Array<[number, number]> = [];
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      const d = vertices[i].distanceTo(vertices[j]);
      if (d <= minDist * 1.12) {
        edges.push([i, j]);
      }
    }
  }
  _truncIcoCache = { vertices, edges };
  return _truncIcoCache;
}

function createRoundedPlateGeometry(
  width: number,
  length: number,
  radius: number,
  depth: number,
  bevel = 0.004,
): THREE.ExtrudeGeometry {
  const hw = width / 2;
  const hl = length / 2;
  const r = Math.min(radius, hw * 0.45, hl * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hl);
  shape.lineTo(hw - r, -hl);
  shape.quadraticCurveTo(hw, -hl, hw, -hl + r);
  shape.lineTo(hw, hl - r);
  shape.quadraticCurveTo(hw, hl, hw - r, hl);
  shape.lineTo(-hw + r, hl);
  shape.quadraticCurveTo(-hw, hl, -hw, hl - r);
  shape.lineTo(-hw, -hl + r);
  shape.quadraticCurveTo(-hw, -hl, -hw + r, -hl);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, depth / 2, 0);
  return geo;
}

function createAirfoilBladeGeometry(length: number, maxChord: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  // Realistic scimitar FPV racing propeller planform
  shape.moveTo(0.012, -maxChord * 0.34);
  shape.quadraticCurveTo(length * 0.35, -maxChord * 0.52, length * 0.8, -maxChord * 0.36);
  shape.quadraticCurveTo(length, -maxChord * 0.14, length, maxChord * 0.12);
  shape.quadraticCurveTo(length * 0.92, maxChord * 0.44, length * 0.58, maxChord * 0.5);
  shape.quadraticCurveTo(length * 0.24, maxChord * 0.44, 0.012, maxChord * 0.28);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.0055,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0018,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -0.0028, 0);
  return geo;
}

function disposeObjectSubtree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry) geos.add(mesh.geometry);
      if (Array.isArray(mesh.material)) mesh.material.forEach((m) => mats.add(m));
      else if (mesh.material) mats.add(mesh.material);
    }
  });
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
}

/**
 * Builds an ultra-realistic, high-craft FIDA Drone Soccer quadcopter & exoskeleton sphere:
 * - Instanced Truncated Icosahedron (soccer-ball pentagon/hexagon) or AeroRib flat carbon cage
 * - Molded nylon-glass/titanium junction hubs + stainless socket-head bolts at every node
 * - Recessed dark aluminum LED channel with frosted team diffuser & Striker crown/nose visor
 * - Chamfered extruded 3K carbon-fiber bottom/top plates + knurled anodized standoffs
 * - Sculpted tapered X-arms with braided motor wires & FC/ESC electronics stack
 * - Copper-wound brushless outrunner motors + machined bells + flanged M5 locknuts
 * - Swept airfoil racing propellers + radial motion-blur streak alpha discs
 * - Labeled 6S 1300mAh LiPo pack + woven Velcro strap + buckle + XT60 connector
 * - Multi-element FPV CMOS camera pod with sapphire AR optics & stubby VTX antenna
 */
export function buildDroneModel(
  loadout: DroneLoadout,
  team: TeamId,
  isStriker: boolean,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): DroneVisualHandle {
  const root = new THREE.Group();
  const cageGroup = new THREE.Group();
  root.add(cageGroup);

  const propRotors: THREE.Group[] = [];
  const propBlurDiscs: THREE.Mesh[] = [];
  const ledMeshes: THREE.Mesh[] = [];
  const hitFlashMeshes: THREE.Mesh[] = [];

  // Grounded contact shadow (sits on turf beneath drone, dynamically scaled/faded in engine)
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });
  const shadowDisc = new THREE.Mesh(new THREE.CircleGeometry(0.88, 24), shadowMat);
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.02;

  // Rear boost exhaust plasma cone
  const boostGeo = new THREE.ConeGeometry(0.2, 0.68, 16, 1, true);
  boostGeo.rotateX(Math.PI / 2);
  const boostMat = new THREE.MeshBasicMaterial({
    color: team === 'blue' ? 0x38bdf8 : 0xfbbf24,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const boostGlow = new THREE.Mesh(boostGeo, boostMat);
  boostGlow.position.set(0, 0, 0.62);
  cageGroup.add(boostGlow);

  const rebuild = (nextLoadout: DroneLoadout, nextTeam: TeamId, nextStriker: boolean) => {
    const toRemove = cageGroup.children.filter((c) => c !== boostGlow);
    for (const child of toRemove) {
      cageGroup.remove(child);
      disposeObjectSubtree(child);
    }
    propRotors.length = 0;
    propBlurDiscs.length = 0;
    ledMeshes.length = 0;
    hitFlashMeshes.length = 0;

    const frame = getFrame(nextLoadout.frameId);
    const motor = getMotor(nextLoadout.motorId);
    const prop = getProp(nextLoadout.propId);
    const livery = getLivery(nextLoadout.liveryId);

    const teamColor = nextTeam === 'blue' ? 0x0ea5e9 : 0xf59e0b;
    const ledColor = nextStriker ? livery.ledHex : teamColor;
    const r = frame.radiusM;

    // Shared PBR materials
    const isTitanium = frame.cageStyle === 'titanium-hex';
    const cageStrutMat = isTitanium
      ? new THREE.MeshStandardMaterial({
          color: 0xaab4c0,
          bumpMap: textures.metalBump,
          bumpScale: 0.004,
          roughness: 0.24,
          metalness: 0.92,
        })
      : new THREE.MeshPhysicalMaterial({
          color: frame.cageStyle === 'ultra-light' ? 0x333c48 : 0xffffff,
          map: textures.carbonMap,
          bumpMap: textures.carbonBump,
          bumpScale: 0.008,
          roughnessMap: textures.carbonRoughness,
          roughness: 0.42,
          metalness: 0.28,
          clearcoat: 0.72,
          clearcoatRoughness: 0.2,
        });

    const hubMat = new THREE.MeshStandardMaterial({
      color: isTitanium ? 0x263140 : 0x161c24,
      ...(isTitanium ? { bumpMap: textures.metalBump, bumpScale: 0.003 } : {}),
      roughness: isTitanium ? 0.3 : 0.56,
      metalness: isTitanium ? 0.84 : 0.16,
    });
    const screwMat = new THREE.MeshStandardMaterial({
      color: 0xdbe2ea,
      roughness: 0.18,
      metalness: 0.96,
    });
    const carbonPlateMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      map: textures.carbonMap,
      bumpMap: textures.carbonBump,
      bumpScale: 0.007,
      roughnessMap: textures.carbonRoughness,
      roughness: 0.4,
      metalness: 0.25,
      clearcoat: 0.68,
      clearcoatRoughness: 0.22,
    });
    const aluMat = new THREE.MeshStandardMaterial({
      color: 0x3e4b5c,
      bumpMap: textures.metalBump,
      bumpScale: 0.003,
      roughness: 0.28,
      metalness: 0.88,
    });
    const anodizedAccentMat = new THREE.MeshStandardMaterial({
      color: ledColor,
      bumpMap: textures.metalBump,
      bumpScale: 0.002,
      roughness: 0.24,
      metalness: 0.86,
    });
    const ledDiffuserMat = new THREE.MeshStandardMaterial({
      color: ledColor,
      emissive: ledColor,
      emissiveIntensity: nextStriker ? 2.45 : 1.75,
      roughness: 0.18,
      metalness: 0.05,
    });

    // Reusable temp math for instancing
    const _m = new THREE.Matrix4();
    const _pos = new THREE.Vector3();
    const _mid = new THREE.Vector3();
    const _yAxis = new THREE.Vector3();
    const _zAxis = new THREE.Vector3();
    const _xAxis = new THREE.Vector3();
    const _q = new THREE.Quaternion();
    const _scl = new THREE.Vector3();
    const _up = new THREE.Vector3(0, 1, 0);

    // ---------------- 1. REALISTIC GEODESIC EXOSKELETON SPHERE ----------------
    if (frame.cageStyle === 'aero-rib') {
      // Sleek flattened aerodynamic meridian hoops + twin latitude stiffening rings
      const ribGeo = new THREE.TorusGeometry(r, 0.022, 10, 48);
      ribGeo.scale(1, 1, 0.46); // Flatten into razor-sleek aero blade profile!
      const meridians = 6;
      for (let i = 0; i < meridians; i++) {
        const hoop = new THREE.Mesh(ribGeo, cageStrutMat);
        hoop.rotation.y = (i / meridians) * Math.PI;
        hoop.castShadow = !isSoftwareGl;
        hoop.receiveShadow = true;
        cageGroup.add(hoop);
        hitFlashMeshes.push(hoop);
      }
      // Twin horizontal latitude stiffening rings
      for (const latAngle of [-0.52, 0.52]) {
        const latR = Math.cos(latAngle) * r;
        const latY = Math.sin(latAngle) * r;
        const latGeo = new THREE.TorusGeometry(latR, 0.017, 8, 44);
        latGeo.scale(1, 1, 0.58);
        const latRing = new THREE.Mesh(latGeo, cageStrutMat);
        latRing.rotation.x = Math.PI / 2;
        latRing.position.y = latY;
        cageGroup.add(latRing);
        hitFlashMeshes.push(latRing);
      }
      // Machined junction collar hubs at equator & polar caps
      const collarPts: THREE.Vector3[] = [
        new THREE.Vector3(0, r, 0),
        new THREE.Vector3(0, -r, 0),
      ];
      for (let i = 0; i < meridians * 2; i++) {
        const a = (i / (meridians * 2)) * Math.PI * 2;
        collarPts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        collarPts.push(
          new THREE.Vector3(Math.cos(a) * Math.cos(0.52) * r, Math.sin(0.52) * r, Math.sin(a) * Math.cos(0.52) * r),
        );
        collarPts.push(
          new THREE.Vector3(Math.cos(a) * Math.cos(-0.52) * r, Math.sin(-0.52) * r, Math.sin(a) * Math.cos(-0.52) * r),
        );
      }
      const collarGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.022, 6);
      const boltGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.014, 6);
      const collars = new THREE.InstancedMesh(collarGeo, hubMat, collarPts.length);
      const bolts = new THREE.InstancedMesh(boltGeo, screwMat, collarPts.length);
      collarPts.forEach((pt, idx) => {
        _zAxis.copy(pt).normalize();
        _q.setFromUnitVectors(_up, _zAxis);
        _m.compose(pt, _q, _scl.set(1, 1, 1));
        collars.setMatrixAt(idx, _m);
        _pos.copy(pt).addScaledVector(_zAxis, 0.012);
        _m.compose(_pos, _q, _scl.set(1, 1, 1));
        bolts.setMatrixAt(idx, _m);
      });
      collars.instanceMatrix.needsUpdate = true;
      bolts.instanceMatrix.needsUpdate = true;
      cageGroup.add(collars);
      cageGroup.add(bolts);
    } else {
      // Real Truncated Icosahedron (60 vertices, 90 flat chamfered carbon/titanium struts — exact FIDA shell!)
      // or ultra-light Icosahedron (12 vertices, 30 razor ribs)
      const graph =
        frame.cageStyle === 'ultra-light'
          ? getIcosahedronGraph()
          : getTruncatedIcosahedronGraph();

      const strutW =
        frame.cageStyle === 'titanium-hex'
          ? 0.026
          : frame.cageStyle === 'ultra-light'
            ? 0.016
            : 0.022;
      const strutDepth =
        frame.cageStyle === 'titanium-hex'
          ? 0.015
          : frame.cageStyle === 'ultra-light'
            ? 0.011
            : 0.012;

      // Chamfered hexagonal cross-section rib (flat wide face radially outward!)
      const strutGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
      const struts = new THREE.InstancedMesh(strutGeo, cageStrutMat, graph.edges.length);
      struts.castShadow = !isSoftwareGl;
      struts.receiveShadow = true;

      for (let i = 0; i < graph.edges.length; i++) {
        const [ia, ib] = graph.edges[i];
        const va = graph.vertices[ia];
        const vb = graph.vertices[ib];
        _mid.copy(va).add(vb).multiplyScalar(0.5);
        const chordDist = va.distanceTo(vb) * r;
        const midLen = _mid.length();
        // Keep struts seated tightly along exact chord between vertex hubs
        _pos.copy(_mid).normalize().multiplyScalar(r * midLen);

        _yAxis.copy(vb).sub(va).normalize();
        _zAxis.copy(_pos).normalize();
        _xAxis.crossVectors(_yAxis, _zAxis).normalize();
        _zAxis.crossVectors(_xAxis, _yAxis).normalize();

        _m.makeBasis(_xAxis, _yAxis, _zAxis);
        _m.scale(_scl.set(strutW, chordDist * 1.03, strutDepth));
        _m.setPosition(_pos);
        struts.setMatrixAt(i, _m);
      }
      struts.instanceMatrix.needsUpdate = true;
      cageGroup.add(struts);
      hitFlashMeshes.push(struts);

      // Molded nylon-glass / dark gunmetal titanium hexagonal junction hubs + stainless socket fasteners
      const hubRadius =
        frame.cageStyle === 'titanium-hex' ? 0.04 : frame.cageStyle === 'ultra-light' ? 0.028 : 0.034;
      const hubHeight = frame.cageStyle === 'titanium-hex' ? 0.034 : 0.028;
      const hubGeo = new THREE.CylinderGeometry(hubRadius * 0.92, hubRadius * 1.06, hubHeight, 6);
      const boltGeo = new THREE.CylinderGeometry(hubRadius * 0.34, hubRadius * 0.34, 0.012, 6);
      const hubs = new THREE.InstancedMesh(hubGeo, hubMat, graph.vertices.length);
      const bolts = new THREE.InstancedMesh(boltGeo, screwMat, graph.vertices.length);

      for (let i = 0; i < graph.vertices.length; i++) {
        _zAxis.copy(graph.vertices[i]).normalize();
        _q.setFromUnitVectors(_up, _zAxis);
        _pos.copy(_zAxis).multiplyScalar(r * 0.996);
        _m.compose(_pos, _q, _scl.set(1, 1, 1));
        hubs.setMatrixAt(i, _m);

        _pos.copy(_zAxis).multiplyScalar(r * 0.996 + hubHeight * 0.5 + 0.002);
        _m.compose(_pos, _q, _scl.set(1, 1, 1));
        bolts.setMatrixAt(i, _m);
      }
      hubs.instanceMatrix.needsUpdate = true;
      bolts.instanceMatrix.needsUpdate = true;
      cageGroup.add(hubs);
      cageGroup.add(bolts);
    }

    // Subtle recessed equatorial anodized guard ring + diffused LED team strip
    const backingGeo = new THREE.TorusGeometry(r * 0.968, 0.016, 8, 56);
    backingGeo.scale(1, 1, 1.35);
    const backingRing = new THREE.Mesh(backingGeo, hubMat);
    backingRing.rotation.x = Math.PI / 2;
    cageGroup.add(backingRing);

    const ledBandGeo = new THREE.TorusGeometry(r * 0.986, 0.011, 8, 56);
    const ledHalo = new THREE.Mesh(ledBandGeo, ledDiffuserMat);
    ledHalo.rotation.x = Math.PI / 2;
    cageGroup.add(ledHalo);
    ledMeshes.push(ledHalo);

    // Striker Identification: Dual-ring LED crown + glowing forward nose chevron
    if (nextStriker) {
      const crownBack = new THREE.Mesh(new THREE.TorusGeometry(r * 0.56, 0.018, 8, 36), hubMat);
      crownBack.rotation.x = Math.PI / 2;
      crownBack.position.y = r * 0.77;
      cageGroup.add(crownBack);

      const crown = new THREE.Mesh(new THREE.TorusGeometry(r * 0.56, 0.012, 8, 36), ledDiffuserMat);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = r * 0.785;
      cageGroup.add(crown);
      ledMeshes.push(crown);

      // Forward glowing chevron arrow visor mounted on front equator (-Z)
      const chevShape = new THREE.Shape();
      chevShape.moveTo(0, 0.075);
      chevShape.lineTo(0.095, -0.025);
      chevShape.lineTo(0.06, -0.025);
      chevShape.lineTo(0, 0.036);
      chevShape.lineTo(-0.06, -0.025);
      chevShape.lineTo(-0.095, -0.025);
      chevShape.closePath();
      const chevGeo = new THREE.ExtrudeGeometry(chevShape, { depth: 0.012, bevelEnabled: false });
      chevGeo.rotateX(-Math.PI / 2);
      const chevron = new THREE.Mesh(chevGeo, ledDiffuserMat);
      chevron.position.set(0, 0.015, -r * 0.94);
      cageGroup.add(chevron);
      ledMeshes.push(chevron);
    }

    // ---------------- 2. CHAMFERED CNC CARBON AIRFRAME DECK & STACK ----------------
    const bottomPlate = new THREE.Mesh(createRoundedPlateGeometry(0.24, 0.36, 0.04, 0.014, 0.003), carbonPlateMat);
    bottomPlate.position.y = -0.048;
    bottomPlate.castShadow = !isSoftwareGl;
    cageGroup.add(bottomPlate);

    const topPlate = new THREE.Mesh(createRoundedPlateGeometry(0.19, 0.31, 0.035, 0.012, 0.003), carbonPlateMat);
    topPlate.position.y = 0.036;
    topPlate.castShadow = !isSoftwareGl;
    cageGroup.add(topPlate);

    // 4 Knurled Anodized Standoffs connecting bottom & top plates + stainless M3 caps
    const standoffGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.086, 8);
    const m3CapGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.008, 6);
    const standoffCoords: Array<[number, number]> = [
      [-0.075, -0.11], [0.075, -0.11], [-0.075, 0.11], [0.075, 0.11],
    ];
    for (const [sx, sz] of standoffCoords) {
      const col = new THREE.Mesh(standoffGeo, anodizedAccentMat);
      col.position.set(sx, -0.004, sz);
      cageGroup.add(col);
      const cap = new THREE.Mesh(m3CapGeo, screwMat);
      cap.position.set(sx, 0.052, sz);
      cageGroup.add(cap);
    }

    // FC / ESC Electronics Stack sandwiched between carbon plates
    const pcbMat = new THREE.MeshStandardMaterial({
      color: 0x102a22,
      roughness: 0.45,
      metalness: 0.35,
    });
    const escBoard = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.012, 0.135), pcbMat);
    escBoard.position.y = -0.018;
    cageGroup.add(escBoard);
    const fcBoard = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.012, 0.125), pcbMat);
    fcBoard.position.y = 0.008;
    cageGroup.add(fcBoard);

    // Copper solder-edge rim + aluminum low-ESR filter capacitor at rear
    const copperMat = new THREE.MeshStandardMaterial({
      color: 0xc97336,
      bumpMap: textures.metalBump,
      bumpScale: 0.003,
      roughness: 0.28,
      metalness: 0.94,
    });
    const filterCap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.045, 12), aluMat);
    filterCap.rotation.x = Math.PI / 2;
    filterCap.position.set(0.04, -0.005, 0.115);
    cageGroup.add(filterCap);

    // ---------------- 3. SCULPTED TAPERED CARBON X-ARMS & MOTOR WIRES ----------------
    const armOffsets: Array<[number, number]> = [
      [-0.245, -0.245], // FL
      [0.245, -0.245],  // FR
      [-0.245, 0.245],  // BL
      [0.245, 0.245],   // BR
    ];

    const armShape = new THREE.Shape();
    armShape.moveTo(-0.028, 0);
    armShape.lineTo(0.028, 0);
    armShape.lineTo(0.02, 0.28);
    armShape.absarc(0, 0.305, 0.056, -0.5, Math.PI + 0.5, false);
    armShape.lineTo(-0.02, 0.28);
    armShape.closePath();
    const armGeo = new THREE.ExtrudeGeometry(armShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.0025,
      bevelSize: 0.0025,
      bevelSegments: 2,
      curveSegments: 10,
    });
    armGeo.rotateX(Math.PI / 2);

    const wireMat = new THREE.MeshStandardMaterial({
      color: 0x0f141b,
      roughness: 0.72,
      metalness: 0.08,
    });

    for (const [mx, mz] of armOffsets) {
      const armYaw = Math.atan2(mx, mz);
      const armMesh = new THREE.Mesh(armGeo, carbonPlateMat);
      armMesh.position.set(0, -0.028, 0);
      armMesh.rotation.y = armYaw;
      armMesh.castShadow = !isSoftwareGl;
      cageGroup.add(armMesh);

      // Braided silicone motor wire loom neatly taped on top of each arm
      const wireMesh = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.01, 0.22), wireMat);
      wireMesh.position.set(mx * 0.52, -0.018, mz * 0.52);
      wireMesh.rotation.y = armYaw;
      cageGroup.add(wireMesh);
    }

    // ---------------- 4. LABELED 6S LiPo BATTERY, STRAP, BUCKLE & XT60 ----------------
    const batDarkMat = new THREE.MeshStandardMaterial({
      color: 0x111722,
      roughness: 0.44,
      metalness: 0.14,
    });
    const batLabelMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.batteryLabelMap,
      roughness: 0.32,
      metalness: 0.18,
    });
    // Multi-material brick so crisp 6S 1300mAh label sits cleanly on the left/right side wraps
    const battery = new THREE.Mesh(
      new THREE.BoxGeometry(0.145, 0.095, 0.265),
      [batLabelMat, batLabelMat, batDarkMat, batDarkMat, batDarkMat, batDarkMat],
    );
    battery.position.set(0, -0.105, 0);
    battery.castShadow = !isSoftwareGl;
    cageGroup.add(battery);

    // Rubber anti-slip Ummagrip pad between deck & battery
    const foamPad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.012, 0.24), wireMat);
    foamPad.position.set(0, -0.056, 0);
    cageGroup.add(foamPad);

    // Woven Velcro Kevlar strap + brushed metal buckle
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.162, 0.112, 0.044),
      new THREE.MeshStandardMaterial({ color: ledColor, roughness: 0.8, metalness: 0.04 }),
    );
    strap.position.set(0, -0.1, 0);
    cageGroup.add(strap);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.022, 0.054), screwMat);
    buckle.position.set(0.062, -0.105, 0);
    cageGroup.add(buckle);

    // Signature yellow XT60 power plug + rear pigtail
    const xt60Mat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.05 });
    const xt60 = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.022, 0.046), xt60Mat);
    xt60.position.set(-0.02, -0.072, 0.155);
    cageGroup.add(xt60);

    // ---------------- 5. MULTI-ELEMENT FPV CMOS CAMERA POD & VTX ANTENNA ----------------
    const camSideMat = new THREE.MeshStandardMaterial({ color: 0x161d27, roughness: 0.35, metalness: 0.72 });
    for (const sx of [-0.062, 0.062]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.085, 0.11), camSideMat);
      cheek.position.set(sx, 0.068, -0.135);
      cageGroup.add(cheek);
    }
    const camBody = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.082, 0.092), wireMat);
    camBody.position.set(0, 0.068, -0.135);
    camBody.rotation.x = 0.24; // Authentic 15–20° FPV racing uptilt!
    cageGroup.add(camBody);

    // Stepped matte-black threaded lens barrel + anodized focus ring
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.055, 20), camSideMat);
    barrel.rotation.x = Math.PI / 2 - 0.24;
    barrel.position.set(0, 0.076, -0.19);
    cageGroup.add(barrel);

    const focusRing = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.0045, 8, 24), anodizedAccentMat);
    focusRing.rotation.x = -0.24;
    focusRing.position.set(0, 0.078, -0.205);
    cageGroup.add(focusRing);

    // Dark recessed iris + physical sapphire AR front element
    const iris = new THREE.Mesh(
      new THREE.CircleGeometry(0.029, 18),
      new THREE.MeshBasicMaterial({ color: 0x050911 }),
    );
    iris.position.set(0, 0.081, -0.214);
    iris.rotation.x = -0.24 + Math.PI;
    cageGroup.add(iris);

    const lensGlass = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshPhysicalMaterial({
        color: 0x1e6091,
        roughness: 0.04,
        metalness: 0.12,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transmission: isSoftwareGl ? 0 : 0.72,
        transparent: isSoftwareGl,
        opacity: isSoftwareGl ? 0.62 : 1,
      }),
    );
    lensGlass.rotation.x = -Math.PI / 2 - 0.24;
    lensGlass.position.set(0, 0.081, -0.212);
    cageGroup.add(lensGlass);

    // Angled rear VTX stubby pagoda antenna mast + cap
    const antennaMast = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.14, 10), wireMat);
    antennaMast.position.set(0, 0.105, 0.165);
    antennaMast.rotation.x = -0.42;
    cageGroup.add(antennaMast);
    const antennaCap = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.02, 0.042, 12), anodizedAccentMat);
    antennaCap.position.set(0, 0.168, 0.194);
    antennaCap.rotation.x = -0.42;
    cageGroup.add(antennaCap);

    // Rear smoked tail status LED strip (individual red segments)
    const tailHousing = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.026, 0.024), wireMat);
    tailHousing.position.set(0, 0.028, 0.165);
    cageGroup.add(tailHousing);
    const tailLedMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xf43f5e,
      emissiveIntensity: 2.3,
      roughness: 0.2,
    });
    for (let li = -2; li <= 2; li++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.008), tailLedMat);
      seg.position.set(li * 0.028, 0.028, 0.178);
      cageGroup.add(seg);
    }

    // ---------------- 6. COPPER-WOUND BRUSHLESS MOTORS & AIRFOIL PROPS ----------------
    const motorBellMat = new THREE.MeshStandardMaterial({
      color: motor.bellColor,
      bumpMap: textures.metalBump,
      bumpScale: 0.003,
      roughness: 0.22,
      metalness: 0.92,
    });
    const bladeMat = new THREE.MeshPhysicalMaterial({
      color: prop.color,
      roughness: 0.24,
      metalness: 0.1,
      clearcoat: 0.6,
      transparent: true,
      opacity: 0.92,
    });
    const blurMat = new THREE.MeshBasicMaterial({
      color: prop.color,
      map: textures.propBlurAlpha,
      alphaMap: textures.propBlurAlpha,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const motorBaseGeo = new THREE.CylinderGeometry(0.052, 0.054, 0.014, 18);
    const statorGeo = new THREE.CylinderGeometry(0.044, 0.044, 0.024, 16);
    const bellGeo = new THREE.CylinderGeometry(0.052, 0.056, 0.042, 20);
    const ventRingGeo = new THREE.TorusGeometry(0.054, 0.004, 6, 20);
    const shaftGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.036, 10);
    const locknutGeo = new THREE.CylinderGeometry(0.016, 0.021, 0.02, 6);
    const bladeGeo = createAirfoilBladeGeometry(0.165, 0.04);
    const blurGeo = new THREE.CircleGeometry(0.185, 28);

    for (const [mx, mz] of armOffsets) {
      // Base mount
      const base = new THREE.Mesh(motorBaseGeo, aluMat);
      base.position.set(mx, -0.016, mz);
      cageGroup.add(base);

      // Visible copper stator winding core!
      const stator = new THREE.Mesh(statorGeo, copperMat);
      stator.position.set(mx, 0.002, mz);
      cageGroup.add(stator);

      // Machined outrunner aluminum bell + dark cooling band
      const bell = new THREE.Mesh(bellGeo, motorBellMat);
      bell.position.set(mx, 0.028, mz);
      bell.castShadow = !isSoftwareGl;
      cageGroup.add(bell);

      const vent = new THREE.Mesh(ventRingGeo, wireMat);
      vent.rotation.x = Math.PI / 2;
      vent.position.set(mx, 0.022, mz);
      cageGroup.add(vent);

      // Rotor assembly (spins smoothly in engine.ts)
      const rotorGroup = new THREE.Group();
      rotorGroup.position.set(mx, 0.052, mz);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.016, 14), bladeMat);
      rotorGroup.add(hub);

      const shaft = new THREE.Mesh(shaftGeo, screwMat);
      shaft.position.y = 0.008;
      rotorGroup.add(shaft);

      const locknut = new THREE.Mesh(locknutGeo, anodizedAccentMat);
      locknut.position.y = 0.016;
      rotorGroup.add(locknut);

      const bladeCount = prop.blades;
      for (let b = 0; b < bladeCount; b++) {
        const ang = (b / bladeCount) * Math.PI * 2;
        const bladeWrap = new THREE.Group();
        bladeWrap.rotation.y = ang;
        const blade = new THREE.Mesh(bladeGeo, bladeMat);
        blade.rotation.x = 0.26; // Authentic collective airfoil pitch!
        bladeWrap.add(blade);
        rotorGroup.add(bladeWrap);
      }
      cageGroup.add(rotorGroup);
      propRotors.push(rotorGroup);

      // Feathered radial motion-blur streak disc
      const blurDisc = new THREE.Mesh(blurGeo, blurMat.clone());
      blurDisc.rotation.x = -Math.PI / 2;
      blurDisc.position.set(mx, 0.055, mz);
      cageGroup.add(blurDisc);
      propBlurDiscs.push(blurDisc);
    }

    boostMat.color.setHex(ledColor);
  };

  rebuild(loadout, team, isStriker);

  return {
    group: root,
    cageGroup,
    propRotors,
    propBlurDiscs,
    ledMeshes,
    hitFlashMeshes,
    shadowDisc,
    boostGlow,
    updateLoadout: rebuild,
    dispose: () => {
      shadowMat.dispose();
      shadowDisc.geometry.dispose();
      disposeObjectSubtree(cageGroup);
    },
  };
}

export function buildSoccerBall(textures: ProceduralTextureSet, isSoftwareGl: boolean): {
  group: THREE.Group;
  mesh: THREE.Mesh;
  shadowDisc: THREE.Mesh;
} {
  const group = new THREE.Group();
  const ballMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: textures.ballMap,
    bumpMap: textures.ballBump,
    bumpScale: 0.03,
    roughness: 0.28,
    metalness: 0.08,
    clearcoat: 0.65,
    clearcoatRoughness: 0.22,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.72, 32, 24), ballMat);
  mesh.castShadow = !isSoftwareGl;
  mesh.receiveShadow = true;
  group.add(mesh);

  // Subtle internal equatorial LED seam for aerial visibility
  const seam = new THREE.Mesh(
    new THREE.TorusGeometry(0.726, 0.014, 8, 36),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.6 }),
  );
  seam.rotation.x = Math.PI / 2;
  group.add(seam);

  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.15, 24),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.018;

  return { group, mesh, shadowDisc };
}

function addCylinderBetween(
  parent: THREE.Object3D,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  radialSegments = 8,
): THREE.Mesh {
  const diff = new THREE.Vector3().subVectors(p2, p1);
  const len = diff.length();
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegments, 1);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.copy(p1).addScaledVector(diff, 0.5);
  if (len > 1e-5) {
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
  }
  parent.add(mesh);
  return mesh;
}

/**
 * Modular aluminum square stage-lighting box truss (4 main chords + instanced
 * perpendicular spacer rungs & zig-zag diagonal lacing bars across all 4 faces).
 */
function buildBoxTruss(
  length: number,
  size: number,
  material: THREE.Material,
  bays: number,
): THREE.Group {
  const truss = new THREE.Group();
  const half = size * 0.5;
  const chordR = Math.max(0.024, size * 0.095);
  const strutR = Math.max(0.011, size * 0.042);

  // 4 longitudinal chord tubes along X axis
  const chordGeo = new THREE.CylinderGeometry(chordR, chordR, length, 8);
  chordGeo.rotateZ(Math.PI / 2);
  const corners: Array<[number, number]> = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  for (const [cy, cz] of corners) {
    const chord = new THREE.Mesh(chordGeo, material);
    chord.position.set(0, cy, cz);
    truss.add(chord);
  }

  // Gather all spacer rung & diagonal lacing segments into a single InstancedMesh
  const segs: Array<[THREE.Vector3, THREE.Vector3]> = [];
  const bayW = length / bays;
  const xStart = -length * 0.5;

  for (let i = 0; i <= bays; i++) {
    const x = xStart + i * bayW;
    // 4 perpendicular rungs forming square collar
    for (let c = 0; c < 4; c++) {
      const [y1, z1] = corners[c];
      const [y2, z2] = corners[(c + 1) % 4];
      segs.push([new THREE.Vector3(x, y1, z1), new THREE.Vector3(x, y2, z2)]);
    }
    if (i < bays) {
      const xNext = x + bayW;
      const flip = i % 2 === 0;
      for (let c = 0; c < 4; c++) {
        const [y1, z1] = corners[c];
        const [y2, z2] = corners[(c + 1) % 4];
        if (flip) {
          segs.push([new THREE.Vector3(x, y1, z1), new THREE.Vector3(xNext, y2, z2)]);
        } else {
          segs.push([new THREE.Vector3(x, y2, z2), new THREE.Vector3(xNext, y1, z1)]);
        }
      }
    }
  }

  const unitCyl = new THREE.CylinderGeometry(strutR, strutR, 1, 6);
  const inst = new THREE.InstancedMesh(unitCyl, material, segs.length);
  const dummy = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const mid = new THREE.Vector3();
  for (let i = 0; i < segs.length; i++) {
    const [a, b] = segs[i];
    dir.subVectors(b, a);
    const len = dir.length();
    mid.copy(a).addScaledVector(dir, 0.5);
    dummy.position.copy(mid);
    dummy.quaternion.setFromUnitVectors(up, dir.normalize());
    dummy.scale.set(1, len, 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  inst.computeBoundingSphere();
  truss.add(inst);

  return truss;
}

function buildGoalRing(
  team: TeamId,
  zPos: number,
  dirBack: -1 | 1,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  droneClass: FidaClass = '40',
): {
  group: THREE.Group;
  haloMesh: THREE.Mesh;
  planeMesh: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.position.set(0, ARENA.goalY, zPos);

  const teamColor = team === 'blue' ? 0x0ea5e9 : 0xf97316;
  const spec = getFidaGoalSpec(droneClass);
  const s = spec.scale;
  const rInner = spec.innerRadius; // Official FIDA inner opening (1.50 × drone Ø)
  const rOuter = spec.outerRadius; // Official FIDA outer rim (2.50 × drone Ø)
  const rimW = rOuter - rInner; // Exact 20cm/60cm FIDA radial drum thickness
  const halfD = 0.18 * s; // Proportional structural ring depth

  // Shared PBR material palette with strong roughness/metalness contrast
  const housingMat = new THREE.MeshStandardMaterial({
    color: 0x1b2330,
    bumpMap: textures.metalBump,
    bumpScale: 0.008,
    roughness: 0.44,
    metalness: 0.64,
  });
  const trussAlumMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    bumpMap: textures.metalBump,
    bumpScale: 0.006,
    roughness: 0.28,
    metalness: 0.88,
  });
  const machinedClampMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    bumpMap: textures.metalBump,
    bumpScale: 0.007,
    roughness: 0.26,
    metalness: 0.9,
  });
  const rubberBumperMat = new THREE.MeshStandardMaterial({
    color: 0x10141a,
    roughness: 0.88,
    metalness: 0.06,
  });
  const steelCableMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.32,
    metalness: 0.92,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.2,
    metalness: 0.95,
  });

  // 1. Machined Wide-Profile Drum Ring Housing (LatheGeometry revolved around Z)
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(rInner + 0.022, -halfD + 0.055),
    new THREE.Vector2(rInner, -halfD + 0.028),
    new THREE.Vector2(rInner + 0.036, -halfD),
    new THREE.Vector2(rOuter - 0.042, -halfD),
    new THREE.Vector2(rOuter, -halfD + 0.042),
    new THREE.Vector2(rOuter, halfD - 0.042),
    new THREE.Vector2(rOuter - 0.042, halfD),
    new THREE.Vector2(rInner + 0.036, halfD),
    new THREE.Vector2(rInner, halfD - 0.028),
    new THREE.Vector2(rInner + 0.022, halfD - 0.055),
    new THREE.Vector2(rInner + 0.022, -halfD + 0.055),
  ];
  const housingGeo = new THREE.LatheGeometry(profile, 64);
  housingGeo.rotateX(Math.PI / 2);
  const housing = new THREE.Mesh(housingGeo, housingMat);
  housing.castShadow = !isSoftwareGl;
  housing.receiveShadow = true;
  group.add(housing);

  // 2. Front & Back Graphic Fascia Faceplates (FIDA stencil, panel seams, alignment ticks)
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.goalFasciaMap,
    bumpMap: textures.metalBump,
    bumpScale: 0.005,
    roughness: 0.48,
    metalness: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const fasciaGeo = new THREE.RingGeometry(rInner + 0.006, rOuter - 0.006, 64, 1);

  const pitchSideZ = -dirBack * (halfD + 0.002);
  const rearSideZ = dirBack * (halfD + 0.002);

  const frontFascia = new THREE.Mesh(fasciaGeo, fasciaMat);
  frontFascia.position.z = pitchSideZ;
  frontFascia.rotation.y = dirBack < 0 ? 0 : Math.PI;
  group.add(frontFascia);

  const backFascia = new THREE.Mesh(fasciaGeo, fasciaMat);
  backFascia.position.z = rearSideZ;
  backFascia.rotation.y = dirBack < 0 ? Math.PI : 0;
  group.add(backFascia);

  // 3. Outer & Inner Shock-Absorbing EPDM Rubber Bumpers
  const innerBumperGeo = new THREE.TorusGeometry(rInner + 0.015, 0.024, 10, 64);
  for (const sz of [-1, 1]) {
    const ib = new THREE.Mesh(innerBumperGeo, rubberBumperMat);
    ib.position.z = sz * (halfD - 0.014);
    group.add(ib);
  }
  const outerBumper = new THREE.Mesh(
    new THREE.TorusGeometry(rOuter + 0.005, 0.032, 10, 64),
    rubberBumperMat,
  );
  outerBumper.scale.z = 1.4;
  group.add(outerBumper);

  // Outer machined aluminum retaining bezel trim on both faces
  const bezelGeo = new THREE.TorusGeometry(rOuter - 0.036, 0.016, 8, 64);
  for (const sz of [-1, 1]) {
    const bezel = new THREE.Mesh(bezelGeo, trussAlumMat);
    bezel.position.z = sz * (halfD + 0.004);
    group.add(bezel);
  }

  // 4. Dual-Zone Diffused LED Lighting (Team LEDs + Official FIDA White Accent Ring)
  const teamLedMat = new THREE.MeshStandardMaterial({
    color: teamColor,
    map: textures.goalLedMap,
    emissive: teamColor,
    emissiveMap: textures.goalLedMap,
    emissiveIntensity: 1.75,
    roughness: 0.22,
    metalness: 0.05,
  });
  // Primary mid-band team LED diffuser on pitch-facing side (exported as haloMesh for goal flashes)
  const teamLedR = rInner + rimW * 0.5;
  const haloMesh = new THREE.Mesh(
    new THREE.TorusGeometry(teamLedR, 0.046 * s, 12, 64),
    teamLedMat,
  );
  haloMesh.scale.z = 0.36;
  haloMesh.position.z = pitchSideZ - dirBack * 0.01;
  group.add(haloMesh);

  // Matching back-side team LED diffuser sharing the exact same material (flashes green in sync!)
  const backLed = new THREE.Mesh(
    new THREE.TorusGeometry(teamLedR, 0.046 * s, 12, 64),
    teamLedMat,
  );
  backLed.scale.z = 0.36;
  backLed.position.z = rearSideZ + dirBack * 0.01;
  group.add(backLed);

  // Inner-bore diffused LED strip sleeve lining the entire inside opening of the drum ring
  const innerBoreMesh = new THREE.Mesh(
    new THREE.TorusGeometry(rInner + 0.016 * s, 0.024 * s, 10, 64),
    teamLedMat,
  );
  innerBoreMesh.scale.z = 2.8;
  group.add(innerBoreMesh);

  // Official FIDA Frosted White Secondary LED Accent Ring inside outer housing lip
  const whiteLedMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    map: textures.goalLedMap,
    emissive: 0xf1f5f9,
    emissiveMap: textures.goalLedMap,
    emissiveIntensity: 0.92,
    roughness: 0.24,
    metalness: 0.04,
  });
  const whiteRingGeo = new THREE.TorusGeometry(rInner + rimW * 0.27, 0.019 * s, 8, 64);
  for (const sz of [-1, 1]) {
    const wRing = new THREE.Mesh(whiteRingGeo, whiteLedMat);
    wRing.scale.z = 0.38;
    wRing.position.z = sz * (halfD + 0.008);
    group.add(wRing);
  }

  // 5. Instanced Stainless M8 Hex Socket Bolts (24 front + 24 back = 1 draw call!)
  const boltCount = 24;
  const boltGeo = new THREE.CylinderGeometry(0.015 * s, 0.015 * s, 0.02 * s, 6);
  boltGeo.rotateX(Math.PI / 2);
  const boltInst = new THREE.InstancedMesh(boltGeo, boltMat, boltCount * 2);
  const dummy = new THREE.Object3D();
  const boltR = rInner + rimW * 0.665;
  let bIdx = 0;
  for (const sz of [-1, 1]) {
    for (let i = 0; i < boltCount; i++) {
      const a = (i / boltCount) * Math.PI * 2;
      dummy.position.set(
        Math.cos(a) * boltR,
        Math.sin(a) * boltR,
        sz * (halfD + 0.008),
      );
      dummy.rotation.set(0, 0, a);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boltInst.setMatrixAt(bIdx++, dummy.matrix);
    }
  }
  boltInst.instanceMatrix.needsUpdate = true;
  boltInst.computeBoundingSphere();
  group.add(boltInst);

  // 6. Clean Open Scoring Plane (ultra-subtle optical edge field when idle, emerald green on goal)
  const planeMesh = new THREE.Mesh(
    new THREE.CircleGeometry(rInner - 0.01, 48),
    new THREE.MeshBasicMaterial({
      color: teamColor,
      alphaMap: textures.goalFieldAlpha,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  group.add(planeMesh);

  // 7. 4 Recessed Cardinal Optical IR/LiDAR Scoring Sensor Pods (12, 3, 6, 9 o'clock)
  const sensorBodyMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.42,
    metalness: 0.45,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0x050910,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const irDotMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    const podGroup = new THREE.Group();
    podGroup.position.set(Math.cos(ang) * (rInner + 0.045), Math.sin(ang) * (rInner + 0.045), 0);
    podGroup.rotation.z = ang;

    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, halfD * 2 + 0.03), sensorBodyMat);
    podGroup.add(shell);

    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 12), lensMat);
    lens.rotation.z = Math.PI / 2;
    lens.position.set(-0.048, 0, 0);
    podGroup.add(lens);

    const irDot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), irDotMat);
    irDot.position.set(-0.056, 0.065, -dirBack * 0.07);
    podGroup.add(irDot);

    group.add(podGroup);
  }

  // 8. Forged Aluminum Mounting Saddle Clamps + Turnbuckles + Eyebolts
  const makeClamp = (angRad: number, addTurnbuckle: boolean): THREE.Vector3 => {
    const clampGroup = new THREE.Group();
    const cx = Math.cos(angRad) * (rOuter + 0.015);
    const cy = Math.sin(angRad) * (rOuter + 0.015);
    clampGroup.position.set(cx, cy, 0);
    clampGroup.rotation.z = angRad;

    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, halfD * 2 + 0.09), machinedClampMat);
    clampGroup.add(saddle);

    const lug = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12), trussAlumMat);
    lug.rotation.x = Math.PI / 2;
    lug.position.set(0.07, 0, 0);
    clampGroup.add(lug);

    group.add(clampGroup);

    const anchorLocal = new THREE.Vector3(
      Math.cos(angRad) * (rOuter + 0.095),
      Math.sin(angRad) * (rOuter + 0.095),
      0,
    );

    if (addTurnbuckle) {
      // Vertical machined stainless turnbuckle assembly
      const tbTop = new THREE.Vector3(anchorLocal.x, anchorLocal.y + 0.26, 0);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.16, 6), trussAlumMat);
      barrel.position.set(anchorLocal.x, anchorLocal.y + 0.14, 0);
      group.add(barrel);
      addCylinderBetween(group, anchorLocal, tbTop, 0.012, steelCableMat, 6);
      const topEye = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.008, 6, 12), boltMat);
      topEye.position.copy(tbTop);
      group.add(topEye);
      return tbTop;
    }
    return anchorLocal;
  };

  const upperLeftAng = Math.PI * 0.72; // ~130 deg
  const upperRightAng = Math.PI * 0.28; // ~50 deg
  const tbLeftTop = makeClamp(upperLeftAng, true);
  const tbRightTop = makeClamp(upperRightAng, true);
  const sideLeft = makeClamp(Math.PI, false);
  const sideRight = makeClamp(0, false);

  // 9. Overhead Modular Aluminum Square Box-Truss Crossbeam (full arena span!)
  const overheadY = ARENA.height - ARENA.goalY - 0.18;
  const wallDistZ = dirBack * (ARENA.halfLength - ARENA.goalZ);
  const overheadTruss = buildBoxTruss(ARENA.halfWidth * 2 + 0.9, 0.34, trussAlumMat, 28);
  overheadTruss.position.set(0, overheadY, 0);
  group.add(overheadTruss);

  // Truss rigging coupler collars directly over cable anchor points
  const couplerGeo = new THREE.TorusGeometry(0.11, 0.024, 8, 16);
  couplerGeo.rotateY(Math.PI / 2);
  const addOverheadCoupler = (cx: number) => {
    const c = new THREE.Mesh(couplerGeo, machinedClampMat);
    c.position.set(cx, overheadY - 0.17, 0);
    group.add(c);
    return new THREE.Vector3(cx, overheadY - 0.17, 0);
  };

  // Primary vertical-splayed high-tensile load cables (zero swaying!)
  const cTopL = addOverheadCoupler(tbLeftTop.x - 0.36);
  const cTopR = addOverheadCoupler(tbRightTop.x + 0.36);
  addCylinderBetween(group, tbLeftTop, cTopL, 0.022, steelCableMat, 8);
  addCylinderBetween(group, tbRightTop, cTopR, 0.022, steelCableMat, 8);

  // Outer triangulated lateral anti-sway guy-wires from equator lugs to ceiling truss
  const cOutL = addOverheadCoupler(-5.8);
  const cOutR = addOverheadCoupler(5.8);
  addCylinderBetween(group, sideLeft, cOutL, 0.017, steelCableMat, 8);
  addCylinderBetween(group, sideRight, cOutR, 0.017, steelCableMat, 8);

  // 10. Rear End-Wall Aluminum Box-Truss Rig + Rigid Horizontal Stabilizer Tie-Rods
  const rearWallZ = wallDistZ - dirBack * 0.18;
  const rearCrossSpan = 5.2;
  const rearCrossTruss = buildBoxTruss(rearCrossSpan, 0.28, trussAlumMat, 10);
  rearCrossTruss.position.set(0, 0, rearWallZ);
  group.add(rearCrossTruss);

  // Rear vertical truss uprights grounded on the end-zone floor behind the ring (never under the hoop!)
  const uprightHeight = ARENA.height - 0.08;
  const basePlateGeo = new THREE.BoxGeometry(0.56, 0.08, 0.56);
  for (const sx of [-1, 1]) {
    const ux = sx * (rearCrossSpan * 0.5 - 0.04);
    const upright = buildBoxTruss(uprightHeight, 0.28, trussAlumMat, 12);
    upright.rotation.z = Math.PI / 2;
    upright.position.set(ux, -ARENA.goalY + uprightHeight * 0.5, rearWallZ);
    group.add(upright);

    const bp = new THREE.Mesh(basePlateGeo, machinedClampMat);
    bp.position.set(ux, -ARENA.goalY + 0.04, rearWallZ);
    group.add(bp);

    // Overhead diagonal knee brace linking rear vertical gantry upright straight to overhead box-truss
    addCylinderBetween(
      group,
      new THREE.Vector3(ux, overheadY - 1.35, rearWallZ - dirBack * 0.12),
      new THREE.Vector3(ux, overheadY - 0.14, 0),
      0.032,
      trussAlumMat,
      8,
    );
  }

  // Twin rigid brushed-aluminum rear horizontal stabilizer tie-rods (prevents swing on striker impact!)
  for (const sx of [-1, 1]) {
    const ringRearAnchor = new THREE.Vector3(sx * (rOuter + 0.06), 0, dirBack * (halfD + 0.04));
    const wallAnchor = new THREE.Vector3(sx * (rearCrossSpan * 0.5 - 0.2), 0, rearWallZ - dirBack * 0.14);
    addCylinderBetween(group, ringRearAnchor, wallAnchor, 0.038, trussAlumMat, 10);

    // Machined wall flange collar
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.08, 10), machinedClampMat);
    flange.rotation.x = Math.PI / 2;
    flange.position.copy(wallAnchor);
    group.add(flange);

    // Angled upper pitch-lock guy cables from upper ring shoulders to top rear end-zone truss
    const upperRearAnchor = new THREE.Vector3(
      sx * Math.cos(upperRightAng) * (rOuter + 0.06),
      Math.sin(upperRightAng) * (rOuter + 0.06),
      dirBack * (halfD + 0.02),
    );
    const rearCeilAnchor = new THREE.Vector3(sx * (rearCrossSpan * 0.5 - 0.04), overheadY - 0.1, rearWallZ);
    addCylinderBetween(group, upperRearAnchor, rearCeilAnchor, 0.017, steelCableMat, 8);
  }

  // 11. Bottom-Rear LED Driver Junction Box & Braided Power Conduit sweeping to end-wall controller
  const jBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.14), housingMat);
  jBox.position.set(0, -(rOuter + 0.06), dirBack * (halfD - 0.02));
  group.add(jBox);

  const floorCtrl = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.36, 0.36), housingMat);
  floorCtrl.position.set(rearCrossSpan * 0.5 - 0.65, -ARENA.goalY + 0.18, rearWallZ - dirBack * 0.18);
  group.add(floorCtrl);

  const ctrlStatus = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.035, 0.02),
    new THREE.MeshBasicMaterial({ color: teamColor }),
  );
  ctrlStatus.position.set(0, 0.08, -dirBack * 0.185);
  floorCtrl.add(ctrlStatus);

  // Braided curved conduit cable spanning official 4.2m (1.5m FIDA) rear bay down to floor controller
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -(rOuter + 0.1), dirBack * (halfD + 0.04)),
    new THREE.Vector3(0.45, -(rOuter + 0.85), dirBack * 1.45),
    new THREE.Vector3(1.45, -(rOuter + 2.8), rearWallZ - dirBack * 0.45),
    new THREE.Vector3(rearCrossSpan * 0.5 - 0.65, -ARENA.goalY + 0.34, rearWallZ - dirBack * 0.18),
  ]);
  const conduitMesh = new THREE.Mesh(
    new THREE.TubeGeometry(cableCurve, 28, 0.024, 6, false),
    rubberBumperMat,
  );
  group.add(conduitMesh);

  return { group, haloMesh, planeMesh };
}

export interface ArenaVisualHandle {
  group: THREE.Group;
  blueRing: THREE.Mesh;
  amberRing: THREE.Mesh;
  blueGoalPlane: THREE.Mesh;
  amberGoalPlane: THREE.Mesh;
  halfLineCurtain: THREE.Mesh;
  windFlags: Array<{ mesh: THREE.Mesh; pivot: THREE.Group }>;
  setDroneClass: (droneClass: FidaClass) => void;
  updateAtmosphere: (timeSec: number) => void;
}

/**
 * Builds a daylight architectural glass-and-truss Championship Drone Soccer Stadium
 * with textured turf, translucent safety netting, elevated goal rings, tiered stands,
 * overhead skylight trusses, floodlights, and animated physical windsocks.
 */
export function buildArena(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  initialDroneClass: FidaClass = '40',
): ArenaVisualHandle {
  const group = new THREE.Group();

  // 0. Physically-Inspired Rayleigh/Mie Daylight Sky Dome with Sun Disc & Wispy Cirrus Clouds
  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(16, 26, 12).normalize() },
  };
  const skyGeo = new THREE.SphereGeometry(145, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 horizon = vec3(0.76, 0.84, 0.93);
        vec3 midSky = vec3(0.38, 0.59, 0.84);
        vec3 zenith = vec3(0.14, 0.31, 0.62);
        vec3 col = mix(horizon, midSky, pow(h, 0.42));
        col = mix(col, zenith, smoothstep(0.28, 0.95, h));

        // Warm Mie horizon haze + solar disc glow
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        col += vec3(1.0, 0.90, 0.74) * pow(sunCos, 6.0) * 0.24;
        col += vec3(1.0, 0.96, 0.88) * smoothstep(0.9965, 0.9992, sunCos) * 1.45;
        col += vec3(1.0, 0.94, 0.82) * pow(sunCos, 96.0) * 0.48;

        // Subtle drifting high-altitude cirrus clouds above horizon
        if (dir.y > 0.05) {
          vec2 uv = dir.xz / (dir.y + 0.16) * 1.45 + vec2(uTime * 0.004, uTime * 0.0015);
          float c1 = noise(uv * 2.2);
          float c2 = noise(uv * 5.0 + vec2(4.2, 1.7));
          float cloud = smoothstep(0.56, 0.86, c1 * 0.72 + c2 * 0.28);
          float fade = smoothstep(0.05, 0.26, dir.y) * smoothstep(0.96, 0.45, dir.y);
          vec3 cloudCol = mix(vec3(0.90, 0.93, 0.97), vec3(1.0, 0.97, 0.92), pow(sunCos, 2.0));
          col = mix(col, cloudCol, cloud * fade * 0.48);
        }

        // Subtle darker ground bounce below horizon
        if (dir.y < 0.0) {
          col = mix(horizon * 0.78, vec3(0.18, 0.22, 0.26), smoothstep(0.0, -0.22, dir.y));
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  group.add(skyDome);

  // 1. Extended concrete stadium floor apron (no floating island in void!)
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.concreteMap,
      roughness: 0.88,
      metalness: 0.06,
    }),
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.02;
  apron.receiveShadow = true;
  group.add(apron);

  // 2. Championship Turf Pitch (raised slightly to prevent Z-fighting)
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA.halfWidth * 2, ARENA.halfLength * 2),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.turfMap,
      bumpMap: textures.turfBump,
      bumpScale: 0.025,
      roughnessMap: textures.turfRoughness,
      roughness: 0.92,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0.0;
  pitch.receiveShadow = true;
  group.add(pitch);

  // 3. Low perimeter aluminum kickboard curbs surrounding the netted cage
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.72,
  });
  const w = ARENA.halfWidth * 2;
  const l = ARENA.halfLength * 2;
  const curbH = 0.55;
  const addCurb = (cw: number, cl: number, cx: number, cz: number, colorHex?: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(cw, curbH, cl), curbMat);
    m.position.set(cx, curbH / 2, cz);
    m.castShadow = !isSoftwareGl;
    m.receiveShadow = true;
    group.add(m);
    if (colorHex) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(cw > cl ? cw : cw + 0.04, 0.06, cl > cw ? cl : cl + 0.04),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 1.2,
          roughness: 0.3,
        }),
      );
      strip.position.set(cx, curbH + 0.01, cz);
      group.add(strip);
    }
  };
  addCurb(0.28, l + 0.3, -ARENA.halfWidth - 0.14, 0, 0x94a3b8);
  addCurb(0.28, l + 0.3, ARENA.halfWidth + 0.14, 0, 0x94a3b8);
  addCurb(w + 0.3, 0.28, 0, -ARENA.halfLength - 0.14, 0x0ea5e9);
  addCurb(w + 0.3, 0.28, 0, ARENA.halfLength + 0.14, 0xf59e0b);

  // 4. Translucent Safety Netting Enclosure
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    alphaMap: textures.netAlpha,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const sideNetGeo = new THREE.PlaneGeometry(l, ARENA.height - curbH);
  const leftNet = new THREE.Mesh(sideNetGeo, netMat);
  leftNet.rotation.y = Math.PI / 2;
  leftNet.position.set(-ARENA.halfWidth, curbH + (ARENA.height - curbH) / 2, 0);
  group.add(leftNet);
  const rightNet = new THREE.Mesh(sideNetGeo, netMat);
  rightNet.rotation.y = -Math.PI / 2;
  rightNet.position.set(ARENA.halfWidth, curbH + (ARENA.height - curbH) / 2, 0);
  group.add(rightNet);

  const endNetGeo = new THREE.PlaneGeometry(w, ARENA.height - curbH);
  const backNet = new THREE.Mesh(endNetGeo, netMat);
  backNet.position.set(0, curbH + (ARENA.height - curbH) / 2, -ARENA.halfLength);
  group.add(backNet);
  const frontNet = new THREE.Mesh(endNetGeo, netMat);
  frontNet.rotation.y = Math.PI;
  frontNet.position.set(0, curbH + (ARENA.height - curbH) / 2, ARENA.halfLength);
  group.add(frontNet);

  const ceilNet = new THREE.Mesh(new THREE.PlaneGeometry(w, l), netMat.clone());
  (ceilNet.material as THREE.MeshBasicMaterial).opacity = 0.14;
  ceilNet.rotation.x = Math.PI / 2;
  ceilNet.position.y = ARENA.height;
  group.add(ceilNet);

  // 5. Architectural Steel Truss Columns & Overhead Arches
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x3f4a59,
    roughness: 0.36,
    metalness: 0.84,
  });
  const columnZs = [-ARENA.halfLength, -ARENA.halfLength * 0.5, 0, ARENA.halfLength * 0.5, ARENA.halfLength];
  for (const cz of columnZs) {
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.45, ARENA.height + 1.8, 0.45), steelMat);
      col.position.set(sx * (ARENA.halfWidth + 0.55), (ARENA.height + 1.8) / 2, cz);
      col.castShadow = !isSoftwareGl;
      group.add(col);
    }
    // Overhead span beam
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 1.6, 0.55, 0.42), steelMat);
    beam.position.set(0, ARENA.height + 1.55, cz);
    group.add(beam);

    // Light fixture strips mounted under overhead beams
    const fixture = new THREE.Mesh(
      new THREE.BoxGeometry(w * 0.68, 0.12, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xfff8ea }),
    );
    fixture.position.set(0, ARENA.height + 1.24, cz);
    group.add(fixture);
  }

  // Longitudinal upper rails
  for (const sx of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, l + 1.0), steelMat);
    rail.position.set(sx * (ARENA.halfWidth + 0.55), ARENA.height + 1.1, 0);
    group.add(rail);
  }

  // 6. Tiered Spectator Stands with Contoured Bucket Seats (backrest + cushion) & Brushed Steel Rails
  const standMat = new THREE.MeshStandardMaterial({
    color: 0x2a3340,
    roughness: 0.84,
    metalness: 0.14,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.3,
    metalness: 0.88,
  });
  const seatPanGeo = new THREE.BoxGeometry(0.56, 0.14, 0.52);
  const seatBackGeo = new THREE.BoxGeometry(0.12, 0.48, 0.52);
  const seatMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.54,
    metalness: 0.1,
  });
  const tiers = 4;
  const seatPerSide = 34;
  const totalSeats = tiers * seatPerSide * 2;
  const seatPans = new THREE.InstancedMesh(seatPanGeo, seatMat, totalSeats);
  const seatBacks = new THREE.InstancedMesh(seatBackGeo, seatMat, totalSeats);
  const dummy = new THREE.Object3D();
  const seatColor = new THREE.Color();
  let sIdx = 0;

  for (const side of [-1, 1]) {
    // Concrete side aisle walkways & stepped deck risers
    for (let t = 0; t < tiers; t++) {
      const stepX = side * (ARENA.halfWidth + 4.4 + t * 1.45);
      const stepY = 0.65 + t * 0.82;
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.42, stepY * 1.0, l + 5.5), standMat);
      bench.position.set(stepX, stepY / 2, 0);
      bench.receiveShadow = true;
      group.add(bench);

      for (let i = 0; i < seatPerSide; i++) {
        const sz = -ARENA.halfLength + 1.1 + i * ((l - 2.2) / (seatPerSide - 1));
        const baseColor = sz < -4 ? (i % 3 === 0 ? 0x1d4ed8 : 0x334155) : sz > 4 ? (i % 3 === 0 ? 0xb45309 : 0x334155) : 0x475569;
        seatColor.setHex(baseColor);

        // Seat cushion pan
        dummy.position.set(stepX - side * 0.22, stepY + 0.12, sz);
        dummy.rotation.set(0, side > 0 ? Math.PI : 0, 0);
        dummy.scale.set(1, 1, 0.96 + ((i * 7 + t * 3) % 5) * 0.012);
        dummy.updateMatrix();
        seatPans.setMatrixAt(sIdx, dummy.matrix);
        seatPans.setColorAt(sIdx, seatColor);

        // Angled ergonomic backrest facing pitch
        dummy.position.set(stepX + side * 0.04, stepY + 0.36, sz);
        dummy.rotation.set(0, side > 0 ? Math.PI : 0, side * 0.14);
        dummy.scale.set(1, 1, 0.96 + ((i * 7 + t * 3) % 5) * 0.012);
        dummy.updateMatrix();
        seatBacks.setMatrixAt(sIdx, dummy.matrix);
        seatBacks.setColorAt(sIdx, seatColor);
        sIdx++;
      }
    }

    // Front brushed-steel safety guardrail facing the Skyfence
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, l + 5.4), railMat);
    topRail.position.set(side * (ARENA.halfWidth + 3.65), 1.56, 0);
    group.add(topRail);
    for (let pz = -ARENA.halfLength; pz <= ARENA.halfLength; pz += 7.4) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.9, 0.07), railMat);
      post.position.set(side * (ARENA.halfWidth + 3.65), 1.12, pz);
      group.add(post);
    }

    // Exterior architectural cantilevered stadium canopy roof shading each stand (ribbed steel soffit!)
    const roofDeck = new THREE.Mesh(
      new THREE.BoxGeometry(9.6, 0.45, l + 10.5),
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: textures.wallPanelMap,
        bumpMap: textures.wallPanelBump,
        bumpScale: 0.05,
        roughness: 0.56,
        metalness: 0.48,
      }),
    );
    roofDeck.position.set(side * (ARENA.halfWidth + 7.2), 11.4, 0);
    roofDeck.rotation.z = side * -0.09;
    roofDeck.castShadow = !isSoftwareGl;
    group.add(roofDeck);
    for (let rz = -ARENA.halfLength + 1; rz <= ARENA.halfLength - 1; rz += 10.6) {
      const rearCol = new THREE.Mesh(new THREE.BoxGeometry(0.45, 11.8, 0.45), steelMat);
      rearCol.position.set(side * (ARENA.halfWidth + 10.8), 5.9, rz);
      group.add(rearCol);
    }
  }
  seatPans.instanceMatrix.needsUpdate = true;
  if (seatPans.instanceColor) seatPans.instanceColor.needsUpdate = true;
  seatPans.computeBoundingSphere();
  seatBacks.instanceMatrix.needsUpdate = true;
  if (seatBacks.instanceColor) seatBacks.instanceColor.needsUpdate = true;
  seatBacks.computeBoundingSphere();
  group.add(seatPans);
  group.add(seatBacks);

  // 6b. Textured Ribbed Architectural End-Zone Fascia Walls, Steel Pilasters & Championship LED Banners
  const fasciaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.wallPanelMap,
    bumpMap: textures.wallPanelBump,
    bumpScale: 0.08,
    roughness: 0.62,
    metalness: 0.36,
  });
  for (const ez of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w + 18, ARENA.height, 1.4), fasciaMat);
    wall.position.set(0, ARENA.height * 0.5, ez * (ARENA.halfLength + 6.5));
    wall.receiveShadow = true;
    group.add(wall);

    // Recessed architectural vertical steel pilasters along end-zone wall
    for (let px = -14; px <= 14; px += 7) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.55, ARENA.height + 0.4, 0.42), steelMat);
      pilaster.position.set(px, ARENA.height * 0.5, ez * (ARENA.halfLength + 5.72));
      group.add(pilaster);
    }

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(w + 18, 2.8, 2.2), standMat);
    upperDeck.position.set(0, ARENA.height + 1.1, ez * (ARENA.halfLength + 7.2));
    group.add(upperDeck);

    // High-resolution championship LED banner graphic kept low so elevated FIDA goal ring pops cleanly
    const bannerTex = ez < 0 ? textures.bannerBlueMap : textures.bannerAmberMap;
    const ribbon = new THREE.Mesh(
      new THREE.BoxGeometry(w + 14, 1.15, 0.22),
      new THREE.MeshBasicMaterial({ map: bannerTex }),
    );
    ribbon.position.set(0, 4.45, ez * (ARENA.halfLength + 5.68));
    group.add(ribbon);
  }

  // Side LED perimeter fascia ribbons
  for (const sx of [-1, 1]) {
    const sideRibbon = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.42, l + 4),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    sideRibbon.position.set(sx * (ARENA.halfWidth + 3.65), 0.72, 0);
    group.add(sideRibbon);
  }

  // 6c. Subtle Distant Horizon Skyline & Stadium Park Perimeter (blends softly into atmospheric haze!)
  const silhouetteMat = new THREE.MeshStandardMaterial({
    color: 0x4b627d,
    roughness: 0.92,
    metalness: 0.08,
  });
  const bldgGeo = new THREE.BoxGeometry(1, 1, 1);
  const bldgCount = 42;
  const bldgMesh = new THREE.InstancedMesh(bldgGeo, silhouetteMat, bldgCount);
  for (let i = 0; i < bldgCount; i++) {
    const ang = (i / bldgCount) * Math.PI * 2;
    const dist = 94 + ((i * 23) % 30);
    const bw = 7 + ((i * 11) % 9);
    const bh = 4.5 + ((i * 17) % 13);
    const bd = 7 + ((i * 7) % 7);
    dummy.position.set(Math.cos(ang) * dist, bh * 0.5 - 0.1, Math.sin(ang) * dist);
    dummy.rotation.set(0, ang, 0);
    dummy.scale.set(bw, bh, bd);
    dummy.updateMatrix();
    bldgMesh.setMatrixAt(i, dummy.matrix);
  }
  bldgMesh.instanceMatrix.needsUpdate = true;
  group.add(bldgMesh);

  // 7. Distant Championship Stadium Floodlight Masts with Multi-Emitter LED Projector Banks & Glare Halos
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.36, metalness: 0.85 });
  const mastPositions: Array<[number, number]> = [
    [-22, -29], [22, -29], [-22, 29], [22, 29],
  ];
  for (const [mx, mz] of mastPositions) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.58, 24, 12), mastMat);
    mast.position.set(mx, 12, mz);
    group.add(mast);

    const head = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.75, 0.65), mastMat);
    head.position.set(mx, 24.2, mz);
    head.lookAt(0, 6, 0);
    group.add(head);

    const bulb = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 1.45),
      new THREE.MeshBasicMaterial({ map: textures.floodlightMap }),
    );
    bulb.position.set(0, 0, 0.34);
    head.add(bulb);

    // Subtle atmospheric lens glare halo around each stadium projector bank
    const haloSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.glareHalo,
        color: 0xfff6e0,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    haloSprite.scale.set(11.5, 11.5, 1);
    haloSprite.position.set(0, 0, 0.6);
    head.add(haloSprite);
  }

  // 8. Elevated Official FIDA Competition Goal Rings (Blue defends -Z, Amber defends +Z)
  let currentDroneClass: FidaClass = initialDroneClass;
  let blueGoal = buildGoalRing('blue', -ARENA.goalZ, -1, textures, isSoftwareGl, currentDroneClass);
  let amberGoal = buildGoalRing('amber', ARENA.goalZ, 1, textures, isSoftwareGl, currentDroneClass);
  group.add(blueGoal.group);
  group.add(amberGoal.group);

  // 8b. FIDA Mandatory Half-Line Reset Gate (translucent midfield curtain lighting up when Striker must re-arm!)
  const halfLineCurtain = new THREE.Mesh(
    new THREE.PlaneGeometry(w, ARENA.height - 0.1),
    new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  halfLineCurtain.position.set(0, ARENA.height / 2, 0);
  group.add(halfLineCurtain);

  // Crisp glowing center line floor strip
  const midStrip = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.04, 0.18),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 }),
  );
  midStrip.position.set(0, 0.025, 0);
  group.add(midStrip);

  // 9. Diegetic Corner Windsocks (orient & flutter physically with real-time wind speed!)
  const windFlags: Array<{ mesh: THREE.Mesh; pivot: THREE.Group }> = [];
  const flagCorners: Array<[number, number]> = [
    [-ARENA.halfWidth - 0.55, -ARENA.halfLength + 4.4],
    [ARENA.halfWidth + 0.55, -ARENA.halfLength + 4.4],
    [-ARENA.halfWidth - 0.55, ARENA.halfLength - 4.4],
    [ARENA.halfWidth + 0.55, ARENA.halfLength - 4.4],
  ];
  for (const [fx, fz] of flagCorners) {
    const pivot = new THREE.Group();
    pivot.position.set(fx, ARENA.height - 0.25, fz);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.4, 8), mastMat);
    pole.position.set(0, -0.7, 0);
    pivot.add(pole);

    const coneGeo = new THREE.ConeGeometry(0.24, 1.45, 14, 6, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, 0.72);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.windsockMap,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    const flagMesh = new THREE.Mesh(coneGeo, coneMat);
    pivot.add(flagMesh);
    group.add(pivot);
    windFlags.push({ mesh: flagMesh, pivot });
  }

  const handle: ArenaVisualHandle = {
    group,
    blueRing: blueGoal.haloMesh,
    amberRing: amberGoal.haloMesh,
    blueGoalPlane: blueGoal.planeMesh,
    amberGoalPlane: amberGoal.planeMesh,
    halfLineCurtain,
    windFlags,
    setDroneClass: (nextClass: FidaClass) => {
      if (nextClass === currentDroneClass) return;
      currentDroneClass = nextClass;
      group.remove(blueGoal.group);
      group.remove(amberGoal.group);
      disposeObjectSubtree(blueGoal.group);
      disposeObjectSubtree(amberGoal.group);
      blueGoal = buildGoalRing('blue', -ARENA.goalZ, -1, textures, isSoftwareGl, nextClass);
      amberGoal = buildGoalRing('amber', ARENA.goalZ, 1, textures, isSoftwareGl, nextClass);
      group.add(blueGoal.group);
      group.add(amberGoal.group);
      handle.blueRing = blueGoal.haloMesh;
      handle.amberRing = amberGoal.haloMesh;
      handle.blueGoalPlane = blueGoal.planeMesh;
      handle.amberGoalPlane = amberGoal.planeMesh;
    },
    updateAtmosphere: (timeSec: number) => {
      skyUniforms.uTime.value = timeSec;
    },
  };
  return handle;
}
