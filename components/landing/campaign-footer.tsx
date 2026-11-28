import { ArrowUpRight } from 'lucide-react';

export function CampaignFooter() {
  return (
    <footer className="landing-footer" aria-label="Irsal contact">
      <span>© {new Date().getFullYear()} Irsal</span>
      <a href="mailto:team@irsal.ai">
        team@irsal.ai <ArrowUpRight size={16} />
      </a>
    </footer>
  );
}
