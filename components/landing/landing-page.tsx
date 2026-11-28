'use client';

import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { LandingDialog } from './landing-dialog';
import { CreativeImage } from './creative-image';
import {
  CampaignFeatures,
  FeatureExample,
  features,
  type FeatureId,
} from './campaign-features';
import { CampaignFooter } from './campaign-footer';
import { LandingNavigation } from './landing-navigation';
import { LandingLink } from './landing-link';
import { artworks, galleryArtworks, type ArtworkId } from './showcase';

type CreativeSelection = {
  id: ArtworkId;
  format: 'portrait' | 'story' | 'square' | 'landscape';
};

export default function LandingPage() {
  const [selectedCreative, setSelectedCreative] =
    useState<CreativeSelection | null>(null);
  const [selectedFeature, setSelectedFeature] = useState<FeatureId | null>(
    null,
  );
  const activeFeature = features.find(
    (feature) => feature.id === selectedFeature,
  );
  function previewCreative(
    id: ArtworkId,
    format: CreativeSelection['format'] = 'portrait',
  ) {
    setSelectedCreative({ id, format });
  }

  return (
    <main className="irsal-landing" id="top">
      <a className="landing-skip" href="#how-it-works">
        Skip to content
      </a>
      <LandingNavigation />
      <section className="landing-hero" aria-labelledby="landing-title">
        <div className="landing-hero-copy">
          <h1 id="landing-title">
            Your event,
            <br />
            in one workspace.
          </h1>
          <p>
            Plan the day, create posters, review social posts, and manage your
            guest list.
          </p>
          <div className="landing-hero-actions">
            <LandingLink href="/contact" className="landing-primary-link">
              Contact us <ArrowUpRight size={16} />
            </LandingLink>
            <a href="#how-it-works" className="landing-secondary-link">
              Explore features
            </a>
          </div>
        </div>
        <figure className="landing-hero-art">
          <button
            type="button"
            onClick={() => previewCreative('roller')}
            aria-label="View Roll With Us poster"
          >
            <CreativeImage
              id="roller"
              eager
              sizes="(max-width: 700px) 80vw, 360px"
            />
          </button>
          <figcaption>Poster made with Irsal</figcaption>
        </figure>
      </section>
      <CampaignFeatures onExplore={setSelectedFeature} />
      <section
        className="landing-work"
        id="work"
        aria-labelledby="landing-work-title"
      >
        <h2 id="landing-work-title">Posters made with Irsal</h2>
        <div className="landing-work-grid">
          {galleryArtworks.slice(0, 4).map((id) => (
            <button
              type="button"
              key={id}
              onClick={() => previewCreative(id)}
              aria-label={`View ${artworks[id].title} poster`}
            >
              <CreativeImage id={id} sizes="(max-width: 700px) 44vw, 260px" />
              <span>
                {artworks[id].title}
                <ArrowUpRight size={16} aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </section>
      <CampaignFooter />
      <LandingDialog
        open={selectedCreative !== null}
        onClose={() => setSelectedCreative(null)}
        className="landing-poster-dialog"
        title={
          selectedCreative
            ? artworks[selectedCreative.id].title
            : 'Event poster'
        }
        closeLabel="Close poster"
      >
        {selectedCreative && (
          <CreativeImage
            id={selectedCreative.id}
            format={selectedCreative.format}
            eager
            sizes="(max-width: 700px) 90vw, 75vh"
          />
        )}
      </LandingDialog>
      <LandingDialog
        open={selectedFeature !== null}
        onClose={() => setSelectedFeature(null)}
        className="landing-feature-dialog"
        title={activeFeature?.plainTitle ?? 'Features'}
        description={activeFeature?.description}
        closeLabel="Close feature"
      >
        {selectedFeature && (
          <FeatureExample id={selectedFeature} onPreview={previewCreative} />
        )}
      </LandingDialog>
    </main>
  );
}
