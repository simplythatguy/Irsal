import type { PublicEvent, RsvpReceipt } from './event-operations';

/** A portable admission image contains the door code, never the private manage link. */
export async function downloadTicketImage(
  event: PublicEvent,
  receipt: RsvpReceipt,
) {
  if (!receipt.checkInCode || receipt.status !== 'going')
    throw new Error('Only a confirmed ticket can be saved.');
  const qrcode = await import('qrcode');
  const qr = document.createElement('canvas');
  await qrcode.toCanvas(qr, 'irsal-ticket:' + receipt.checkInCode, {
    width: 420,
    margin: 2,
    errorCorrectionLevel: 'M',
  });
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1420;
  const context = canvas.getContext('2d');
  if (!context)
    throw new Error(
      'Your browser could not create a ticket image. Use Print / save ticket instead.',
    );
  context.fillStyle = '#f8f8f6';
  context.fillRect(0, 0, 900, 1420);
  context.fillStyle = '#5266eb';
  context.fillRect(60, 60, 44, 8);
  context.fillStyle = '#242523';
  context.font = '600 30px sans-serif';
  context.fillText('irsal.', 60, 118);
  function lines(
    text: string,
    y: number,
    font: string,
    lineHeight: number,
    maximum: number,
  ) {
    context!.font = font;
    const words = text.replace(/\s+/g, ' ').trim().split(' ');
    const rows: string[] = [];
    let row = '';
    for (const word of words) {
      if (context!.measureText(word).width > 780) {
        if (row) {
          rows.push(row);
          row = '';
        }
        for (const character of word) {
          if (context!.measureText(row + character).width > 780) {
            rows.push(row);
            row = character;
          } else row += character;
        }
      } else if (
        context!.measureText(row ? row + ' ' + word : word).width > 780
      ) {
        rows.push(row);
        row = word;
      } else row += (row ? ' ' : '') + word;
    }
    if (row) rows.push(row);
    rows
      .slice(0, maximum)
      .forEach((line, i) =>
        context!.fillText(
          i === maximum - 1 && rows.length > maximum
            ? line.slice(0, -2) + '…'
            : line,
          60,
          y + i * lineHeight,
        ),
      );
  }
  lines(event.title, 205, '52px Georgia, serif', 59, 3);
  lines(
    event.date + (event.time ? ' · ' + event.time : ''),
    420,
    '26px sans-serif',
    35,
    2,
  );
  lines(event.venue, 504, '26px sans-serif', 35, 2);
  context.strokeStyle = '#d9dcd4';
  context.beginPath();
  context.moveTo(60, 598);
  context.lineTo(840, 598);
  context.stroke();
  lines(
    receipt.ticketName || 'General admission',
    660,
    '25px sans-serif',
    32,
    2,
  );
  lines(receipt.name, 750, '600 36px sans-serif', 45, 2);
  context.font = '24px sans-serif';
  context.fillText(
    receipt.partySize === 1
      ? 'Admits one'
      : 'Admits ' + receipt.partySize + ' together',
    60,
    855,
  );
  context.drawImage(qr, 240, 900, 420, 420);
  context.textAlign = 'center';
  context.font = '17px monospace';
  context.fillText(receipt.checkInCode, 450, 1360);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value
          ? resolve(value)
          : reject(new Error('The ticket image could not be created.')),
      'image/png',
    ),
  );
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = 'irsal-ticket.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
