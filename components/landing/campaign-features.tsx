'use client';

import { useState } from 'react';
import { ArrowUpRight, Check } from 'lucide-react';
import { CreativeImage } from './creative-image';
import { generatedCaptions } from './generated-captions';
import type { ArtworkId } from './showcase';

export const features = [
  {
    id: 'creative',
    anchor: 'feature-creative',
    before: 'Event ',
    accent: 'posters',
    plainTitle: 'Event posters',
    description: 'Create a complete poster from your event brief.',
  },
  {
    id: 'formats',
    anchor: 'feature-formats',
    before: 'Every ',
    accent: 'format',
    plainTitle: 'Every format',
    description:
      'Adapt a poster for feed, story, square or landscape placements.',
  },
  {
    id: 'captions',
    anchor: 'feature-captions',
    before: 'Post ',
    accent: 'captions',
    plainTitle: 'Post captions',
    description: 'Draft and review captions using your event details.',
  },
  {
    id: 'publishing',
    anchor: 'feature-publishing',
    before: 'Social ',
    accent: 'publishing',
    plainTitle: 'Social publishing',
    description:
      'Review and schedule posts for connected accounts. Prepare YouTube thumbnails for download.',
  },
  {
    id: 'registrations',
    anchor: 'feature-registrations',
    before: '',
    accent: 'Registration',
    plainTitle: 'Registration',
    description:
      'Collect free RSVPs, manage capacity and waitlists, and check in guests. Confirmation appears on screen.',
  },
  {
    id: 'insights',
    anchor: 'feature-insights',
    before: 'Post ',
    accent: 'analytics',
    plainTitle: 'Post analytics',
    description: 'Compare reported post metrics and export the results.',
  },
  {
    id: 'growth',
    anchor: 'results',
    before: 'Event ',
    accent: 'planning',
    plainTitle: 'Event planning',
    description:
      'Keep tasks, running order, budget and follow-up notes with the event.',
  },
] as const;
export type FeatureId = (typeof features)[number]['id'];

export function CampaignFeatures({
  onExplore,
}: {
  onExplore: (id: FeatureId) => void;
}) {
  return (
    <section
      className="landing-features"
      id="how-it-works"
      aria-labelledby="landing-features-title"
    >
      <h2 id="landing-features-title">Features</h2>
      {features.map((feature, index) => (
        <section
          className={`landing-feature-row landing-feature-row-${index + 1}`}
          id={feature.anchor}
          key={feature.id}
          aria-labelledby={`${feature.anchor}-title`}
        >
          <div className="landing-feature-content">
            <h3 id={`${feature.anchor}-title`}>
              <button type="button" onClick={() => onExplore(feature.id)}>
                <span>{feature.plainTitle}</span>
                <ArrowUpRight className="landing-feature-arrow" size={16} />
              </button>
            </h3>
            <p>{feature.description}</p>
          </div>
        </section>
      ))}
    </section>
  );
}

