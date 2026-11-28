export type DestinationOptions = {
  choices: { id: string; name: string }[];
  privacy: { id: string; name: string }[];
  commercial?: { id: string; name: string }[];
  canPost: boolean;
  maxVideoSeconds: number | null;
  interactions: Record<string, boolean>;
  flairs: { id: string; name: string }[];
  rules: { title: string; description: string }[];
};
