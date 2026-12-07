/// <reference types="vite/client" />

import { useGLTF } from '@react-three/drei';
import { LoadingManager, type Mesh, type MeshStandardMaterial } from 'three';
import { DRACOLoader, type GLTFLoader } from 'three-stdlib';
import dracoScript from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?url';
import dracoWasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import dracoWrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

// Asset bindings generated with npx gltfjsx@6.5.3 public/models/dungeon_kit.glb --types --keepnames.
export type DungeonKit = ReturnType<typeof useGLTF<string>> & {
  nodes: {
    Floor_Tile: Mesh;
    Hero_Base: Mesh;
    Mob_Melee: Mesh;
    Mob_Ranged_Boss: Mesh;
    Pillar: Mesh;
    Portal_Stairs: Mesh;
    Wall_Segment: Mesh;
  };
  materials: {
    Swatch_Palette: MeshStandardMaterial;
  };
};

const decoderFiles: Record<string, string> = {
  'draco_decoder.js': dracoScript,
  'draco_decoder.wasm': dracoWasm,
  'draco_wasm_wrapper.js': dracoWrapper,
};
const manager = new LoadingManager().setURLModifier((file) => decoderFiles[file] ?? file);
const dungeonKitUrl = `${import.meta.env.BASE_URL}models/dungeon_kit.glb`;
let decoder = new DRACOLoader(manager).setWorkerLimit(2);
const useLocalDraco = (loader: GLTFLoader) => loader.setDRACOLoader(decoder);

export function useDungeonKit(): DungeonKit {
  return useGLTF(dungeonKitUrl, false, false, useLocalDraco) as DungeonKit;
}

export function resetDungeonKit() {
  useGLTF.clear(dungeonKitUrl);
  decoder.dispose();
  decoder = new DRACOLoader(manager).setWorkerLimit(2);
}
