'use client';

import { useState } from 'react';
import { ArrowUpRight, MessageCircle } from 'lucide-react';
import styles from './landing-rebuild.module.css';

const examples = [
  {
    label: 'Find the idea',
    question: 'I want to bring my neighbourhood together. Where do I start?',
    response:
      'Start with something easy to join: a coffee morning where everyone brings a favourite mug. A shared table and a few conversation prompts give people a reason to stay.',
    next: 'Keep the first gathering small, choose an accessible venue, and give it a name people will remember.',
  },
  {
    label: 'Find the words',
    question: 'Write an inviting caption for The Slow Morning.',
    response:
      'A good cup. A new conversation. Join The Slow Morning for coffee and a little company. Bring a friend, or meet one here.',
    next: 'Add your confirmed time, place and RSVP link before reviewing the post for your connected account.',
  },
  {
    label: 'Help a guest',
    question: 'A guest asked, “Is there step-free access?” Help me reply.',
    response:
      'Check the entrance details with the venue first. You could reply: “Thanks for asking. I’m checking the step-free route and will send you the entrance details.”',
    next: 'Confirm the route before giving the guest directions. Review the reply before sending it.',
  },
] as const;

export function AssistantDemo() {
  const [active, setActive] = useState(0);
  const example = examples[active];

  return (
    <section
      id="assistant"
      className={styles.assistant}
      aria-labelledby="irsal-assistant-title"
      data-reveal
    >
      <div className={styles.assistantIntro}>
        <h2 id="irsal-assistant-title">
          A little help.
          <br />
          <span>At every step.</span>
        </h2>
        <p>
          Same event. Same conversation. An AI you can turn to whenever the next
          thing needs doing.
        </p>
        <div
          className={styles.exampleChoices}
          aria-label="Choose an AI example"
        >
          {examples.map((item, index) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={index === active}
              aria-controls="assistant-example"
              onClick={() => setActive(index)}
            >
              {item.label}
              <ArrowUpRight size={18} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      <div
        className={styles.conversation}
        id="assistant-example"
        aria-live="polite"
        aria-atomic="true"
      >
        <div className={styles.conversationHeading}>
          <MessageCircle size={18} aria-hidden="true" />
          <span>Example conversation</span>
        </div>
        <div key={example.label} className={styles.conversationContent}>
          <div className={styles.userQuestion}>
            <span>You</span>
            <p>{example.question}</p>
          </div>
          <div className={styles.assistantAnswer}>
            <span className={styles.assistantIdentity}>
              {/* oxlint-disable-next-line next/no-img-element */}
              <img src="/landing/irsal-mark.png" width={24} height={24} alt="" />
              Irsal
            </span>
            <p>{example.response}</p>
            <p className={styles.answerNext}>{example.next}</p>
          </div>
        </div>
        <p className={styles.exampleNote}>
          Illustrative responses. Your event conversation uses your own context.
        </p>
      </div>
    </section>
  );
}