export function FeatureExample({
  id,
  onPreview,
}: {
  id: FeatureId;
  onPreview: (
    id: ArtworkId,
    format?: 'portrait' | 'story' | 'square' | 'landscape',
  ) => void;
}) {
  const [channel, setChannel] =
    useState<keyof typeof generatedCaptions>('instagram');
  const [scenario, setScenario] = useState(0);
  if (id === 'creative')
    return (
      <div className="feature-example-brief">
        <span className="example-label">Example brief</span>
        <blockquote>
          “A community coffee morning. 80 seats. One unhurried Saturday.”
        </blockquote>
        <div className="feature-example-output">
          <CreativeImage id="coffee" sizes="320px" />
          <div>
            <h3>The Slow Morning</h3>
            <p>
              A complete poster based on the event brief. Additional sizes are
              created when you request them.
            </p>
          </div>
        </div>
      </div>
    );
  if (id === 'formats')
    return (
      <div className="feature-example-formats">
        {(['portrait', 'story', 'square', 'landscape'] as const).map(
          (format) => (
            <button
              type="button"
              onClick={() => onPreview('coffee', format)}
              key={format}
              data-format={format}
            >
              <CreativeImage
                id="coffee"
                format={format}
                sizes="(max-width: 700px) 28vw, 240px"
              />
              <span>
                {format === 'portrait'
                  ? 'Feed · 4:5'
                  : format === 'story'
                    ? 'Story · 9:16'
                    : format === 'square'
                      ? 'Square · 1:1'
                      : 'Landscape · 16:9'}{' '}
                <ArrowUpRight size={14} />
              </span>
            </button>
          ),
        )}
      </div>
    );
  if (id === 'captions')
    return (
      <div className="feature-example-captions">
        <fieldset className="feature-example-tabs" aria-label="Caption channel">
          {(['instagram', 'linkedin', 'x'] as const).map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={channel === item}
              onClick={() => setChannel(item)}
            >
              {item === 'linkedin'
                ? 'LinkedIn'
                : item === 'x'
                  ? 'X'
                  : item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </fieldset>
        <span className="example-label">
          The Slow Morning · Generated caption
        </span>
        <p className="feature-caption-text">{generatedCaptions[channel]}</p>
      </div>
    );
  if (id === 'publishing')
    return (
      <div className="feature-example-schedule">
        <span className="example-label">Example event · The Slow Morning</span>
        <h3>Publishing schedule</h3>
        {[
          ['Oct 01', 'The announcement', 'Instagram + TikTok'],
          ['Oct 08', 'Make a morning of it', 'LinkedIn + X'],
          ['Oct 14', 'Three days to go', 'Instagram Stories'],
          ['Oct 16', 'Your last chance', 'All connected channels'],
        ].map(([date, title, platform], index) => (
          <div className="feature-schedule-row" key={date}>
            <time>{date}</time>
            <span>
              <strong>{title}</strong>
              <small>{platform}</small>
            </span>
            <span className="feature-schedule-status">
              {index < 2 ? (
                <>
                  <Check size={13} /> Published
                </>
              ) : (
                'Scheduled'
              )}
            </span>
          </div>
        ))}
      </div>
    );
  if (id === 'registrations')
    return (
      <div className="feature-example-registration">
        <span className="example-label">Example event · The Slow Morning</span>
        <div className="feature-registration-total">
          <strong>
            61<span>/80</span>
          </strong>
          <p>
            people coming.
            <br />
            <em>19 seats to go.</em>
          </p>
        </div>
        <div className="feature-seat-map" aria-hidden="true">
          {Array.from({ length: 80 }, (_, index) => (
            <i key={index} className={index < 61 ? 'is-filled' : ''} />
          ))}
        </div>
        <div className="feature-registration-details">
          <span>
            Registration closes<strong>16 October</strong>
          </span>
          <span>
            Event date<strong>17 October</strong>
          </span>
          <span>
            At capacity<strong>Open the waitlist</strong>
          </span>
        </div>
      </div>
    );
  if (id === 'insights')
    return (
      <div className="feature-example-insights">
        <span className="example-label">Example data</span>
        <h3>Reported post views</h3>
        {[
          ['Instagram announcement', 3200],
          ['TikTok announcement', 1600],
          ['LinkedIn reminder', 900],
          ['X reminder', 400],
        ].map(([label, value]) => (
          <div className="feature-attribution-row" key={label}>
            <span>{label}</span>
            <div>
              <i style={{ width: `${(Number(value) / 3200) * 100}%` }} />
            </div>
            <strong>{value}</strong>
          </div>
        ))}
        <div className="feature-insights-bottom">
          <span>6,100 reported views</span>
          <span>Availability varies by platform.</span>
        </div>
      </div>
    );
  const states = [
    {
      label: '18 registered',
      number: '18',
      action: 'Prepare an announcement',
      detail:
        'Create another poster and review a new announcement for your connected channels.',
    },
    {
      label: 'Nearly full',
      number: '76',
      action: 'Review remaining capacity',
      detail:
        'Shift to limited-availability messaging as your event approaches capacity.',
    },
    {
      label: 'At capacity',
      number: '80',
      action: 'Manage the waitlist',
      detail:
        'New RSVPs join the waitlist automatically. Review each guest before offering an available place.',
    },
  ];
  return (
    <div className="feature-example-growth">
      <span className="example-label">Example event · Capacity planning</span>
      <div className="feature-example-tabs">
        {states.map((state, index) => (
          <button
            type="button"
            key={state.label}
            aria-pressed={scenario === index}
            onClick={() => setScenario(index)}
          >
            {state.label}
          </button>
        ))}
      </div>
      <div className="feature-growth-reading" aria-live="polite">
        <strong>
          {states[scenario].number}
          <span>/80</span>
        </strong>
        <h3>{states[scenario].action}</h3>
        <p>{states[scenario].detail}</p>
      </div>
    </div>
  );
}
