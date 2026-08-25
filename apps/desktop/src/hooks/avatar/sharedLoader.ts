import { VRMAnimationLoaderPlugin } from "@pixiv/three-vrm-animation"
import { VRMLoaderPlugin } from "@pixiv/three-vrm"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"

let sharedLoader: GLTFLoader | null = null

export function getSharedGLTFLoader(): GLTFLoader {
  if (sharedLoader) return sharedLoader
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser))
  sharedLoader = loader
  return loader
}
