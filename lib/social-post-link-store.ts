import { database } from './server';

/**
 * Attributes a just-created order to the post whose link brought the buyer.
 * Runs in the order's own transaction; an unknown or foreign token changes nothing.
 */
export function attributeOrderToPost(
  db: ReturnType<typeof database>,
  orderId: string,
  eventId: string,
  via: string,
) {
  return db
    .prepare(
      'UPDATE event_orders o SET post_link=l.token FROM social_post_links l WHERE o.id=? AND o.event_id=? AND o.post_link IS NULL AND l.token=? AND l.event_id=o.event_id AND l.owner_id=o.owner_id',
    )
    .bind(orderId, eventId, via);
}
