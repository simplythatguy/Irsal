export async function measureStudioPlaceholders(page) {
  return page
    .locator('input[placeholder], textarea[placeholder]')
    .evaluateAll((fields) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      function rgba(color) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data].map(
          (value) => value / 255,
        );
      }
      function luminance(color) {
        return color
          .slice(0, 3)
          .map((channel) =>
            channel <= 0.04045
              ? channel / 12.92
              : ((channel + 0.055) / 1.055) ** 2.4,
          )
          .reduce(
            (sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i],
            0,
          );
      }
      return fields.map((field) => {
        const sample = {
          id: field.id || null,
          label:
            field.getAttribute('aria-label') ||
            [...(field.labels ?? [])]
              .map((label) => label.textContent.trim())
              .join(' '),
          placeholder: field.getAttribute('placeholder'),
        };
        const bounds = field.getBoundingClientRect();
        let inactive;
        if (field.disabled)
          inactive =
            'Disabled controls are exempt from text contrast requirements.';
        else if (!sample.placeholder || !field.matches(':placeholder-shown'))
          inactive =
            'The placeholder is not rendered while this field has a value.';
        else if (field.closest('[aria-hidden="true"], [inert]'))
          inactive =
            'The field is in the inactive background of the current modal.';
        else if (
          !field.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          }) ||
          bounds.bottom <= 0 ||
          bounds.top >= innerHeight ||
          bounds.right <= 0 ||
          bounds.left >= innerWidth
        )
          inactive = 'The field is not visible in the current viewport.';
        if (inactive)
          return { ...sample, status: 'inactive', reason: inactive };

        const placeholder = getComputedStyle(field, '::placeholder');
        const layers = [];
        let opaque = false;
        for (
          let ancestor = field;
          ancestor;
          ancestor = ancestor.parentElement
        ) {
          const style = getComputedStyle(ancestor);
          if (
            Number(style.opacity) !== 1 ||
            style.filter !== 'none' ||
            style.mixBlendMode !== 'normal'
          )
            return {
              ...sample,
              status: 'unsupported',
              reason: 'An ancestor uses opacity, filtering, or blending.',
              ancestor:
                ancestor.tagName.toLowerCase() + '.' + ancestor.className,
              effects: {
                opacity: style.opacity,
                filter: style.filter,
                blend: style.mixBlendMode,
              },
            };
          if (!opaque) {
            if (style.backgroundImage !== 'none')
              return {
                ...sample,
                status: 'unsupported',
                reason: 'The visible background includes an image or gradient.',
              };
            const color = rgba(style.backgroundColor);
            layers.push(color);
            opaque = color[3] === 1;
          }
        }
        if (!opaque)
          return {
            ...sample,
            status: 'unsupported',
            reason: 'No opaque background was found.',
          };
        const background = layers
          .reverse()
          .reduce(
            (back, front) =>
              front
                .slice(0, 3)
                .map(
                  (channel, i) => channel * front[3] + back[i] * (1 - front[3]),
                ),
            [0, 0, 0],
          );
        const foreground = rgba(placeholder.color);
        const alpha = foreground[3] * Number(placeholder.opacity);
        const visible = foreground
          .slice(0, 3)
          .map((channel, i) => channel * alpha + background[i] * (1 - alpha));
        const values = [luminance(background), luminance(visible)].sort(
          (a, b) => a - b,
        );
        return {
          ...sample,
          status: 'measured',
          foreground: placeholder.color,
          opacity: Number(placeholder.opacity),
          background,
          ratio: (values[1] + 0.05) / (values[0] + 0.05),
          requiredRatio: 4.5,
        };
      });
    });
}
