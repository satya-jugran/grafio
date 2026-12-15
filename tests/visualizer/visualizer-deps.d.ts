// Ambient module declarations for visualizer-only dependencies that live in
// visualizer/node_modules and are mocked virtually by Jest unit tests.
declare module '3d-force-graph' {
  const factory: unknown;
  export default factory;
}

declare module 'three' {
  export class Color {
    constructor(r?: number | string, g?: number, b?: number);
  }
  export class Scene {
    add(obj: unknown): void;
    remove(obj: unknown): void;
  }
  export class OrthographicCamera {
    left: number;
    right: number;
    top: number;
    bottom: number;
    position: { set(x: number, y: number, z: number): void };
    constructor(left: number, right: number, top: number, bottom: number, near: number, far: number);
    updateProjectionMatrix(): void;
  }
  export class WebGLRenderer {
    domElement: HTMLCanvasElement;
    constructor(params?: Record<string, unknown>);
    setPixelRatio(ratio: number): void;
    setSize(w: number, h: number, updateStyle?: boolean): void;
    setClearColor(color: Color, alpha?: number): void;
    render(scene: Scene, camera: OrthographicCamera): void;
    forceContextLoss?(): void;
    dispose(): void;
  }
  export class BufferAttribute {
    array: ArrayLike<number>;
    needsUpdate: boolean;
    constructor(array: ArrayLike<number>, itemSize: number);
  }
  export class InstancedBufferAttribute extends BufferAttribute {
    constructor(array: ArrayLike<number>, itemSize: number);
  }
  export class BufferGeometry {
    attributes: Record<string, BufferAttribute>;
    setAttribute(name: string, attr: BufferAttribute): void;
    setIndex(index: number[] | BufferAttribute): void;
    dispose(): void;
  }
  export class InstancedBufferGeometry extends BufferGeometry {
    instanceCount: number;
  }
  export class Material {
    dispose(): void;
  }
  export class ShaderMaterial extends Material {
    constructor(params?: Record<string, unknown>);
  }
  export class Mesh {
    geometry: BufferGeometry;
    material: Material;
    frustumCulled: boolean;
    renderOrder: number;
    visible: boolean;
    constructor(geometry: BufferGeometry, material: Material);
  }
  export class LineSegments {
    geometry: BufferGeometry;
    material: Material;
    frustumCulled: boolean;
    renderOrder: number;
    constructor(geometry: BufferGeometry, material: Material);
  }
}
