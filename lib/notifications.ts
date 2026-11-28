'use client';
import { toast as sonner } from 'sonner';
type Message = Parameters<typeof sonner>[0];
type Options = Parameters<typeof sonner>[1];
function options(value?: Options) {
  const id = value?.id ?? crypto.randomUUID();
  return { ...value, id, testId: 'irsal-toast-' + id };
}
export const toast = Object.assign(
  (message: Message, value?: Options) => sonner(message, options(value)),
  sonner,
  {
    success: (message: Message, value?: Options) =>
      sonner.success(message, options(value)),
    error: (message: Message, value?: Options) =>
      sonner.error(message, options(value)),
    info: (message: Message, value?: Options) =>
      sonner.info(message, options(value)),
    warning: (message: Message, value?: Options) =>
      sonner.warning(message, options(value)),
    message: (message: Message, value?: Options) =>
      sonner.message(message, options(value)),
  },
);
