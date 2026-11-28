export type StudioVoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'error';
export type StudioVoiceSnapshot = {
  active: boolean;
  status: StudioVoiceStatus;
  muted: boolean;
  error: string | null;
  pendingTasks: number;
  imageBusy: boolean;
  transcript: { user: string; assistant: string } | null;
};
export const emptyStudioVoiceSnapshot = (): StudioVoiceSnapshot => ({ active: false, status: 'idle', muted: false, error: null, pendingTasks: 0, imageBusy: false, transcript: null });
