import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

test('ships seven single-primitive Draco meshes using one embedded 256 × 256 palette', () => {
  const glb = readFileSync(new URL('../public/models/dungeon_kit.glb', import.meta.url));
  expect(glb.toString('ascii', 0, 4)).toBe('glTF');

  const jsonEnd = 20 + glb.readUInt32LE(12);
  const model = JSON.parse(glb.toString('utf8', 20, jsonEnd));
  expect(model.meshes.map((mesh: { name: string }) => mesh.name).sort()).toEqual([
    'Floor_Tile',
    'Hero_Base',
    'Mob_Melee',
    'Mob_Ranged_Boss',
    'Pillar',
    'Portal_Stairs',
    'Wall_Segment',
  ]);
  expect(model.extensionsRequired).toContain('KHR_draco_mesh_compression');
  for (const mesh of model.meshes) {
    expect(mesh.primitives).toHaveLength(1);
    expect(mesh.primitives[0].material).toBe(0);
    expect(mesh.primitives[0].extensions.KHR_draco_mesh_compression.attributes).toHaveProperty(
      'TEXCOORD_0',
    );
  }
  expect(model.materials).toHaveLength(1);
  expect(model.textures).toHaveLength(1);
  expect(model.samplers[model.textures[0].sampler].magFilter).toBe(9728);
  expect(model.materials[0].pbrMetallicRoughness.baseColorTexture.index).toBe(0);
  expect(model.images).toHaveLength(1);
  expect(model.images[0].mimeType).toBe('image/png');

  const palette = jsonEnd + 8 + (model.bufferViews[model.images[0].bufferView].byteOffset ?? 0);
  expect(glb.readUInt32BE(palette + 16)).toBe(256);
  expect(glb.readUInt32BE(palette + 20)).toBe(256);
});
