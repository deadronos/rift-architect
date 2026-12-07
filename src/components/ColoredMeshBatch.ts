import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Vector3,
  type Matrix4,
} from 'three';

// Pack differently shaped, colored effects into one draw. Only upload vertices used this frame.
export class ColoredMeshBatch extends BufferGeometry {
  private cursor = 0;
  private readonly positions: BufferAttribute;
  private readonly colors: BufferAttribute;
  private readonly vertex = new Vector3();

  constructor(capacity: number) {
    super();
    this.positions = new BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(
      DynamicDrawUsage,
    );
    this.colors = new BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    this.setAttribute('position', this.positions);
    this.setAttribute('color', this.colors);
    this.setDrawRange(0, 0);
  }

  append(shape: BufferAttribute, matrix: Matrix4, color: Color, opacity = 1) {
    for (let i = 0; i < shape.count; i++) {
      this.vertex.fromBufferAttribute(shape, i).applyMatrix4(matrix);
      this.positions.setXYZ(this.cursor, this.vertex.x, this.vertex.y, this.vertex.z);
      this.colors.setXYZW(this.cursor, color.r, color.g, color.b, opacity);
      this.cursor++;
    }
  }

  flush() {
    this.setDrawRange(0, this.cursor);
    if (this.cursor > 0) {
      for (const attribute of [this.positions, this.colors]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, this.cursor * attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    this.cursor = 0;
  }
}

export function trianglePositions(shape: BufferGeometry): BufferAttribute {
  return (shape.index ? shape.toNonIndexed() : shape).getAttribute('position') as BufferAttribute;
}
