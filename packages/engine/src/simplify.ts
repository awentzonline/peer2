import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

/** A mesh to simplify, as plain numbers that can be sent to a worker. */
export interface Work {
  /** The points of its triangles. */
  index: Uint32Array;
  /** Three numbers for each point. */
  positions: Float32Array;
  /** Normals and, if it has any, colours: `size` numbers for each point. */
  looks: Float32Array;
  size: number;
  /** How far off each level may be, as a part of the size of the mesh. */
  errors: number[];
}

/** The triangles of each level, which use the same points. */
export async function simplify(work: Work): Promise<Uint32Array[]> {
  await MeshoptSimplifier.ready;
  const { positions, looks, size } = work;
  // Colours are most of what a model without a texture looks like.
  const weights = Array.from({ length: size }, (_, i) => (i < 3 ? 0.5 : 3));
  let finer = work.index;
  return work.errors.map((error) => {
    // biome-ignore format: which argument is which
    [finer] = MeshoptSimplifier.simplifyWithAttributes(
      finer, positions, 3, looks, size, weights, null, 0, error, ['Prune', 'Permissive'],
    );
    return finer;
  });
}
