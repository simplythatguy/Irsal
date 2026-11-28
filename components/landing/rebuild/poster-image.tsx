import { ArtPicture, type ArtFormat } from '../art-picture';
import { posters, type PosterId } from './posters';

export function PosterImage({
  id,
  ...props
}: {
  id: PosterId;
  eager?: boolean;
  preload?: boolean;
  format?: ArtFormat;
  sizes?: string;
}) {
  return <ArtPicture id={id} alt={posters[id].alt} {...props} />;
}
