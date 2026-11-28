'use client';
import { useId, useState } from 'react';
import {
  visibleQuestion,
  type RegistrationAnswers,
  type RegistrationQuestion,
} from '@/lib/event-ticketing';

export function MultipleRegistrationQuestion({
  question,
  id,
  value,
  onChange,
  disabled,
}: {
  question: RegistrationQuestion;
  id: string;
  value: RegistrationAnswers[string] | undefined;
  onChange: (value: RegistrationAnswers[string]) => void;
  disabled: boolean;
}) {
  const [attempted, setAttempted] = useState(false);
  const selected = Array.isArray(value) ? value : [];
  const invalid =
    question.required &&
    !question.options.some((option) => selected.includes(option));
  const message = 'Choose at least one option for ' + question.label + '.';
  const errorId = id + '-error';
  return (
    <fieldset
      id={id}
      disabled={disabled}
      aria-describedby={invalid && attempted ? errorId : undefined}
    >
      <legend>
        {question.label}
        {question.required && ' *'}
      </legend>
      {question.options.map((option, index) => (
        <label key={option} className="public-registration-choice">
          <input
            type="checkbox"
            checked={selected.includes(option)}
            ref={
              index === 0
                ? (input) => input?.setCustomValidity(invalid ? message : '')
                : undefined
            }
            aria-invalid={invalid && attempted ? true : undefined}
            aria-describedby={invalid && attempted ? errorId : undefined}
            onInvalid={() => setAttempted(true)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...selected, option]
                  : selected.filter((answer) => answer !== option),
              )
            }
          />
          {option}
        </label>
      ))}
      {invalid && attempted && (
        <p id={errorId} className="public-event-error" role="alert">
          {message}
        </p>
      )}
    </fieldset>
  );
}

export function RegistrationQuestions({
  questions,
  ticketId,
  answers,
  onChange,
  disabled = false,
}: {
  questions: RegistrationQuestion[];
  ticketId?: string;
  answers: RegistrationAnswers;
  onChange: (answers: RegistrationAnswers) => void;
  disabled?: boolean;
}) {
  const prefix = useId();
  return (
    <div className="public-registration-questions">
      {questions
        .filter((q) => visibleQuestion(q, ticketId, answers))
        .map((q) => {
          const id = prefix + '-registration-' + q.id,
            value = answers[q.id];
          const change = (next: RegistrationAnswers[string]) =>
            onChange({ ...answers, [q.id]: next });
          return (
            <div key={q.id} className="public-registration-question">
              {q.type === 'terms' ? (
                <label className="public-registration-choice">
                  <input
                    type="checkbox"
                    checked={value === true}
                    onChange={(e) => change(e.target.checked)}
                    required={q.required}
                    disabled={disabled}
                  />
                  {q.label}
                  {q.required && ' *'}
                </label>
              ) : q.type === 'multiple' ? (
                <MultipleRegistrationQuestion
                  question={q}
                  id={id}
                  value={value}
                  onChange={change}
                  disabled={disabled}
                />
              ) : (
                <>
                  <label htmlFor={id}>
                    {q.label}
                    {q.required && ' *'}
                  </label>
                  {q.type === 'paragraph' ? (
                    <textarea
                      id={id}
                      value={typeof value === 'string' ? value : ''}
                      maxLength={2000}
                      required={q.required}
                      disabled={disabled}
                      onChange={(e) => change(e.target.value)}
                    />
                  ) : q.type === 'single' ? (
                    <select
                      id={id}
                      value={typeof value === 'string' ? value : ''}
                      required={q.required}
                      disabled={disabled}
                      onChange={(e) => change(e.target.value)}
                    >
                      <option value="">Choose an option</option>
                      {q.options.map((option) => (
                        <option key={option}>{option}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={id}
                      value={typeof value === 'string' ? value : ''}
                      maxLength={300}
                      required={q.required}
                      disabled={disabled}
                      onChange={(e) => change(e.target.value)}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
    </div>
  );
}
