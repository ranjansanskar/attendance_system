// "human-browser" is a webpack alias (next.config.ts) for Human.js's browser ESM bundle,
// which has the same API as the package root.
declare module "human-browser" {
  export * from "@vladmandic/human";
  export { default } from "@vladmandic/human";
}
