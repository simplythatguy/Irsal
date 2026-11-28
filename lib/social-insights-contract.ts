import type { SocialAccount } from './social-contract';
export type AccountInsights = {
  accounts: SocialAccount[];
  accountId: string | null;
  from: string;
  to: string;
  checkedAt: string;
  daily: { date: string; metrics: Record<string, number> }[];
  followers: {
    current: number | null;
    growth: number | null;
    history: { date: string; count: number }[];
  };
  bestTimes: { day: number; hour: number; engagement: number; posts: number }[];
  frequency: { posts: number; rate: number; weeks: number }[];
  decay: { label: string; percent: number; posts: number }[];
  demographics: {
    dimension: string;
    entries: { label: string; value: number }[];
  }[];
  messaging: Record<string, number> | null;
  responseTime: Record<string, number> | null;
  warnings: { section: string; message: string }[];
};
