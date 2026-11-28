'use client';
// T3 Code interaction/surface reference; see docs/T3-ATTACHMENTS.md.
import { useEffect, useState, type HTMLAttributes } from 'react';
import { Paperclip } from 'lucide-react';
import { imageFileDrag, IMAGE_ATTACHMENT_ERROR } from '@/lib/image-attachments';
import { toast } from '@/lib/notifications';

export function ImageDropTarget({
  onImages,
  disabled = false,
  workspace = false,
  children,
  ...props
}: Omit<HTMLAttributes<HTMLDivElement>, 'onDrop'> & {
  onImages: (files: File[]) => void;
  disabled?: boolean;
  workspace?: boolean;
}) {
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!active) return;
    const clear = () => setActive(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') clear();
    };
    window.addEventListener('drop', clear, true);
    window.addEventListener('dragend', clear);
    window.addEventListener('blur', clear);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('drop', clear, true);
      window.removeEventListener('dragend', clear);
      window.removeEventListener('blur', clear);
      window.removeEventListener('keydown', escape);
    };
  }, [active]);
  return (
    <div
      {...props}
      data-image-drop-target={workspace ? 'workspace' : 'design'}
      data-image-drag-over={(active && !disabled) || undefined}
      onDragEnter={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        setActive(!disabled && imageFileDrag(event.dataTransfer));
      }}
      onDragOver={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        const accepted = !disabled && imageFileDrag(event.dataTransfer);
        event.dataTransfer.dropEffect = accepted ? 'copy' : 'none';
        setActive(accepted);
      }}
      onDragLeave={(event) => {
        if (
          event.relatedTarget instanceof Node &&
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setActive(false);
      }}
      onDrop={(event) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        setActive(false);
        if (disabled) {
          toast.error(
            'Wait for the current request to finish before attaching an image.',
          );
          return;
        }
        if (
          Array.from(event.dataTransfer.items).some(
            (item) =>
              item.kind === 'file' && item.webkitGetAsEntry?.()?.isDirectory,
          )
        ) {
          toast.error(IMAGE_ATTACHMENT_ERROR);
          return;
        }
        onImages(Array.from(event.dataTransfer.files));
      }}
    >
      {children}
      {workspace && active && !disabled && (
        <div className="image-drop-overlay" data-image-drop-overlay="true">
          <output>
            <Paperclip size={16} aria-hidden="true" />
            Drop images to attach
          </output>
        </div>
      )}
    </div>
  );
}
