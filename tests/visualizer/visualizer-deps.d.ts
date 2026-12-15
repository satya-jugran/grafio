// Ambient module declarations for visualizer-only dependencies that live in
// visualizer/node_modules and are mocked virtually by Jest unit tests.
declare module 'force-graph' {
  const factory: unknown;
  export default factory;
}

declare module '3d-force-graph' {
  const factory: unknown;
  export default factory;
}

declare module 'three-spritetext' {
  const ctor: unknown;
  export default ctor;
}
