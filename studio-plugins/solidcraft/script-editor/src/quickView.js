import * as THREE from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";

// A built part drawn by the page: all of it while SolidCraft itself is still starting, and only what is
// picked on it while SolidCraft draws the rest. The light is the one SolidCraft's viewport shades
// by, so a part looks the same when that takes over.

const VERTEX = `
varying vec3 facing;
void main() {
  facing = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// SolidCraft's studio light as nine spherical harmonics in a level view frame: what it throws on a
// matte face, and what a satin one mirrors. Worked out from `studio_radiance` in `viewport.wgsl`.
const FRAGMENT = `
uniform vec3 base;
uniform vec3 back;
varying vec3 facing;
vec3 decoded(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 encoded(vec3 c) {
  vec3 l = clamp(c, 0.0, 1.0);
  return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
}
float matte(vec3 n) {
  return 0.5001 + dot(vec3(-0.1001, 0.2958, -0.0187), n)
    - 0.0296 * n.x * n.y - 0.034 * n.y * n.z - 0.0593 * n.x * n.z
    - 0.0444 * (3.0 * n.z * n.z - 1.0) - 0.0942 * (n.x * n.x - n.y * n.y);
}
float satin(vec3 n) {
  return max(0.0, 0.5001 + dot(vec3(-0.1352, 0.3993, -0.0253), n)
    - 0.0852 * n.x * n.y - 0.098 * n.y * n.z - 0.1707 * n.x * n.z
    - 0.1279 * (3.0 * n.z * n.z - 1.0) - 0.2714 * (n.x * n.x - n.y * n.y));
}
// Khronos PBR Neutral, which keeps a part's colour its own.
vec3 toned(vec3 c) {
  float low = min(c.r, min(c.g, c.b));
  vec3 kept = c - (low < 0.08 ? low - 6.25 * low * low : 0.04);
  float peak = max(kept.r, max(kept.g, kept.b));
  if (peak < 0.76) return kept;
  float pressed = 1.0 - 0.0576 / (peak - 0.52);
  float grey = 1.0 - 1.0 / (0.15 * (peak - pressed) + 1.0);
  return mix(kept * pressed / peak, vec3(pressed), grey);
}
void main() {
  vec3 n = normalize(facing);
  if (dot(n, back) < 0.0) n = -n;
  vec3 level = back - vec3(0.0, 0.0, back.z);
  // Straight down, the top of the view stands in for level.
  vec3 front = dot(level, level) > 1e-6
    ? normalize(level)
    : normalize(-vec3(viewMatrix[0][1], viewMatrix[1][1], 0.0) * sign(back.z));
  vec3 side = cross(vec3(0.0, 0.0, 1.0), front);
  mat3 room = mat3(side, vec3(0.0, 0.0, 1.0), front);
  float seen = max(dot(n, back), 0.0);
  vec3 mirrored = normalize(mix(reflect(-back, n), n, 0.0625));
  float a4 = min(0.25, exp2(-9.28 * seen)) * 0.5 + 0.02875;
  float edge = 0.04 + 0.46 * pow(1.0 - seen, 5.0);
  float shine = edge * (-1.04 * a4 + 0.754) + 1.04 * a4 - 0.029;
  vec3 light = decoded(base) * matte(n * room) * (1.0 - shine) + satin(mirrored * room) * shine;
  gl_FragColor = vec4(encoded(toned(light)), 1.0);
}`;

const plain = (color) =>
  Array.isArray(color)
    ? new THREE.Color().setRGB(...color, THREE.LinearSRGBColorSpace)
    : new THREE.Color().setHex(parseInt(color.slice(1, 7), 16), THREE.LinearSRGBColorSpace);

export class QuickView {
  /** `colours` are SolidCraft's own names for them, as Studio's theme gives them. */
  constructor(place, colours, onLost) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "quick-view";
    this.colours = colours;
    place.append(this.canvas);
    this.canvas.addEventListener("webglcontextlost", onLost);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0, 0);
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.model = new THREE.Group();
    this.marks = new THREE.Group();
    this.scene.add(this.model, this.marks);
    this.back = { value: new THREE.Vector3(0, 0, 1) };
  }

  /** `whole` draws the part; otherwise it only hides what is behind it. */
  show(built, whole) {
    this.empty(this.model);
    this.built = built;
    this.whole = whole;
    this.canvas.toggleAttribute("data-whole", whole);
    const solids = built.parts.map(({ positions, normals, indices }) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      return geometry;
    });
    const lines = whole ? built.parts.map((part) => outline(part)) : [];
    for (const { part, matrix, color } of built.bodies) {
      this.place(this.model, solids[part], this.shaded(color ?? this.colours.body, whole), matrix);
      if (whole && lines[part])
        this.place(this.model, lines[part], this.line(this.colours.edge, 1), matrix, LineSegments2);
    }
    this.mark([], null);
  }

  shaded(color, visible = true) {
    return new THREE.ShaderMaterial({
      uniforms: { base: { value: plain(color) }, back: this.back },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      colorWrite: visible,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
  }

  line(color, linewidth) {
    const material = new LineMaterial({ linewidth });
    material.color = plain(color);
    return material;
  }

  place(group, geometry, material, matrix, Kind = THREE.Mesh) {
    const mesh = new Kind(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(matrix);
    mesh.updateMatrixWorld(true);
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  }

  /** Shows what is picked, and what a click would pick. */
  mark(picks, over) {
    this.empty(this.marks);
    const known = (pick) =>
      picks.some(
        ({ body, kind, ordinal }) =>
          body === pick.body && kind === pick.kind && ordinal === pick.ordinal,
      );
    for (const pick of picks) this.element(pick, this.colours.sel_face, this.colours.sel_edge, 3);
    if (over && !known(over))
      this.element(over, this.colours.hover_edge, this.colours.hover_edge, 2);
  }

  element({ body, kind, ordinal }, fill, ink, width) {
    const { part, matrix } = this.built.bodies[body];
    const mesh = this.built.parts[part];
    if (kind === "edge") {
      const edge = outline(mesh, (each) => each === ordinal, true);
      if (edge) this.place(this.marks, edge, this.line(ink, width), matrix, LineSegments2);
      return;
    }
    for (let row = 0; row < mesh.faces.length; row += 3) {
      if (mesh.faces[row] !== ordinal || !mesh.faces[row + 2]) continue;
      const first = mesh.faces[row + 1];
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
      geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
      geometry.setIndex(
        new THREE.BufferAttribute(mesh.indices.subarray(first, first + mesh.faces[row + 2]), 1),
      );
      const material = this.shaded(fill);
      material.polygonOffsetFactor = material.polygonOffsetUnits = 0;
      this.place(this.marks, geometry, material, matrix);
    }
  }

  /** `lens` is the view as the page's camera has it: a three.js camera and its place on the canvas. */
  draw(lens) {
    if (!lens?.camera || !this.built) return;
    this.lens = lens;
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    const ratio = devicePixelRatio;
    if (this.width !== width || this.height !== height || this.ratio !== ratio) {
      Object.assign(this, { width, height, ratio });
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
    }
    const [left, top, across, down] = lens.rect;
    this.renderer.setViewport(left, height - top - down, across, down);
    this.camera = this.reaching(lens.camera);
    this.camera.getWorldDirection(this.back.value).negate();
    this.renderer.render(this.scene, this.camera);
  }

  /** The page's camera, with near and far around the part whatever its size. */
  reaching(camera) {
    const own = camera.clone();
    const [min, max] = [this.built.min, this.built.max];
    const middle = new THREE.Vector3(...min).add(new THREE.Vector3(...max)).multiplyScalar(0.5);
    const deep = middle.sub(camera.position).dot(camera.getWorldDirection(new THREE.Vector3()));
    const { size } = this.built;
    own.far = Math.max(deep + size, size * 0.01);
    own.near = own.isPerspectiveCamera ? Math.max(deep - size, own.far * 1e-4) : deep - size;
    own.updateProjectionMatrix();
    own.updateMatrixWorld();
    return own;
  }

  /** The ray under a point of the canvas, in mm. */
  ray(x, y) {
    const [left, top, across, down] = this.lens.rect;
    const at = [((x - left) / across) * 2 - 1, 1 - ((y - top) / down) * 2];
    const from = new THREE.Vector3(...at, -1).unproject(this.camera);
    const along = new THREE.Vector3(...at, 1).unproject(this.camera).sub(from).normalize();
    return { from: from.toArray(), along: along.toArray() };
  }

  /** Where a point of the part shows, and how far along the view it is. */
  project = (point) => {
    const [left, top, across, down] = this.lens.rect;
    const at = new THREE.Vector3(...point);
    const reach = this.camera.isOrthographicCamera
      ? at.clone().sub(this.camera.position).dot(this.back.value) * -1 - this.camera.near
      : at.distanceTo(this.camera.position) - this.camera.near;
    at.project(this.camera);
    return [left + ((at.x + 1) / 2) * across, top + ((1 - at.y) / 2) * down, reach];
  };

  /** What is under a point of the canvas. `off` are the kinds a click leaves out. */
  at(x, y, off = []) {
    if (!this.lens || !this.built) return null;
    const { from, along } = this.ray(x, y);
    const face = this.built.face(from, along);
    const edge = off.includes("edges") ? null : this.built.edge([x, y], this.project, face);
    return edge ?? (off.includes("faces") ? null : face);
  }

  empty(group) {
    for (const child of group.children) {
      child.geometry.dispose();
      child.material.dispose();
    }
    group.clear();
  }

  dispose() {
    this.empty(this.model);
    this.empty(this.marks);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

/** A part's edges as lines: those SolidCraft draws, or the ones asked for. */
function outline({ edges, edgePoints }, wanted, any = false) {
  const segments = [];
  for (let row = 0; row < edges.length; row += 4) {
    if (wanted && !wanted(edges[row])) continue;
    // Seams and the line between two faces that run into each other are not drawn.
    if (!any && (edges[row + 3] === 2 || edges[row + 3] === 3)) continue;
    const first = edges[row + 1] * 3;
    const end = first + (edges[row + 2] - 1) * 3;
    for (let at = first; at < end; at += 3) segments.push(...edgePoints.subarray(at, at + 6));
  }
  if (!segments.length) return null;
  return new LineSegmentsGeometry().setPositions(segments);
}
