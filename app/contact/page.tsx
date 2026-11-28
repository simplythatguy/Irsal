import type { Metadata } from 'next';
import HomeExperience from '@/components/landing/home';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Contact the Irsal team at team@irsal.ai.',
};

export default function ContactPage() {
  return <HomeExperience />;
}
