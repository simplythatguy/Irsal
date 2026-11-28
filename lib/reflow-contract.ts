import { z } from 'zod';
import { layerSchema } from './validation.ts';
import type { Layer } from './document.ts';

/** Require only properties relevant to this layer; large optional schemas can
 * exceed the provider's constraint budget before generation even starts. */
export function reflowGeometrySchema(
  layer: Pick<Layer, 'type'> & { text?: string },
) {
  const box = layerSchema
    .pick({ x: true, y: true, width: true, height: true })
    .extend({
      rotation: layerSchema.shape.rotation.unwrap(),
    });
  if (layer.type === 'text')
    return box
      .extend({
        fontSize: layerSchema.shape.fontSize.unwrap(),
        minFontSize: layerSchema.shape.minFontSize.unwrap(),
        lineHeight: layerSchema.shape.lineHeight.unwrap(),
        lineBreaks: z
          .array(
            z
              .number()
              .int()
              .min(1)
              .max(
                Math.max(0, (layer.text?.trim().split(/\s+/).length ?? 1) - 1),
              ),
          )
          .max(24)
          .describe(
            'Ascending word boundaries strictly before the last word; [] uses natural wrapping. Never break after the final word.',
          ),
        tracking: layerSchema.shape.tracking.unwrap(),
        align: layerSchema.shape.align.unwrap(),
      })
      .strict();
  if (layer.type === 'image' || layer.type === 'qr')
    return box
      .extend({
        fit: layerSchema.shape.fit.unwrap(),
        focalX: layerSchema.shape.focalX.unwrap(),
        focalY: layerSchema.shape.focalY.unwrap(),
        zoom: layerSchema.shape.zoom.unwrap(),
      })
      .strict();
  return box.strict();
}

export function reflowLayoutSchema(
  layers: (Pick<Layer, 'id' | 'type'> & { text?: string })[],
) {
  if (new Set(layers.map((l) => l.id)).size !== layers.length)
    throw new Error('Every layout layer needs a unique ID.');
  return z.object({
    patches: z
      .object(
        Object.fromEntries(
          layers.map((layer) => [layer.id, reflowGeometrySchema(layer)]),
        ),
      )
      .strict(),
  });
}
