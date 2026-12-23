import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  MAP_CAMERA_FOV,
  MAP_COLORS,
  MAP_INITIAL_VIEW,
  buildExposureMapModel,
} from './graphLayout.js';
import './exposureMap.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const WEBGL_START_ERROR =
  'WebGL could not start in this browser, so the interactive exposure map is unavailable. The findings remain inspectable in the register and paths below.';
const WEBGL_LOST_ERROR =
  'The WebGL context was lost, so the interactive exposure map stopped rendering. Reload the page or use the finding register.';
const FIXED_CRYSTAL_COLOR = MAP_COLORS.fixed;
const TAG_TOP_OFFSET = 23;
const TAG_SPACING = 44;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function createGlassMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(color) } },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vView = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 c;
      varying vec3 vNormal;
      varying vec3 vView;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float rim = pow(1.0 - facing, 2.0);
        float glint = pow(max(dot(normalize(vNormal), normalize(vec3(-0.5, 0.7, 0.5))), 0.0), 6.0);
        gl_FragColor = vec4(c * (0.18 + rim * 1.3 + glint), 0.42 + rim * 0.5);
      }
    `,
  });
}

function createEdges(geometry, color, opacity = 1) {
  return new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(color),
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createDotTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.35, 'rgba(255,255,255,0.72)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/**
 * Interactive Three.js exposure map.
 *
 *  - the subject ("You") is a glass crystal at the centre of a dark field
 *  - accepted findings orbit as faceted glass crystals sized and coloured by
 *    severity, with additive fibre strands and travelling signal particles
 *  - confirmed correlations become violet double-helix attack paths
 *  - HTML labels float around the scene on SVG leader lines, laid out in
 *    screen space every frame so they stay legible as the map orbits
 *  - dragging rotates the field, the wheel zooms, clicking selects a finding
 *  - clicking a crystal or label selects a finding
 *  - fixed findings desaturate their crystal and strike through the label
 *  - rendering pauses when hidden/offscreen; all resources dispose on unmount
 */
export default function ExposureGraph({
  findings = [],
  correlations = [],
  selectedFindingId = null,
  onSelectFinding,
  fixedFindingIds = new Set(),
}) {
  const wrapperRef = useRef(null);
  const hostRef = useRef(null);
  const sceneApiRef = useRef(null);
  const onSelectRef = useRef(onSelectFinding);
  const [webglError, setWebglError] = useState(null);

  onSelectRef.current = onSelectFinding;

  useEffect(() => {
    const box = wrapperRef.current;
    const host = hostRef.current;
    if (!box || !host) return undefined;

    setWebglError(null);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(WEBGL_START_ERROR);
      return undefined;
    }

    const still =
      typeof window.matchMedia === 'function' &&
      window.matchMedia(REDUCED_MOTION_QUERY).matches;

    const model = buildExposureMapModel(findings, correlations);

    // --- Renderer + post-processing ------------------------------------------
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(new THREE.Color(MAP_COLORS.void), 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(MAP_COLORS.void);
    const camera = new THREE.PerspectiveCamera(MAP_CAMERA_FOV, 1, 0.1, 140);
    camera.position.set(0, 0, MAP_INITIAL_VIEW.distance);

    let composer = null;
    let bloomPass = null;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(new THREE.Vector2(512, 512), 1.12, 0.62, 0.14);
      composer.addPass(bloomPass);
      composer.addPass(new OutputPass());
    } catch {
      composer = null;
    }

    const world = new THREE.Group();
    scene.add(world);

    // --- Shared helpers -------------------------------------------------------
    const dotTexture = createDotTexture();
    const flowVector = new THREE.Vector3();
    const projected = new THREE.Vector3();
    const hitMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });

    function createPoints(count, color, size, opacity = 1, fill = null) {
      const positions = fill
        ? fill
        : Array.from({ length: count }, () => new THREE.Vector3());
      const points = new THREE.Points(
        new THREE.BufferGeometry().setFromPoints(positions),
        new THREE.PointsMaterial({
          color: new THREE.Color(color),
          size,
          map: dotTexture,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      points.frustumCulled = false;
      world.add(points);
      return points;
    }

    function streamFlow(points, curve, progress) {
      const attribute = points.geometry.attributes.position;
      const count = attribute.count;
      for (let i = 0; i < count; i += 1) {
        const t = (((i / count + progress) % 1) + 1) % 1;
        curve.getPoint(t, flowVector);
        attribute.setXYZ(i, flowVector.x, flowVector.y, flowVector.z);
      }
      attribute.needsUpdate = true;
    }

    function createStrand(curve, color, opacity, twist = 0, phase = 0) {
      const count = 81;
      const points = Array.from({ length: count }, (_, index) => {
        const t = index / (count - 1);
        const point = curve.getPoint(t);
        const wave = Math.sin(t * Math.PI) * twist;
        const angle = t * 18 + phase;
        return point.add(
          new THREE.Vector3(
            Math.cos(angle) * wave,
            Math.sin(angle) * wave,
            Math.sin(angle) * wave * 0.5,
          ),
        );
      });
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(points),
        new THREE.LineBasicMaterial({
          color: new THREE.Color(color),
          transparent: true,
          opacity,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      line.frustumCulled = false;
      world.add(line);
      return { line, points };
    }

    function createCrystal(color, size, shards) {
      const group = new THREE.Group();
      const geometry = new THREE.OctahedronGeometry(size);
      geometry.scale(0.78, 1.35, 0.78);
      geometry.computeVertexNormals();

      const body = new THREE.Mesh(geometry, createGlassMaterial(color));
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(size * 0.3),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(color) }),
      );
      const cageBase = new THREE.IcosahedronGeometry(size * 1.75);
      const cage = createEdges(cageBase, color, 0.22);
      cageBase.dispose();
      body.add(createEdges(geometry, color, 1));
      group.add(body, core, cage);

      const bits = Array.from({ length: shards }, (_, index) => {
        const mesh = new THREE.Mesh(
          new THREE.TetrahedronGeometry(size * 0.16),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(color) }),
        );
        group.add(mesh);
        return {
          mesh,
          angle: (index / Math.max(1, shards)) * Math.PI * 2,
          tilt: index * 1.7,
        };
      });

      world.add(group);
      return { group, body, core, cage, bits };
    }

    // --- Ambient data dust ----------------------------------------------------
    const random = seededRandom(0x0b5c0a);
    const dustPositions = Array.from({ length: 700 }, () => {
      const direction = new THREE.Vector3(
        random() - 0.5,
        random() - 0.5,
        random() - 0.5,
      );
      if (direction.lengthSq() < 1e-6) direction.set(1, 0, 0);
      direction.normalize().multiplyScalar(9 + random() * 22);
      return direction;
    });
    createPoints(dustPositions.length, MAP_COLORS.dust, 0.11, 0.8, dustPositions);

    // --- Tag + leader-line DOM ------------------------------------------------
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'map-leads');
    svg.setAttribute('aria-hidden', 'true');
    box.appendChild(svg);

    const tagLayer = document.createElement('div');
    tagLayer.className = 'map-tags';
    box.appendChild(tagLayer);

    function addLead(color) {
      const lead = document.createElementNS(SVG_NS, 'path');
      lead.setAttribute('stroke', color);
      lead.setAttribute('fill', 'none');
      svg.appendChild(lead);
      return lead;
    }

    function createTag(label, color, rank, interactive = true) {
      const el = document.createElement(interactive ? 'button' : 'div');
      if (interactive) el.type = 'button';
      el.className = 'tag';
      el.style.setProperty('--c', color);

      const name = document.createElement('span');
      name.textContent = label;
      el.appendChild(name);

      if (rank) {
        const bars = document.createElement('i');
        for (let step = 1; step <= 3; step += 1) {
          const bar = document.createElement('b');
          if (step <= rank) bar.className = 'f';
          bars.appendChild(bar);
        }
        el.appendChild(bars);
      }

      tagLayer.appendChild(el);
      return el;
    }

    // --- You: two counter-rotating frames around a crystal --------------------
    const youCrystal = createCrystal(MAP_COLORS.you, 0.72, 0);
    const youFrames = [1.5, 1.9].map((scale, index) => {
      const base = new THREE.OctahedronGeometry(scale);
      const frame = createEdges(base, '#40508f', 0.5 - index * 0.2);
      base.dispose();
      youCrystal.group.add(frame);
      return frame;
    });
    const you = {
      ...youCrystal,
      isYou: true,
      id: 'you',
      index: -1,
      severity: 0,
      color: MAP_COLORS.you,
      label: 'You',
      el: createTag('You', MAP_COLORS.you, 0, false),
      lead: addLead(MAP_COLORS.you),
      fibers: [],
      off: false,
    };
    you.el.classList.add('tag-you');
    you.el.setAttribute('aria-hidden', 'true');

    // --- Findings: glass crystals around the subject --------------------------
    const nodeHitMeshes = [];
    const nodeById = new Map();
    const nodes = model.nodes.map((modelNode) => {
      const { finding, tier, severity } = modelNode;
      const size = 0.34 + severity * 0.3;
      const crystal = createCrystal(
        tier.color,
        size,
        2 + Math.round(severity * 6),
      );
      const position = new THREE.Vector3(
        modelNode.position.x,
        modelNode.position.y,
        modelNode.position.z,
      );
      crystal.group.position.copy(position);

      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, 0, 0),
        position.clone().multiplyScalar(0.5).add(new THREE.Vector3(0, 1.1, 0)),
        position.clone(),
      );
      const fibers = [0, 2.1, 4.2].map(
        (phase) => createStrand(curve, tier.color, 0.2, 0.12, phase).line,
      );
      const flow = createPoints(14, tier.color, 0.2);

      const el = createTag(modelNode.label, tier.color, tier.rank);
      el.dataset.findingId = modelNode.id;
      el.setAttribute('aria-label', `${modelNode.label} — Finding ${modelNode.number}, ${tier.word} severity`);
      el.setAttribute('aria-pressed', 'false');
      const lead = addLead(tier.color);

      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(size * 2.1, 12, 10),
        hitMaterial,
      );
      hitMesh.userData.findingId = modelNode.id;
      crystal.group.add(hitMesh);
      nodeHitMeshes.push(hitMesh);

      const node = {
        ...modelNode,
        ...crystal,
        size,
        pos: position,
        curve,
        fibers,
        flow,
        el,
        lead,
        hitMesh,
        off: false,
      };
      nodeById.set(node.id, node);
      return node;
    });

    // --- Confirmed correlations: violet double-helix attack paths -------------
    const paths = model.paths
      .map((pathModel) => {
        const a = nodeById.get(pathModel.aId);
        const b = nodeById.get(pathModel.bId);
        if (!a || !b) return null;

        const mid = a.pos.clone().add(b.pos).multiplyScalar(0.5);
        mid.setLength(mid.length() + 3);
        mid.y += 1.4;
        const curve = new THREE.QuadraticBezierCurve3(a.pos.clone(), mid, b.pos.clone());
        const strands = [0, Math.PI].map((phase) =>
          createStrand(curve, MAP_COLORS.path, 0.9, 0.22, phase),
        );
        const flow = createPoints(30, MAP_COLORS.flow, 0.28);

        return {
          ...pathModel,
          curve,
          lines: strands.map((strand) => strand.line),
          flow,
          off: false,
        };
      })
      .filter(Boolean);

    // --- Selection + fixed-preview state --------------------------------------
    let selectedId = null;
    let currentFixed = new Set();

    function applyFixedState(node, fixed) {
      node.off = fixed;
      const color = new THREE.Color(fixed ? FIXED_CRYSTAL_COLOR : node.color);

      node.group.traverse((object) => {
        if (!object.material || object === node.hitMesh) return;
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        for (const material of materials) {
          if (material.uniforms?.c) material.uniforms.c.value.copy(color);
          else if (material.color) material.color.copy(color);
        }
      });
      for (const fiber of node.fibers) fiber.material.color.copy(color);
      node.flow.visible = !fixed;

      node.el.classList.toggle('fixed', fixed);
      node.el.style.setProperty('--c', fixed ? FIXED_CRYSTAL_COLOR : node.color);
      node.lead.setAttribute('stroke', fixed ? FIXED_CRYSTAL_COLOR : node.color);
    }

    function applyPathState(path) {
      const a = nodeById.get(path.aId);
      const b = nodeById.get(path.bId);
      const off = Boolean(a?.off || b?.off);
      path.off = off;
      for (const line of path.lines) line.material.opacity = off ? 0.1 : 0.9;
      path.flow.visible = !off;
    }

    function updateSelection(nextSelectedId, fixedSet) {
      selectedId = nextSelectedId ?? null;
      currentFixed =
        fixedSet instanceof Set
          ? fixedSet
          : new Set(Array.isArray(fixedSet) ? fixedSet : []);

      const linked = new Set();
      if (selectedId) {
        linked.add(selectedId);
        for (const path of paths) {
          if (path.aId === selectedId) linked.add(path.bId);
          if (path.bId === selectedId) linked.add(path.aId);
        }
      }

      for (const node of nodes) {
        applyFixedState(node, currentFixed.has(node.id));
        const selected = node.id === selectedId;
        const faded = Boolean(selectedId) && !linked.has(node.id);
        node.el.classList.toggle('on', selected);
        node.el.classList.toggle('faded', faded);
        node.el.setAttribute('aria-pressed', selected ? 'true' : 'false');
      }
      for (const path of paths) applyPathState(path);

      requestRender();
    }

    // --- Screen projection + floating label layout ---------------------------
    function screenPosition(point) {
      projected.copy(point).applyMatrix4(world.matrixWorld).project(camera);
      return {
        x: ((projected.x + 1) / 2) * box.clientWidth,
        y: ((1 - projected.y) / 2) * box.clientHeight,
      };
    }

    function layoutLabels() {
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (!width || !height) return;

      const legend = box.querySelector('.map-legend');
      const legendReserve = (legend ? legend.offsetHeight : 16) + 28;
      const topY = 38;
      const bottomY = Math.max(topY, height - legendReserve - 15);
      const center = screenPosition(you.group.position);

      const placed = [];
      // Reserve the subject label first so finding tags route around it.
      const entries = [
        { node: you, anchor: screenPosition(you.group.position) },
        ...nodes
          .map((node) => ({ node, anchor: screenPosition(node.group.position) }))
          .sort((left, right) => left.anchor.y - right.anchor.y),
      ];

      for (const { node, anchor } of entries) {
        const side = node.isYou || anchor.x >= center.x ? 1 : -1;
        const up = node.isYou || anchor.y <= center.y ? -1 : 1;
        const w = node.el.offsetWidth || 80;
        const reach = node.isYou ? 46 : 38;
        const x = Math.max(
          w + 8,
          Math.min(width - w - 8, anchor.x + side * (reach + 18)),
        );
        const desiredY = clamp(
          anchor.y + up * (node.isYou ? 56 : 30),
          topY,
          bottomY,
        );
        const leftEdge = side < 0 ? x - w : x;
        const rightEdge = leftEdge + w;

        let y = desiredY;
        let found = false;
        for (let step = 0; step <= 8 && !found; step += 1) {
          const candidates =
            step === 0
              ? [desiredY]
              : [desiredY + step * TAG_SPACING, desiredY - step * TAG_SPACING];
          for (const candidate of candidates) {
            if (candidate < topY || candidate > bottomY) continue;
            const clash = placed.some(
              (entry) =>
                Math.abs(candidate - entry.y) < TAG_SPACING &&
                leftEdge < entry.right + 6 &&
                rightEdge > entry.left - 6,
            );
            if (!clash) {
              y = candidate;
              found = true;
              break;
            }
          }
        }
        placed.push({ y, left: leftEdge, right: rightEdge });

        node.el.classList.toggle('left', side < 0);
        node.el.style.left = `${side < 0 ? x - w : x}px`;
        node.el.style.top = `${y - TAG_TOP_OFFSET}px`;

        const startX = anchor.x + side * 18;
        const startY = anchor.y + up * 14;
        const elbowX = x - side * 8;
        const endX = x + side * w;
        node.lead.setAttribute(
          'd',
          `M${startX.toFixed(1)} ${startY.toFixed(1)} L${elbowX.toFixed(1)} ${y.toFixed(1)} L${endX.toFixed(1)} ${y.toFixed(1)}`,
        );
        const faded = node.el.classList.contains('faded');
        const fixed = node.el.classList.contains('fixed');
        node.lead.setAttribute('opacity', faded ? '0.12' : fixed ? '0.3' : '0.7');
      }
    }

    // --- Frame + visibility state ---------------------------------------------
    let frameId = 0;
    let singleFrameId = 0;
    let disposed = false;
    let isVisible = true;

    // --- Pointer, drag, zoom ------------------------------------------------
    let distance = MAP_INITIAL_VIEW.distance;
    let rotateX = MAP_INITIAL_VIEW.rotateX;
    let rotateY = MAP_INITIAL_VIEW.rotateY;
    let drag = null;
    let moved = 0;
    let hover = false;

    function localPoint(event) {
      const rect = box.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    function nodeAt(event) {
      const rect = box.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const local = localPoint(event);
      pointer.x = (local.x / rect.width) * 2 - 1;
      pointer.y = -(local.y / rect.height) * 2 + 1;
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(nodeHitMeshes, false)[0];
      if (!hit) return null;
      return nodeById.get(hit.object.userData.findingId) ?? null;
    }

    function selectNode(node) {
      updateSelection(node.id, currentFixed);
      onSelectRef.current?.(node.id);
    }

    for (const node of nodes) {
      node.el.addEventListener('click', () => selectNode(node));
    }

    function onPointerDown(event) {
      if (event.target instanceof Element && event.target.closest('.tag')) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      hover = true;
      drag = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
      moved = 0;
      box.style.cursor = 'grabbing';
      try {
        box.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture is best-effort.
      }
    }

    function onPointerMove(event) {
      hover = true;

      if (drag) {
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        moved += Math.abs(dx) + Math.abs(dy);
        rotateY += dx * 0.006;
        rotateX = clamp(rotateX + dy * 0.004, -0.8, 0.8);
        drag = { ...drag, x: event.clientX, y: event.clientY };
        requestRender();
        return;
      }

      if (event.target instanceof Element && event.target.closest('.tag')) return;
      box.style.cursor = nodeAt(event) ? 'pointer' : 'grab';
    }

    function onPointerUp(event) {
      if (!drag) return;
      const wasDrag = drag;
      drag = null;
      moved += Math.abs(event.clientX - wasDrag.x) + Math.abs(event.clientY - wasDrag.y);
      box.style.cursor = 'grab';
      try {
        if (box.hasPointerCapture?.(wasDrag.pointerId)) {
          box.releasePointerCapture(wasDrag.pointerId);
        }
      } catch {
        // Pointer capture cleanup is best-effort.
      }
      if (moved >= 6) return;

      const node = nodeAt(event);
      if (node) selectNode(node);
    }

    function onPointerCancel() {
      drag = null;
      box.style.cursor = 'grab';
    }

    function onPointerLeave() {
      hover = false;
      if (!drag) box.style.cursor = '';
    }

    function onWheel(event) {
      event.preventDefault();
      distance = clamp(
        distance + event.deltaY * 0.01,
        MAP_INITIAL_VIEW.minDistance,
        MAP_INITIAL_VIEW.maxDistance,
      );
      requestRender();
    }

    const onLostContext = (event) => {
      event.preventDefault();
      setWebglError(WEBGL_LOST_ERROR);
    };

    box.addEventListener('pointerdown', onPointerDown);
    box.addEventListener('pointermove', onPointerMove);
    box.addEventListener('pointerup', onPointerUp);
    box.addEventListener('pointercancel', onPointerCancel);
    box.addEventListener('pointerleave', onPointerLeave);
    box.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', onLostContext);

    // --- Sizing ---------------------------------------------------------------
    let lastWidth = 0;
    let lastHeight = 0;
    function resize() {
      const width = box.clientWidth;
      const height = box.clientHeight;
      if (!width || !height) return;
      lastWidth = width;
      lastHeight = height;
      renderer.setSize(width, height, false);
      if (composer) composer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      requestRender();
    }

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(box);
    resize();

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready
        .then(() => {
          if (!disposed) requestRender();
        })
        .catch(() => {});
    }

    // --- Frame rendering ------------------------------------------------------
    function draw(elapsed) {
      if (disposed) return;
      if (!box.clientWidth || !box.clientHeight) return;

      if (!still && !hover && !drag && !selectedId) rotateY += 0.0011;
      world.rotation.set(rotateX, rotateY, 0);
      camera.position.set(
        0,
        0,
        distance * Math.max(1, 1 / Math.max(camera.aspect, 0.01)),
      );
      camera.lookAt(0, 0, 0);

      for (const node of [you, ...nodes]) {
        const phase = node.isYou ? 0 : node.index + 1;
        node.body.rotation.y = elapsed * 0.5 + phase;
        node.core.rotation.y = -elapsed * 1.4;
        node.cage.rotation.set(elapsed * 0.18 + phase, elapsed * 0.22, 0);
        for (const bit of node.bits) {
          const angle = bit.angle + elapsed * 0.7;
          const radius = 0.75 + (node.severity || 0) * 0.5;
          bit.mesh.position.set(
            Math.cos(angle) * radius,
            Math.sin(angle + bit.tilt) * radius * 0.45,
            Math.sin(angle) * radius,
          );
          bit.mesh.rotation.set(angle, angle * 2, 0);
        }
      }

      youFrames.forEach((frame, index) => {
        frame.rotation.set(
          elapsed * (index ? -0.12 : 0.2),
          elapsed * (index ? 0.18 : -0.25),
          0,
        );
      });

      for (const node of nodes) streamFlow(node.flow, node.curve, elapsed * 0.09);
      for (const path of paths) streamFlow(path.flow, path.curve, elapsed * 0.16);

      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      layoutLabels();

      if (composer) composer.render();
      else renderer.render(scene, camera);
    }

    function requestRender() {
      if (disposed) return;
      if (!still) return;
      if (singleFrameId) return;
      singleFrameId = requestAnimationFrame((timestamp) => {
        singleFrameId = 0;
        if (disposed || document.hidden || !isVisible) return;
        draw((timestamp || 0) * 0.001);
      });
    }

    function animate(timestamp) {
      if (disposed) return;
      frameId = requestAnimationFrame(animate);
      if (document.hidden || !isVisible) return;
      draw(timestamp * 0.001);
    }

    const onVisibilityChange = () => {
      if (!document.hidden && still) requestRender();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    let intersectionObserver = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          isVisible = entries.some((entry) => entry.isIntersecting);
          if (isVisible && still) requestRender();
        },
        { threshold: 0.02 },
      );
      intersectionObserver.observe(box);
    }

    if (still) requestRender();
    else frameId = requestAnimationFrame(animate);

    sceneApiRef.current = {
      updateSelection,
      requestRender,
    };

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      cancelAnimationFrame(singleFrameId);
      resizeObserver.disconnect();
      if (intersectionObserver) intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      box.removeEventListener('pointerdown', onPointerDown);
      box.removeEventListener('pointermove', onPointerMove);
      box.removeEventListener('pointerup', onPointerUp);
      box.removeEventListener('pointercancel', onPointerCancel);
      box.removeEventListener('pointerleave', onPointerLeave);
      box.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('webglcontextlost', onLostContext);
      box.style.cursor = '';

      scene.traverse((object) => {
        if (object.geometry?.dispose) object.geometry.dispose();
        const materials = Array.isArray(object.material)
          ? object.material
          : object.material
            ? [object.material]
            : [];
        for (const material of materials) {
          if (material.dispose) material.dispose();
        }
      });
      scene.clear();
      dotTexture.dispose();
      if (composer?.dispose) composer.dispose();
      if (svg.parentNode) svg.remove();
      if (tagLayer.parentNode) tagLayer.remove();
      if (canvas.parentNode === host) host.removeChild(canvas);
      renderer.dispose();
      try {
        renderer.forceContextLoss();
      } catch {
        // Best-effort context cleanup.
      }
      sceneApiRef.current = null;
    };
  }, [findings, correlations]);

  // Apply selection + fixed-preview styling without rebuilding the scene or
  // resetting the user's camera position.
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.updateSelection(selectedFindingId, fixedFindingIds);
  }, [selectedFindingId, fixedFindingIds, findings, correlations]);

  const graphLabel = `Interactive exposure map. ${findings.length} confirmed finding crystal${
    findings.length === 1 ? '' : 's'
  } orbiting you, with ${correlations.length} confirmed attack path${
    correlations.length === 1 ? '' : 's'
  }.`;

  return (
    <div className="exposure-map graph-wrapper" ref={wrapperRef} data-testid="graph-wrapper">
      <div
        className="graph-canvas-host map-canvas-host"
        ref={hostRef}
        role="img"
        aria-label={graphLabel}
        data-testid="graph-canvas-host"
      />

      <div className="map-legend" aria-label="Map legend">
        <span>
          <i className="map-legend-swatch map-legend-low" aria-hidden="true" />
          Low
        </span>
        <span>
          <i className="map-legend-swatch map-legend-medium" aria-hidden="true" />
          Medium
        </span>
        <span>
          <i className="map-legend-swatch map-legend-high" aria-hidden="true" />
          High
        </span>
        <span>
          <i className="map-legend-swatch map-legend-path" aria-hidden="true" />
          Attack path
        </span>
      </div>

      {webglError ? (
        <div className="graph-fallback" role="alert">
          <p>{webglError}</p>
          <ul className="graph-fallback-list">
            {findings.map((finding, index) => (
              <li key={finding.id ?? index}>
                <button
                  type="button"
                  className={selectedFindingId === finding.id ? 'is-selected' : ''}
                  onClick={() => onSelectFinding?.(finding.id)}
                >
                  <span
                    className={`severity-swatch severity-${finding.severity}`}
                    aria-hidden="true"
                  />
                  Finding {String(index + 1).padStart(2, '0')} — {finding.claim}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {findings.length === 0 && !webglError ? (
        <div className="graph-empty" role="status">
          <span className="kicker">No accepted findings</span>
          <p>No findings survived the Auditor, so there is no attack surface to map.</p>
        </div>
      ) : null}

      {!webglError ? (
        <div className="sr-only">
          <p>Finding markers, selectable by keyboard:</p>
          <ul>
            {findings.map((finding, index) => (
              <li key={finding.id ?? index}>
                <button type="button" onClick={() => onSelectFinding?.(finding.id)}>
                  Select Finding {String(index + 1).padStart(2, '0')}: {finding.claim} (severity{' '}
                  {finding.severity} of 5)
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
