import { ArtPicture, type ArtFormat } from './art-picture';
import { artworks, type ArtworkId } from './showcase';

export function CreativeImage({
  id,
  ...props
}: {
  id: ArtworkId;
  eager?: boolean;
  format?: ArtFormat;
  sizes?: string;
}) {
  return <ArtPicture id={id} alt={artworks[id].alt} {...props} />;
}
