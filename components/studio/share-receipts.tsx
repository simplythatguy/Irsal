'use client';
import { useState } from 'react';
import {
  CircleHelp,
  Clock3,
  LoaderCircle,
  X,
  Dot,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SuccessCheck } from '@/components/ui/success-check';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { deliveryLabel, type SocialDelivery } from '@/lib/social-contract';
import { shareReceiptState, SHARE_TYPE_NAMES } from '@/lib/share-review';
import { ShareAccountAvatar } from './share-account-avatar';
import { DeliveryDetail } from './social-activity';
import { formatLocalDate } from '@/lib/moment-label';

/** Every receipt of one review as a row of account circles, each opening its delivery detail. */
export function ShareReceipts({
  deliveries,
  onUpdate,
}: {
  deliveries: SocialDelivery[];
  onUpdate: (delivery: SocialDelivery) => void;
}) {
  const [selectedId, setSelectedId] = useState('');
  const selected = deliveries.find((d) => d.id === selectedId);
  if (!deliveries.length)
    return (
      <section className="share-receipts" aria-label="Delivery statuses" />
    );
  function receipt(d: SocialDelivery) {
    const state = shareReceiptState(d),
      type = d.options.postType ?? (d.format === 'story' ? 'story' : 'post');
    const label = `${d.account.name}, ${SHARE_TYPE_NAMES[type]}, ${deliveryLabel(d)}${d.scheduledAt ? ', ' + formatLocalDate(d.scheduledAt) : ''}`;
    return (
      <Tooltip key={d.id}>
        <TooltipTrigger
          data-slot="button"
          render={
            <Button
              variant="ghost"
              size="icon"
              className="share-receipt"
              data-state={state}
              data-delivery-id={d.id}
              onClick={() => setSelectedId(d.id)}
              aria-label={label}
            />
          }
        >
          <ShareAccountAvatar
            account={d.account}
            platformOnly
          />
          <span className="share-receipt-status" key={state}>
            {state === 'published' ? (
              <SuccessCheck size={18} />
            ) : state === 'failed' ? (
              <X size={12} />
            ) : state === 'scheduled' ? (
              <Clock3 size={12} />
            ) : state === 'active' || state === 'queued' ? (
              <LoaderCircle size={12} className="share-spin" />
            ) : state === 'uncertain' ? (
              <CircleHelp size={12} />
            ) : (
              <Dot size={12} />
            )}
          </span>
          <span className="sr-only">{SHARE_TYPE_NAMES[type]}</span>
        </TooltipTrigger>
        <TooltipContent role="tooltip">{label}</TooltipContent>
      </Tooltip>
    );
  }
  const detail = (
    <Dialog
      open={!!selected}
      onOpenChange={(open) => {
        if (!open) setSelectedId('');
      }}
    >
      <DialogContent className="share-receipt-dialog">
        <DialogHeader>
          <DialogTitle>{selected?.account.name ?? 'Delivery'}</DialogTitle>
        </DialogHeader>
        {selected && (
          <DeliveryDetail
            key={selected.id}
            delivery={selected}
            onUpdate={onUpdate}
            route={false}
          />
        )}
      </DialogContent>
    </Dialog>
  );
  return (
    <section
      className="share-receipts share-result-receipts"
      aria-label="Posts in this review"
    >
      {deliveries.map(receipt)}
      {detail}
    </section>
  );
}
